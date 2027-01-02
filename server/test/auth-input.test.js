const { test } = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/User");
const { registerUser, loginUser } = require("../controllers/authController");
const { validateRegister, validateLogin } = require("../middleware/validators");

const registration = {
  name: "Demo Student", username: "demo_student", email: "demo@example.com",
  password: "DummyOnly42", college: "0123456789abcdef01234567",
};

function response() {
  return {
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; },
  };
}

for (const [label, handler, rules, fields] of [
  ["registration", registerUser, validateRegister, registration],
  ["login", loginUser, validateLogin, { username: "demo_student", password: registration.password }],
]) {
  test(label + " rejects non-string inputs before sanitizing", async () => {
    for (const key of Object.keys({ ...fields, email: registration.email })) {
      const req = { body: { ...fields, [key]: [registration[key]] } };
      for (const rule of rules.slice(0, -1)) await rule.run(req);
      const res = response();
      rules.at(-1)(req, res, () => assert.fail("accepted an array"));
      assert.equal(res.code, 400);
      assert.ok(res.data.errors.some(e => e.field === key));
    }
  });

  test(label + " rejects malformed fields before database access", async t => {
    const lookup = t.mock.method(User, "findOne", async () => null);
    for (const key of Object.keys({ ...fields, email: registration.email })) {
      for (const value of [null, {}, [], 42]) {
        const res = response();
        await handler({ body: { ...fields, [key]: value } }, res);
        assert.equal(res.code, 400, key);
      }
    }
    assert.equal(lookup.mock.callCount(), 0);
  });
}

test("registration checks normalized email and username", async t => {
  const lookup = t.mock.method(User, "findOne", async q => q.username ? {} : null);
  const res = response();
  await registerUser({ body: { ...registration, username: " demo_student " } }, res);
  assert.deepEqual(lookup.mock.calls.map(c => c.arguments[0]), [
    { email: registration.email }, { username: registration.username },
  ]);
  assert.equal(res.code, 400);
  assert.equal(res.data.message, "Username already taken");
});

test("login supports email and username and preserves generic failure", async t => {
  const lookup = t.mock.method(User, "findOne", async () => null);
  for (const id of [{ email: " Demo@example.com " }, { username: " demo_student " }]) {
    const res = response();
    await loginUser({ body: { ...id, password: registration.password } }, res);
    assert.equal(res.code, 401);
    assert.equal(res.data.message, "Invalid credentials");
  }
  assert.deepEqual(lookup.mock.calls.map(c => c.arguments[0]), [
    { email: registration.email }, { username: registration.username },
  ]);
});

const { forgotPassword, resetPassword } = require("../controllers/authController");

test("reset requests keep email and reset link out of logs and responses", async t => {
  const log = t.mock.method(console, "log", () => {});
  const error = t.mock.method(console, "error", () => {});
  const user = { email: registration.email, save: async () => {} };
  const lookup = t.mock.method(User, "findOne", async () => user);
  const known = response();
  await forgotPassword({ body: { email: user.email } }, known);
  assert.match(user.resetPasswordToken, /^[a-f0-9]{64}$/);
  lookup.mock.mockImplementation(async () => null);
  const unknown = response();
  await forgotPassword({ body: { email: "unknown@example.com" } }, unknown);
  assert.deepEqual(known.data, unknown.data);
  assert.doesNotMatch(JSON.stringify(known.data), /@|reset-password|[a-f0-9]{64}/);
  assert.equal(log.mock.callCount() + error.mock.callCount(), 0);
});

test("reset handlers never log raw database errors", async t => {
  const error = t.mock.method(console, "error", () => {});
  t.mock.method(User, "findOne", () => { throw new Error("private@example.com test-token"); });
  for (const handler of [forgotPassword, resetPassword]) {
    const res = response();
    await handler({ body: registration, params: { token: "test-token" } }, res);
    assert.equal(res.code, 500);
    assert.doesNotMatch(JSON.stringify(res.data), /private@example.com|test-token/);
  }
  for (const call of error.mock.calls) {
    assert.doesNotMatch(JSON.stringify(call.arguments), /private@example.com|test-token/);
  }
});
