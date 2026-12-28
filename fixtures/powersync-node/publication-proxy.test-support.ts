// SPDX-License-Identifier: Apache-2.0
// Adapted only the held-publish-readback discriminator from LMU's TEST proxy:
// https://github.com/agent-teams-ai/live-module-updates/blob/1bdad4636500efd4adad0270d6f1aa18494dfab2/tests/module/postgres-host-proxy.ts
// No synthetic PostgreSQL responses, product transport, or second authority.
import assert from "node:assert/strict";
import { createConnection, createServer } from "node:net";
import type { Socket } from "node:net";
import { join } from "node:path";

export interface FaultObservation {
  readonly fault: "held-publish-readback";
  readonly commitObserved: boolean;
  readonly commitReplyForwarded: boolean;
}

interface ArmedFault {
  readonly result: PromiseWithResolvers<FaultObservation>;
  committed: boolean;
}

function framed(startup: boolean, consume: (frame: Buffer, initial: boolean) => void) {
  let pending = Buffer.alloc(0);
  return (bytes: Buffer) => {
    pending = Buffer.concat([pending, bytes]);
    assert.ok(pending.length <= 32 * 1024 * 1024, "bounded native wire frame");
    while (pending.length >= (startup ? 4 : 5)) {
      const size = pending.readInt32BE(startup ? 0 : 1) + (startup ? 0 : 1);
      assert.ok(size >= (startup ? 8 : 5) && size <= 32 * 1024 * 1024);
      if (pending.length < size) { return; }
      const frame = pending.subarray(0, size);
      pending = pending.subarray(size);
      const initial = startup;
      if (startup) { startup = size === 8; }
      consume(frame, initial);
    }
  };
}

function queryText(frame: Buffer): string | undefined {
  const tag = frame.toString("ascii", 0, 1);
  if (tag === "Q") { return frame.toString("utf8", 5, frame.length - 1); }
  if (tag !== "P") { return undefined; }
  const end = frame.indexOf(0, 5);
  assert.ok(end >= 5);
  const sqlEnd = frame.indexOf(0, end + 1);
  assert.ok(sqlEnd > end);
  return frame.toString("utf8", end + 1, sqlEnd);
}

/** One disposable local fault: forward COMMIT, retain the subsequent authority readback. */
export async function startPublicationProxy(socketDirectory: string) {
  const sockets = new Set<Socket>();
  let armed: ArmedFault | undefined;
  let used = false;
  const server = createServer(client => {
    const backend = createConnection(join(socketDirectory, ".s.PGSQL.5432"));
    sockets.add(client);
    sockets.add(backend);
    let transactionTarget = false;
    let commitPending = false;
    let readingTarget = false;
    let holding: ArmedFault | undefined;
    let heldFrames = 0;
    const close = () => { client.destroy(); backend.destroy(); };
    client.on("error", close);
    backend.on("error", close);
    client.on("close", () => { sockets.delete(client); backend.destroy(); });
    backend.on("close", () => { sockets.delete(backend); client.destroy(); });

    const query = (text: string) => {
      const sql = text.trim().toLowerCase();
      if (/^begin\b/u.test(sql)) { transactionTarget = false; commitPending = false; }
      if (/^commit\b/u.test(sql)) { commitPending = true; }
      if (!sql.includes("lmu_authority_domains_v1")) { return; }
      if (/^update\b/u.test(sql) && armed !== undefined) { transactionTarget = true; }
      else if (/^select\b/u.test(sql) && armed?.committed === true) { readingTarget = true; }
    };
    const frontend = framed(true, (frame, initial) => {
      if (!initial) {
        const sql = queryText(frame);
        if (sql !== undefined) { query(sql); }
      }
      backend.write(frame);
    });
    const response = framed(false, frame => {
      const tag = frame.toString("ascii", 0, 1);
      if (tag === "C" && commitPending && frame.toString("utf8", 5) === "COMMIT\0") {
        commitPending = false;
        if (transactionTarget && armed !== undefined) { armed.committed = true; }
      }
      if (holding === undefined && armed?.committed === true && readingTarget && tag === "D") {
        holding = armed;
      }
      if (holding !== undefined) {
        // Never deliver this real readback; the owning test process dies.
        assert.ok(++heldFrames <= 8, "bounded held readback");
        if (tag === "Z") {
          const fault = holding;
          armed = undefined;
          fault.result.resolve({ fault: "held-publish-readback", commitObserved: true, commitReplyForwarded: true });
        }
        return;
      }
      if (!client.destroyed) { client.write(frame); }
      if (tag === "Z") { readingTarget = false; }
    });
    const forward = (consume: (bytes: Buffer) => void) => (bytes: Buffer) => {
      try { consume(bytes); }
      catch (error) { armed?.result.reject(error); close(); }
    };
    client.on("data", forward(frontend));
    backend.on("data", forward(response));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  return {
    host: "127.0.0.1",
    port: address.port,
    arm: () => {
      assert.equal(used, false, "one original publication fault");
      used = true;
      const result = Promise.withResolvers<FaultObservation>();
      armed = { result, committed: false };
      return result.promise;
    },
    close: async () => {
      for (const socket of sockets) { socket.destroy(); }
      await new Promise<void>((resolve, reject) => {
        server.close(cause => { if (cause !== undefined) { reject(cause); } else { resolve(); } });
      });
    },
  };
}
