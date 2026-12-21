import test from "node:test";
import assert from "node:assert/strict";
import { feedback, parseFeedback } from "./feedback";
const data = {
  email: "sender+test@example.com",
  message: "  Great app!\nHow can I help?  ",
};
const origin = "https://studio.example.com";
function setup() {
  const sent: EmailMessageBuilder[] = [];
  const env = {
    STUDIO: origin,
    ALIAS: "hi@example.org",
    PRIMARY_INBOX: "a@example.net",
    SECONDARY_INBOX: "b@example.net",
    SECONDARY_VERIFIED: "false",
    EMAIL: {
      async send(value: EmailMessageBuilder) {
        sent.push(value);
        return { messageId: "test" };
      },
    } as SendEmail,
    FEEDBACK_LIMIT: { limit: async () => ({ success: true }) },
  };
  return { env, sent };
}
function post(payload: unknown, from = origin) {
  const body = JSON.stringify(payload);
  return new Request("https://worker.example.com/feedback", {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(new TextEncoder().encode(body).length),
      Origin: from,
    },
  });
}
test("a name is optional, reply-to uses the visitor and recipient is fixed", async () => {
  const { env, sent } = setup();
  const res = await feedback(
    post({ ...data, to: "stranger@example.org" }),
    env,
  );
  assert.equal(res.status, 204);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, env.PRIMARY_INBOX);
  assert.equal(sent[0].replyTo, data.email);
  assert.equal(
    sent[0].text,
    "Email: sender+test@example.com\n\n" + data.message.trim(),
  );
});
test("the optional name and message are sent only as plain text", async () => {
  const { env, sent } = setup();
  env.SECONDARY_VERIFIED = "true";
  assert.equal(
    (
      await feedback(
        post({ ...data, name: "  René  ", message: "<b>hello</b>" }),
        env,
      )
    ).status,
    204,
  );
  assert.deepEqual(
    sent.map((mail) => mail.to),
    [env.PRIMARY_INBOX, env.SECONDARY_INBOX],
  );
  assert.equal(sent[0].html, undefined);
  assert.equal(
    sent[0].text,
    "Name: René\nEmail: sender+test@example.com\n\n<b>hello</b>",
  );
});
test("missing and invalid values, extra-long inputs and line breaks in headers are rejected", async () => {
  const { env, sent } = setup();
  for (const bad of [
    {},
    { email: data.email },
    { message: "a" },
    { ...data, message: "   \n " },
    { ...data, email: "nope" },
    { ...data, email: "nope@com" },
    { ...data, email: "a@b.com\r\nBcc: other@c.com" },
    { ...data, name: 42 },
    { ...data, name: "a".repeat(101) },
    { ...data, message: "a".repeat(4001) },
  ]) {
    assert.equal(parseFeedback(bad), null);
    assert.equal((await feedback(post(bad), env)).status, 400);
  }
  assert.equal(
    (await feedback(post(data, "https://other.example.com"), env)).status,
    404,
  );
  assert.equal(
    (await feedback(post({ message: "a".repeat(30000) }), env)).status,
    413,
  );
  assert.equal(sent.length, 0);
});
test("rate limits and mail errors are surfaced without leaking destination addresses", async () => {
  const { env, sent } = setup();
  env.FEEDBACK_LIMIT.limit = async () => ({ success: false });
  assert.equal((await feedback(post(data), env)).status, 429);
  assert.equal(sent.length, 0);
  env.FEEDBACK_LIMIT.limit = async () => ({ success: true });
  env.EMAIL.send = async () => {
    throw Error(env.PRIMARY_INBOX);
  };
  const result = await feedback(post(data), env);
  assert.equal(result.status, 502);
  assert.equal(await result.text(), "");
});
test("form delivery still reaches the other inbox if either send fails", async () => {
  const { env } = setup();
  env.SECONDARY_VERIFIED = "true";
  const recipients = [env.PRIMARY_INBOX, env.SECONDARY_INBOX];
  for (const failed of recipients) {
    const attempts: unknown[] = [];
    env.EMAIL.send = async (value: EmailMessageBuilder) => {
      attempts.push(value.to);
      if (value.to === failed) throw Error("Unavailable");
      return { messageId: "test" };
    };
    assert.equal((await feedback(post(data), env)).status, 204);
    assert.deepEqual(attempts, recipients);
  }
});
