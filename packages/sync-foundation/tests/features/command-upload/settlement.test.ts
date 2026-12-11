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

await test("settlement retains the submitted command when a pending view advances during the await", async () => {
  const original = Object.freeze({ requestId: "original-request" });
  const following = Object.freeze({ requestId: "following-request" });
  const receipt = Object.freeze({ requestId: original.requestId, status: "accepted" });
  let visible: { readonly requestId: string } = original;
  const phases: string[] = [];
  await settleUpload({
    get command() { return visible; },
    async complete() { phases.push("complete"); },
  }, {
    async submit(command) {
      assert.equal(command, original);
      phases.push("submit");
      await Promise.resolve();
      visible = following;
      return receipt;
    },
    async persistReceipt(command, actual) {
      assert.equal(command, original, "the receipt belongs to the command actually submitted");
      assert.equal(actual, receipt);
      phases.push("persist");
    },
  });
  assert.equal(visible, following);
  assert.deepEqual(phases, ["submit", "persist", "complete"]);
});
