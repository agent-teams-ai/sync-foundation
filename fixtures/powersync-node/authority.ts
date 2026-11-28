import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import type { Pool } from "pg";
import type { Outcome, RenameIntent } from "./notes.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function parseIntent(value: unknown): RenameIntent {
  if (typeof value !== "object" || value === null || !("requestId" in value) ||
      !("noteId" in value) || !("expectedRevision" in value) || !("title" in value) ||
      typeof value.requestId !== "string" || !uuid.test(value.requestId) ||
      typeof value.noteId !== "string" || !uuid.test(value.noteId) ||
      typeof value.expectedRevision !== "number" || !Number.isSafeInteger(value.expectedRevision) || value.expectedRevision < 1 ||
      typeof value.title !== "string" || value.title.length > 256) {
    throw new Error("Invalid rename command");
  }
  return { requestId: value.requestId, noteId: value.noteId, expectedRevision: value.expectedRevision, title: value.title };
}

class RequestIdentityReusedError extends Error {}

// Disposable application authority, not a production authorization provider.
// Reserve the request id and settle both the update and receipt in one PG transaction.
async function rename(pool: Pool, actor: string, command: RenameIntent): Promise<Outcome> {
  const client = await pool.connect();
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  try {
    await client.query("BEGIN");
    const reserved = await client.query(
      "INSERT INTO command_receipts (actor, request_id, fingerprint) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING request_id",
      [actor, command.requestId, fingerprint],
    );
    if (reserved.rowCount === 0) {
      const previous = (await client.query<{ fingerprint: string; status: Outcome }>(
        "SELECT fingerprint, status FROM command_receipts WHERE actor = $1 AND request_id = $2",
        [actor, command.requestId],
      )).rows[0];
      if (previous === undefined || previous.fingerprint !== fingerprint) { throw new RequestIdentityReusedError("Request identity reused"); }
      await client.query("COMMIT");
      return previous.status;
    }
    const changed = await client.query(
      "UPDATE notes SET title = $1, revision = revision + 1 WHERE id = $2 AND owner_id = $3 AND revision = $4",
      [command.title, command.noteId, actor, command.expectedRevision],
    );
    const owned = await client.query(
      "SELECT id FROM notes WHERE id = $1 AND owner_id = $2",
      [command.noteId, actor],
    );
    const status: Outcome = changed.rowCount === 1 ? "committed" : owned.rowCount === 1 ? "conflict" : "denied";
    await client.query(
      "UPDATE command_receipts SET status = $1 WHERE actor = $2 AND request_id = $3",
      [status, actor, command.requestId],
    );
    await client.query("COMMIT");
    return status;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function startAuthority(pool: Pool, endpoint: string, signingKey: Uint8Array) {
  const session = randomUUID();
  const otherSession = randomUUID();
  const attempts = new Map<string, number>();
  let loseNextCommit = true;
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const actor = req.headers.authorization === `Bearer ${session}`
        ? "fixture-owner"
        : req.headers.authorization === `Bearer ${otherSession}`
          ? "fixture-other"
          : undefined;
      if (actor === undefined) {
        res.writeHead(401).end();
        return;
      }
      if (req.url === "/credentials" && req.method === "GET") {
        const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256", kid: "fixture-key" })
          .setSubject(actor).setAudience(endpoint).setIssuedAt().setExpirationTime("5m").sign(signingKey);
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ endpoint, token }));
        return;
      }
      if (req.url !== "/rename" || req.method !== "POST") {
        res.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of req) {
        const data: unknown = chunk;
        if (!Buffer.isBuffer(data)) { throw new Error("Invalid command body"); }
        length += data.length;
        if (length > 4096) { throw new Error("Command too large"); }
        chunks.push(data);
      }
      const command = parseIntent(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      attempts.set(command.requestId, (attempts.get(command.requestId) ?? 0) + 1);
      const status = await rename(pool, actor, command);
      if (status === "committed" && loseNextCommit) {
        loseNextCommit = false;
        res.destroy(); // Deliberately lose the acknowledgement AFTER the committed transaction.
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(status));
    } catch (error) {
      res.writeHead(error instanceof RequestIdentityReusedError ? 409 : 500).end();
    }
  }
  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      res.destroy(error instanceof Error ? error : new Error("Fixture HTTP failure"));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") { throw new Error("No HTTP fixture address"); }
  return {
    session, otherSession, attempts, api: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error !== undefined) { reject(error); } else { resolve(); }
      });
    }),
  };
}
