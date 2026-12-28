import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createConnection, createServer } from "node:net";
import type { Socket } from "node:net";
import { test } from "node:test";
import { Pool } from "pg";
import { startAuthority } from "./authority.ts";
import { processes } from "./standalone-browser.test-support.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";

const packageId = "com.reactnativebarebones";
const target = "d19-mobile-target";
const sourceRevision = process.env.SYNC_QUALIFICATION_SOURCE_SHA;
assert.ok(typeof sourceRevision === "string" && /^[0-9a-f]{40}$/u.test(sourceRevision));
const expectedApk = process.env.SYNC_C2_EXPECTED_APK_SHA256;
assert.ok(typeof expectedApk === "string" && /^[0-9a-f]{64}$/u.test(expectedApk));
const originalId = "6bd370c2-07ce-4a62-89c8-9de14f528102";
const noteId = "6bd370c2-07ce-4a62-89c8-9de14f528103";
const otherId = "6bd370c2-07ce-4a62-89c8-9de14f528104";
const output = process.env.SYNC_QUALIFICATION_OUTPUT;
const adb = join(process.env.ANDROID_HOME ?? "", "platform-tools", "adb");
async function command(args: readonly string[], allowed = [0]) {
  const result = await processes.run({
    command: adb,
    args,
    cwd: import.meta.dirname,
    timeoutMs: 20_000,
    strictUtf8: true,
  });
  assert.equal(result.signal, null);
  assert.ok(
    result.exitCode !== null && allowed.includes(result.exitCode),
    "ADB operation failed: " + args[0],
  );
  return result.stdout.trim();
}
async function windowXml() {
  await command(["shell", "uiautomator", "dump", "/sdcard/d19-connected.xml"]);
  return command(["exec-out", "cat", "/sdcard/d19-connected.xml"]);
}
async function waitMarker(marker: string, file: string) {
  await eventually(async () => {
    let xml: string;
    try {
      xml = await windowXml();
    } catch {
      return false;
    }
    if (xml.includes("D19_CONNECTED_FAILED")) {
      const reason =
        /D19_CONNECTED_FAILED ([A-Z_]+(?:[1-5][0-9]{2})?)(?=")/u.exec(xml)?.[1] ?? "UNCLASSIFIED";
      // Do not retain the raw UI tree, which can contain the secure input.
      assert.ok(output !== undefined);
      await mkdir(output, { recursive: true });
      await writeFile(
        join(output, file + "-failure.json"),
        JSON.stringify(
          {
            sourceRevision: process.env.SYNC_QUALIFICATION_SOURCE_SHA ?? null,
            expectedMarker: marker,
            reason,
          },
          null,
          2,
        ) + "\n",
      );
      throw new Error("Native connected fixture reported failure: " + marker + " / " + reason);
    }
    if (!xml.includes(marker)) {
      return false;
    }
    return true;
  }, "native Android " + marker);
  assert.ok(output !== undefined);
  await mkdir(output, { recursive: true });
  await writeFile(
    join(output, file + ".json"),
    JSON.stringify({ sourceRevision, marker }, null, 2) + "\n",
  );
}
async function tap(label: string) {
  const xml = await windowXml();
  const node = xml.match(new RegExp('<node[^>]*content-desc="' + label + '"[^>]*>', "u"))?.[0];
  assert.ok(node !== undefined, "missing native accessibility control: " + label);
  const bounds = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/u.exec(node);
  assert.ok(bounds !== null);
  const x = String(Math.floor((Number(bounds[1]) + Number(bounds[3])) / 2));
  const y = String(Math.floor((Number(bounds[2]) + Number(bounds[4])) / 2));
  await command(["shell", "input", "tap", x, y]);
}
async function authenticate(session: string) {
  assert.match(session, /^[0-9a-f,-]+$/u);
  await tap("d19-session");
  await command(["shell", "input", "text", session]);
  await command(["shell", "input", "keyevent", "4"]);
  await tap("d19-authenticate");
}
async function pid() {
  return command(["shell", "pidof", packageId], [0, 1]);
}
async function launch() {
  await command(["shell", "am", "start", "-W", "-n", packageId + "/.MainActivity"]);
}
// adb reverse --remove removes the forwarding rule, but existing HTTP
// connections may outlive that rule. This disposable loopback-only test link
// owns its sockets so the offline phase also cuts previously opened streams.
async function openTestLink(destinationPort: number) {
  const sockets = new Set<Socket>();
  const track = (socket: Socket) => {
    sockets.add(socket);
    socket.once("close", () => {
      sockets.delete(socket);
    });
    return socket;
  };
  const server = createServer((client) => {
    track(client);
    const upstream = track(createConnection({ host: "127.0.0.1", port: destinationPort }));
    client.on("error", () => {
      upstream.destroy();
    });
    upstream.on("error", () => {
      client.destroy();
    });
    client.once("close", () => {
      upstream.destroy();
    });
    upstream.once("close", () => {
      client.destroy();
    });
    client.pipe(upstream).pipe(client);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  return {
    port: address.port,
    async close() {
      const closed = new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error === undefined) {
            resolve();
          } else {
            reject(error);
          }
        });
      });
      for (const socket of sockets) {
        socket.destroy();
      }
      await closed;
      assert.equal(server.listening, false);
    },
  };
}

