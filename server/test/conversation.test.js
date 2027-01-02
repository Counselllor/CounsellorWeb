const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const [a, b, c] = ["a", "b", "c"].map(ch => ch.repeat(24));

test("one lookup index and a separate unique key for pairs", () => {
    const indexes = Conversation.schema.indexes();
    const lookup = indexes.filter(([keys]) => keys.participants);
    assert.equal(lookup.length, 1);
    assert.ok(!lookup[0][1].unique);
    const [, options] = indexes.find(([keys]) => keys.conversationKey);
    assert.equal(options.unique, true);
    assert.deepEqual(options.partialFilterExpression, { conversationKey: { $type: "string" } });
});

test("saving either direction derives one canonical key", async () => {
    for (const participants of [[a, b], [b.toUpperCase(), a]]) {
        const doc = new Conversation({ participants });
        await doc.validate();
        assert.equal(doc.conversationKey, a + ":" + b);
    }
});

test("self chats and malformed pairs are rejected", async () => {
    await assert.rejects(Conversation.forPair(a, a.toUpperCase()), /distinct/);
    await assert.rejects(Conversation.forPair(a, "invalid"), /valid/);
    await assert.rejects(new Conversation({ participants: [a,b,c] }).validate());
});

test("legacy chat remains accessible without creating a duplicate", async (t) => {
    const legacy = { _id: 123 };
    t.mock.method(Conversation, "init", async () => {});
    t.mock.method(Conversation, "findOne", async query => {
        if (query.conversationKey !== null) return null;
        assert.deepEqual(query.participants, { $all: [a,b], $size: 2 });
        return legacy;
    });
    t.mock.method(Conversation, "create", () => assert.fail("unexpected insert"));
    assert.equal(await Conversation.forPair(b, a), legacy);
});

test("concurrent inserts reuse the winner and allow a second partner", async (t) => {
    const rows = new Map();
    t.mock.method(Conversation, "init", async () => {});
    t.mock.method(Conversation, "findOne", async q => rows.get(q.conversationKey));
    t.mock.method(Conversation, "create", async data => {
        const doc = new Conversation(data);
        await doc.validate();
        if (rows.has(doc.conversationKey)) {
            throw Object.assign(new Error("duplicate"), { code: 11000, keyPattern: { conversationKey: 1 } });
        }
        rows.set(doc.conversationKey, doc);
        return doc;
    });
    const [ab, ba, ac] = await Promise.all([
        Conversation.forPair(a,b), Conversation.forPair(b,a), Conversation.forPair(a,c),
    ]);
    assert.equal(ab, ba);
    assert.notEqual(ab, ac);
    assert.equal(rows.size, 2);
    assert.equal(ab.unreadCounts.get(b), 0);
});

test("unrelated index errors propagate", async (t) => {
    t.mock.method(Conversation, "init", async () => {});
    t.mock.method(Conversation, "findOne", async () => null);
    const err = Object.assign(new Error("unrelated"), { code: 11000, keyPattern: { participants: 1 } });
    t.mock.method(Conversation, "create", async () => { throw err; });
    await assert.rejects(Conversation.forPair(a,b), error => error === err);
});

if (process.env.RUN_LOCAL_DM_TEST === "1") {
    test("Docker MongoDB enforces pair uniqueness across concurrent requests", async () => {
        const name = "dm_test_" + new mongoose.Types.ObjectId().toString();
        const conn = await mongoose.createConnection("mongodb://127.0.0.1:27018/counsellor_test", {
            serverSelectionTimeoutMS: 5000, directConnection: true,
        }).asPromise();
        try {
            const Model = conn.model("Conversation", Conversation.schema, name);
            await Model.init();
            const results = await Promise.all(Array.from({ length: 10 }, (_, i) =>
                i % 2 ? Model.forPair(a,b) : Model.forPair(b,a)));
            assert.equal(new Set(results.map(doc => doc.id)).size, 1);
            await Model.forPair(a,c);
            assert.equal(await Model.countDocuments(), 2);
            await assert.rejects(Model.create({ participants: [b,a] }), { code: 11000 });
            const old = await Model.collection.insertOne({
                participants: [c,b].map(id => new mongoose.Types.ObjectId(id)),
            });
            assert.equal((await Model.forPair(b,c)).id, String(old.insertedId));
        } finally {
            try { await conn.dropCollection(name); } finally { await conn.close(); }
        }
    });
}

test("controller blocks self-chat and users without an accepted connection", async (t) => {
    const { getOrCreateConversation } = require("../controllers/messageController");
    const User = require("../models/User");
    const Request = require("../models/ConnectionRequest");
    const lookup = t.mock.method(User, "findById", () => ({ select: async () => ({ _id: b }) }));
    t.mock.method(Request, "findOne", async () => null);
    const open = t.mock.method(Conversation, "forPair", async () => null);
    const res = { status(code) { this.code = code; return this; }, json() {} };
    for (const [userId, code] of [[a.toUpperCase(), 400], [b, 403]]) {
        await getOrCreateConversation({ user: { _id: a }, body: { userId } }, res);
        assert.equal(res.code, code);
    }
    assert.equal(lookup.mock.callCount(), 1);
    assert.equal(open.mock.callCount(), 0);
});
