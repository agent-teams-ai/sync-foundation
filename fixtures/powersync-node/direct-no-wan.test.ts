import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { networkInterfaces } from "node:os";
import { isAbsolute } from "node:path";
import { test } from "node:test";

await test(
  "Linux isolated worker reads, watches and resolves owner commands with PostgreSQL over a Unix socket and no PowerSync",
  { timeout: 120_000 },
  async (t) => {
    assert.equal(process.platform, "linux");
    assert.equal(
      process.env.SYNC_QUALIFICATION_NO_WAN,
      "1",
      "Use the explicit isolated native job",
    );
    assert.deepEqual(Object.keys(networkInterfaces()), ["lo"]);
    const routes = await readFile("/proc/self/net/route", "utf8");
    assert.ok(
      !routes
        .split("\n")
        .slice(1)
        .some((line) => line.trim().split(/\s+/u)[1] === "00000000"),
    );
    const socket = process.env.PGHOST;
    assert.ok(
      socket !== undefined && isAbsolute(socket),
      "PostgreSQL must use the mounted Unix socket",
    );
    const hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        assert.ok(
          !specifier.startsWith("@powersync/") &&
            specifier !== "better-sqlite3" &&
            !specifier.startsWith("@journeyapps/") &&
            specifier !== "node:sqlite" &&
            specifier !== "sqlite" &&
            !specifier.startsWith("@agent-teams/engineering-foundation"),
          "The direct runtime must not load a replica engine, SQLite or Foundation",
        );
        const resolved = nextResolve(specifier, context);
        assert.ok(
          resolved.url !== "node:sqlite" &&
            !/\/node_modules\/(?:@powersync\/|@journeyapps\/|better-sqlite3\/|@agent-teams\/engineering-foundation\/)/u.test(
              resolved.url,
            ),
          "The direct runtime must not load a replica engine, SQLite or Foundation through a resolved path",
        );
        return resolved;
      },
    });
    try {
      const { Pool } = await import("pg");
      const { startAuthority } = await import("./authority.ts");
      const { directOwnerJourney, directOwnerRecoveryJourney } = await import("./direct-read-watch.test-support.ts");
      const { flowEvidence } = await import("./replication.test-support.ts");
      const config = {
        host: socket,
        database: "fixture",
        user: "fixture",
        connectionTimeoutMillis: 2_000,
        query_timeout: 2_000,
      };
      const pool = new Pool(config);
      const authority = await startAuthority(
        pool,
        "http://unused-direct-reference",
        randomBytes(32),
      );
      try {
        await directOwnerJourney(pool, authority, t, "linux-direct-no-wan");
        await directOwnerRecoveryJourney(config, t);
        await flowEvidence(t, "linux-network-isolation", {
          interfaces: Object.keys(networkInterfaces()),
          defaultRoute: false,
          postgresTransport: "unix-socket",
          replicaImportsRejected: true,
          sqliteAndFoundationImportsRejected: true,
        });
      } finally {
        await authority.close();
        await pool.end();
      }
    } finally {
      hooks.deregister();
    }
  },
);