async function unchanged(pool: Pool, owner: Awaited<ReturnType<typeof startAuthority>>) {
  assert.deepEqual(
    (await pool.query("SELECT title, revision FROM notes WHERE id=$1", [noteId])).rows,
    [{ title: "before", revision: 1 }],
  );
  assert.equal(
    (await pool.query("SELECT request_id FROM command_receipts WHERE request_id=$1", [originalId]))
      .rowCount,
    0,
  );
  assert.equal(owner.attempts.has(originalId), false);
}

async function verifyHostCredentials(
  owner: Awaited<ReturnType<typeof startAuthority>>,
  directory: string,
) {
  // Establish the real host-side credential endpoint before entering the APK.
  // Retain status codes only, never bearer values or response bodies.
  const hostCredentialStatuses: number[] = [];
  for (const session of [owner.session, owner.otherSession]) {
    const response = await fetch(owner.api + "/credentials", {
      headers: { Authorization: "Bearer " + session },
      cache: "no-store",
    });
    hostCredentialStatuses.push(response.status);
    await response.body?.cancel();
  }
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "host-credential-status.json"),
    JSON.stringify(
      {
        sourceRevision,
        statuses: hostCredentialStatuses,
      },
      null,
      2,
    ) + "\n",
  );
  assert.deepEqual(hostCredentialStatuses, [200, 200], "host credential preflight");
}

async function verifyInstalledApp() {
  assert.equal(process.env.SYNC_QUALIFICATION_SOURCE_SHA, sourceRevision);
  assert.equal(
    process.env.SYNC_C2_DISPOSABLE_PROFILE,
    packageId,
    "only the disposable qualification app may be cleared",
  );
  assert.match(process.env.ANDROID_SERIAL ?? "", /^emulator-[0-9]+$/u);
  const apk = /^package:(\/data\/app\/[A-Za-z0-9_~+=./-]+\/base\.apk)$/u.exec(
    await command(["shell", "pm", "path", packageId]),
  )?.[1];
  assert.ok(apk !== undefined, "one installed qualification base APK required");
  assert.equal(
    (await command(["shell", "sha256sum", apk])).split(/\s+/u)[0],
    expectedApk,
    "actual installed APK bytes",
  );
  assert.equal(await command(["shell", "pm", "clear", packageId]), "Success");
}

