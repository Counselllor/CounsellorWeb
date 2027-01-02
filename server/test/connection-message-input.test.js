const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Types } = require("mongoose");
const User = require("../models/User");
const Connection = require("../models/ConnectionRequest");
const Conversation = require("../models/Conversation");
const { sendRequest, acceptRequest, rejectRequest, getRequests } =
  require("../controllers/connectionController");
const { getOrCreateConversation, getMessages, sendMessage, markConversationRead } =
  require("../controllers/messageController");

const user = { _id: new Types.ObjectId("aaaaaaaaaaaaaaaaaaaaaaaa") };
const other = "bbbbbbbbbbbbbbbbbbbbbbbb";

async function run(handler, overrides = {}) {
  const res = {
    code: 200,
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; },
  };
  await handler({ user, body: {}, params: {}, query: {}, ...overrides }, res);
  return res;
}

test("invalid IDs and self requests stop before user lookup", async t => {
  const find = t.mock.method(User, "findById", () => ({ select: async () => null }));
  for (const id of [undefined, null, [other], {}, "bad", String(user._id).toUpperCase()]) {
    assert.equal((await run(sendRequest, { body: { to: id } })).code, 400);
    assert.equal((await run(getOrCreateConversation, { body: { userId: id } })).code, 400);
  }
  assert.equal(find.mock.callCount(), 0);
});

test("invalid connection levels stop before lookup", async t => {
  const find = t.mock.method(User, "findById", () => ({ select: async () => null }));
  for (const level of [null, true, 6, -1, 1.5, [2], {}]) {
    assert.equal((await run(sendRequest, { body: { to: other, level } })).code, 400);
  }
  assert.equal(find.mock.callCount(), 0);
});

test("valid recipient uses an ObjectId and checks both directions for duplicates", async t => {
  const find = t.mock.method(User, "findById", () => ({ select: async () => ({}) }));
  const lookup = t.mock.method(Connection, "findOne", async () => ({ status: "pending" }));
  const res = await run(sendRequest, { body: { to: other.toUpperCase(), level: "2" } });
  assert.equal(res.code, 400);
  assert.match(res.body.message, /pending/);
  const id = find.mock.calls[0].arguments[0];
  assert.ok(id instanceof Types.ObjectId);
  assert.equal(String(id), other);
  assert.deepEqual(lookup.mock.calls[0].arguments[0].$or, [
    { from: user._id, to: id }, { from: id, to: user._id },
  ]);
});

test("connection status filters retain the signed-in user constraint", async t => {
  const find = t.mock.method(Connection, "find", () => ({
    populate() { return this; }, async sort() { return []; },
  }));
  for (const status of [undefined, "", "all", "pending", "accepted", "rejected"]) {
    const res = await run(getRequests, { query: { status } });
    assert.equal(res.code, 200);
    const filter = find.mock.calls.at(-1).arguments[0];
    assert.deepEqual(filter.$or, [{ from: user._id }, { to: user._id }]);
    assert.equal(filter.status, !status || status === "all" ? undefined : status);
  }
  for (const status of ["unknown", ["pending"], {}]) {
    assert.equal((await run(getRequests, { query: { status } })).code, 400);
  }
  assert.equal(find.mock.callCount(), 6);
});

test("only the recipient can decide on a pending request", async t => {
  const lookup = t.mock.method(Connection, "findById", async () => ({ to: other, status: "pending" }));
  for (const handler of [acceptRequest, rejectRequest]) {
    assert.equal((await run(handler, { params: { id: "bad" } })).code, 400);
    assert.equal((await run(handler, { params: { id: other } })).code, 403);
  }
  assert.equal(lookup.mock.callCount(), 2);
});

test("opening a chat requires an accepted connection in either direction", async t => {
  t.mock.method(User, "findById", () => ({ select: async () => ({}) }));
  const lookup = t.mock.method(Connection, "findOne", async () => null);
  const res = await run(getOrCreateConversation, { body: { userId: other } });
  assert.equal(res.code, 403);
  const id = new Types.ObjectId(other);
  assert.deepEqual(lookup.mock.calls[0].arguments[0].$or, [
    { from: user._id, to: id, status: "accepted" },
    { from: id, to: user._id, status: "accepted" },
  ]);
});

test("message history, send and read each require conversation membership", async t => {
  const find = t.mock.method(Conversation, "findOne", async () => null);
  for (const handler of [getMessages, sendMessage, markConversationRead]) {
    const body = { text: "Hello" };
    assert.equal((await run(handler, { params: { conversationId: "bad" }, body })).code, 400);
    assert.equal((await run(handler, { params: { conversationId: other }, body })).code, 404);
    assert.deepEqual(find.mock.calls.at(-1).arguments[0], {
      _id: new Types.ObjectId(other), participants: user._id,
    });
  }
  assert.equal(find.mock.callCount(), 3);
});

test("message text must be a nonempty string within the existing size limit", async t => {
  const find = t.mock.method(Conversation, "findOne", async () => null);
  for (const text of [null, 10, {}, ["hi"], "  ", "a".repeat(5001)]) {
    const res = await run(sendMessage, { params: { conversationId: other }, body: { text } });
    assert.equal(res.code, 400);
  }
  assert.equal(find.mock.callCount(), 0);
});
