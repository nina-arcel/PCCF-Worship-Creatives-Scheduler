import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { emailConfigured, explainMailError, mailProblems, mailSettings } from "./mailer.js";

const names = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"];
const original = Object.fromEntries(names.map((name) => [name, process.env[name]]));
function use(values: Record<string, string>) {
  for (const name of names) delete process.env[name];
  Object.assign(process.env, values);
}
afterEach(() => {
  for (const name of names) {
    if (original[name] === undefined) delete process.env[name];
    else process.env[name] = original[name];
  }
});

test("forgives spaces and quotes pasted into the settings", () => {
  use({
    SMTP_HOST: " smtp.gmail.com ", SMTP_PORT: "465 ", SMTP_USER: '"team@example.test"',
    SMTP_PASS: "abcd efgh ijkl mnop", EMAIL_FROM: '"PCCF Scheduler <team@example.test>"',
  });
  assert.deepEqual(mailSettings(), {
    host: "smtp.gmail.com", port: 465, user: "team@example.test",
    pass: "abcdefghijklmnop", from: "PCCF Scheduler <team@example.test>",
  });
  assert.deepEqual(mailProblems(), []);
});

test("keeps spaces in other providers' passwords", () => {
  use({ SMTP_HOST: "smtp.example.test", SMTP_USER: "u", SMTP_PASS: "a b", EMAIL_FROM: "x@example.test" });
  assert.equal(mailSettings().pass, "a b");
});

test("falls back to the account's address when the sender has none", () => {
  use({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "team@example.test", SMTP_PASS: "x", EMAIL_FROM: "PCCF" });
  assert.deepEqual(mailSettings().from, { name: "PCCF", address: "team@example.test" });
  assert.equal(emailConfigured(), true);
});

test("names each missing setting", () => {
  use({});
  assert.deepEqual(mailProblems(), ["SMTP_HOST is missing", "SMTP_USER is missing", "SMTP_PASS is missing"]);
  assert.equal(emailConfigured(), false);
});

test("explains common failures", () => {
  assert.match(explainMailError({ code: "EAUTH" }), /app password/);
  assert.match(explainMailError({ code: "ETIMEDOUT" }), /SMTP_HOST and SMTP_PORT/);
  assert.match(explainMailError(new Error("other")), /could not be sent/);
});