await test(
  "installed Android refuses an admitted same-actor lease for a different Target without consuming the original",
  { timeout: 360_000 },
  async (t) => {
    await verifyInstalledApp();
    const key = process.env.PS_CLIENT_AUTH_KEY;
    assert.ok(key !== undefined && key.length > 0 && output !== undefined);
    assert.match(await command(["devices"]), /emulator-\d+\s+device/u);
    const pool = new Pool({
      connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture",
    });
    const owner = await startAuthority(
      pool,
      "http://127.0.0.1:8080",
      Buffer.from(key, "base64url"),
      { targetId: target },
    );
    let wrongTargetOwner: Awaited<ReturnType<typeof startAuthority>> | undefined;
    const links: Awaited<ReturnType<typeof openTestLink>>[] = [];
    const forwarded: string[] = [];
    async function connectTransport(authorityApi = owner.api) {
      assert.equal(forwarded.length, 0);
      assert.equal(links.length, 0);
      for (const [devicePort, hostPort] of [
        [4174, Number(new URL(authorityApi).port)],
        [8080, 8080],
      ] as const) {
        const link = await openTestLink(hostPort);
        links.push(link);
        const device = "tcp:" + String(devicePort);
        await command(["reverse", device, "tcp:" + String(link.port)]);
        forwarded.push(device);
      }
    }
    async function disconnectTransport() {
      const closed = await Promise.allSettled(links.splice(0).map((link) => link.close()));
      const removed = await Promise.allSettled(
        forwarded.splice(0).map((device) => command(["reverse", "--remove", device])),
      );
      for (const result of [...closed, ...removed]) {
        if (result.status === "rejected") {
          throw result.reason;
        }
      }
      const remaining = await command(["reverse", "--list"]);
      assert.ok(!remaining.includes("tcp:4174") && !remaining.includes("tcp:8080"));
    }
    t.after(async () => {
      try {
        await command(["shell", "am", "force-stop", packageId]);
      } finally {
        try {
          await disconnectTransport();
        } finally {
          try {
            await wrongTargetOwner?.close();
          } finally {
            try {
              await owner.close();
            } finally {
              await pool.end();
            }
          }
        }
      }
    });
    assert.equal(
      (await pool.query("SELECT id FROM notes WHERE id IN ($1,$2)", [noteId, otherId])).rowCount,
      0,
      "fresh disposable owner database required; this harness never erases an earlier result",
    );
    assert.equal(
      (
        await pool.query("SELECT request_id FROM command_receipts WHERE request_id=$1", [
          originalId,
        ])
      ).rowCount,
      0,
    );
    await pool.query(
      "INSERT INTO notes(id,owner_id,title,revision) VALUES ($1,'fixture-owner','before',1),($2,'fixture-other','foreign',1)",
      [noteId, otherId],
    );
    await verifyHostCredentials(owner, output);
    await connectTransport();
    await launch();
    await waitMarker("D19_WAIT_INITIAL_SESSION", "initial");
    await authenticate(owner.session + "," + owner.otherSession);
    await waitMarker("D19_CONNECTED_PROJECTED", "projected");
    await disconnectTransport();
    await tap("d19-queue");
    await waitMarker("D19_CONNECTED_QUEUED", "queued");
    await unchanged(pool, owner);
    const oldPid = await pid();
    assert.notEqual(oldPid, "");
    await command(["shell", "am", "force-stop", packageId]);
    assert.equal(await pid(), "");
    await launch();
    await waitMarker("D19_CONNECTED_REOPEN_READY", "reopened");
    const newPid = await pid();
    assert.ok(newPid !== "" && newPid !== oldPid);
    await unchanged(pool, owner);
    const foreignTarget = target + "-different";
    wrongTargetOwner = await startAuthority(
      pool,
      "http://127.0.0.1:8080",
      Buffer.from(key, "base64url"),
      { targetId: foreignTarget },
    );
    const response = await fetch(wrongTargetOwner.api + "/credentials", {
      headers: { Authorization: "Bearer " + wrongTargetOwner.session },
      cache: "no-store",
    });
    assert.equal(response.status, 200, "a genuinely admitted same-actor lease is required");
    const lease: unknown = await response.json();
    assert.ok(typeof lease === "object" && lease !== null && "actor" in lease && "target" in lease);
    assert.equal(lease.actor, "fixture-owner");
    assert.equal(lease.target, foreignTarget);
    await connectTransport(wrongTargetOwner.api);
    await authenticate(wrongTargetOwner.session);
    await waitMarker("D19_CONNECTED_SCOPE_REFUSED", "wrong-target");
    await unchanged(pool, owner);
    assert.equal(wrongTargetOwner.attempts.has(originalId), false);
    await flowEvidence(t, "android-same-actor-wrong-target", {
      sourceRevision,
      installedApkSha256: expectedApk,
      sameActor: "fixture-owner",
      expectedTarget: target,
      refusedTarget: foreignTarget,
      realCredentialStatus: 200,
      realNativeSQLite: true,
      nativeOfflineOriginalRetained: true,
      noNativeUploadAdmission: true,
      ownerEffects: 0,
      ownerReceipts: 0,
      productionDistribution: false,
    });
  },
);
