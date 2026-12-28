import assert from "node:assert/strict";
import { checkNamespaces } from "@get-modular/conformance";
import { createPowerSyncEntry, routedPowerSyncEntry, powerSyncHostInput } from "@agent-teams/sync-foundation/get-modular";

const fixed = createPowerSyncEntry({
  table: "namespace-test",
  decode: (id) => id,
  submit: async () => "accepted",
  persistReceipt: () => Promise.resolve(),
  fetchCredentials: async () => null,
});
// Explicit inventory of the SDK's actual public entries and borrowed inputs.
const declarations = [fixed.declaration, routedPowerSyncEntry.declaration, powerSyncHostInput.declaration];
assert.deepEqual(declarations.map(({ moduleId, implementationId }) => [moduleId, implementationId]), [
  ["sync-foundation/command-upload", "sync-foundation/powersync-upload"],
  ["sync-foundation/command-upload", "sync-foundation/powersync-upload-input"],
  ["sync-foundation/upload-host", "sync-foundation/upload-host/borrowed"],
], "Published module and implementation IDs must remain unchanged");
checkNamespaces({ namespace: "sync-foundation", declarations });
for (const declaration of declarations) {
  const previous = { ...declaration, owner: { ...declaration.owner, authority: "agent-teams-sync-foundation" } };
  assert.throws(() => { checkNamespaces({ namespace: "sync-foundation", declarations: [previous] }); }, {
    code: "conformance.namespaces.violation",
    details: { violations: [{ implementationId: declaration.implementationId,
      rule: "owner-authority", value: "agent-teams-sync-foundation", expected: "sync-foundation" }] },
  });
}
console.log(`Sync namespaces: ${declarations.length} actual declaration(s) passed; previous owner metadata rejected`);
