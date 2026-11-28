import assert from "node:assert/strict";
import { test } from "node:test";
import { settleUpload } from "../../../src/features/command-upload/application/use-cases/settle-upload.ts";

await test("receipt durability precedes completion; unknown transport and receipt failure retain work", async () => {
  const phases: string[] = [];
  const pending = { command: "edit", async complete() { phases.push("complete"); } };
  const owner = {
    async submit() { phases.push("submit"); return "accepted"; },
    async persistReceipt() { phases.push("persist"); },
  };
  await assert.rejects(settleUpload(pending, {
    ...owner, async submit() { throw new Error("unknown"); },
  }), /unknown/);
  await assert.rejects(settleUpload(pending, {
    ...owner, async persistReceipt() { throw new Error("disk"); },
  }), /disk/);
  assert.deepEqual(phases, ["submit"]);
  await settleUpload(pending, owner);
  assert.deepEqual(phases, ["submit", "submit", "persist", "complete"]);
});
