import test from "node:test";
import assert from "node:assert/strict";
import worker from "./index";

const env = {
  ALIAS: "hi@example.org",
  PRIMARY_INBOX: "first@example.net",
  SECONDARY_INBOX: "second@example.net",
  SECONDARY_VERIFIED: "true",
};
function incoming(to = env.ALIAS, fail: string[] = []) {
  const attempts: string[] = [];
  let rejected = false;
  const message = {
    to,
    setReject() {
      rejected = true;
    },
    async forward(address: string) {
      attempts.push(address);
      if (fail.includes(address)) throw new Error("Unavailable");
      return { messageId: "test" };
    },
  };
  return { attempts, message, rejected: () => rejected };
}
test("a feedback message reaches both inboxes exactly once", async () => {
  const m = incoming("HI@example.org");
  await worker.email(m.message, env);
  assert.deepEqual(m.attempts, [env.PRIMARY_INBOX, env.SECONDARY_INBOX]);
});
for (const failed of [env.PRIMARY_INBOX, env.SECONDARY_INBOX]) {
  test("an unavailable inbox does not block the other: " + failed, async () => {
    const m = incoming(env.ALIAS, [failed]);
    await worker.email(m.message, env);
    assert.equal(m.attempts.length, 2);
  });
}
test("total failure is not acknowledged as success", async () => {
  const m = incoming(env.ALIAS, [env.PRIMARY_INBOX, env.SECONDARY_INBOX]);
  await assert.rejects(worker.email(m.message, env));
});
test("no catch-all, duplicates or forwarding loop", async () => {
  const other = incoming("other@example.org");
  await worker.email(other.message, env);
  assert.ok(other.rejected());
  assert.deepEqual(other.attempts, []);
  for (const target of [env.PRIMARY_INBOX, env.ALIAS]) {
    const m = incoming();
    await worker.email(m.message, { ...env, SECONDARY_INBOX: target });
    assert.deepEqual(m.attempts, [env.PRIMARY_INBOX]);
  }
});
test("a missing or unverified second inbox preserves primary delivery", async () => {
  for (const settings of [
    { ...env, SECONDARY_VERIFIED: "false" },
    { ...env, SECONDARY_INBOX: undefined },
  ]) {
    const m = incoming();
    await worker.email(m.message, settings);
    assert.deepEqual(m.attempts, [env.PRIMARY_INBOX]);
  }
});
