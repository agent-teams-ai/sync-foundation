import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import * as contractExports from "@agent-teams/sync-contracts";

assert.deepEqual(Object.keys(contractExports), [], "contracts have no implementation exports");
assert.throws(() => import.meta.resolve("@agent-teams/sync-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@powersync/common"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@get-modular/assembly"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@agent-teams/engineering-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@agent-teams/sync-contracts/dist/features/command-upload/contracts/upload.js"),
  { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
const manifest: unknown = JSON.parse(await readFile("node_modules/@agent-teams/sync-contracts/package.json", "utf8"));
assert.ok(typeof manifest === "object" && manifest !== null);
const fields = Object.fromEntries(Object.entries(manifest));
assert.equal(fields.dependencies, undefined, "contract-only artifact must not require runtime packages");
assert.equal(fields.optionalDependencies, undefined);
// Private qualification artifacts admit the exact workspace catalog cohort.
// The independent public SDK consumer separately checks its compatibility ranges.
assert.deepEqual(fields.peerDependencies, { "@get-modular/assembly": "0.8.0", "@powersync/common": "2.5.0" });
assert.deepEqual(fields.peerDependenciesMeta, { "@get-modular/assembly": { optional: true }, "@powersync/common": { optional: true } });
assert.throws(() => import.meta.resolve("node-or-bun"), { code: "ERR_MODULE_NOT_FOUND" });
