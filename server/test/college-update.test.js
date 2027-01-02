const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Types } = require("mongoose");
const College = require("../models/College");
const { updateCollege } = require("../controllers/collegeController");

const id = "0123456789abcdef01234567";
const url = "https://example.com/college.jpg";

async function edit(body, file, target = id) {
  const res = {
    code: 200,
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; },
  };
  await updateCollege({ params: { id: target }, body, file }, res);
  return res;
}

test("college form updates only expected values and generates the slug on the server", async t => {
  const write = t.mock.method(College, "findByIdAndUpdate", async () => ({ _id: id }));
  const body = Object.freeze({
    name: " Demo College ", location: " Faridabad ", address: "", description: "",
    email: "office@example.com", phone: "9876543210", websiteUrl: "https://example.com", imageUrl: url,
  });
  const res = await edit(body);
  assert.equal(res.code, 200);
  const [target, update, options] = write.mock.calls[0].arguments;
  assert.ok(target instanceof Types.ObjectId);
  assert.equal(String(target), id);
  assert.deepEqual(update, { $set: {
    ...body, name: "Demo College", location: "Faridabad", slug: "demo-college",
  } });
  assert.deepEqual(options, { new: true, runValidators: true });
});

test("partial updates keep omitted fields and allow clearing optional text", async t => {
  const write = t.mock.method(College, "findByIdAndUpdate", async () => ({}));
  const body = Object.assign(Object.create(null), { description: "  ", email: "", phone: "" });
  assert.equal((await edit(body)).code, 200);
  assert.deepEqual(write.mock.calls[0].arguments[1], { $set: { description: "", email: "", phone: "" } });
});

test("uploaded image wins over the old URL and works without text fields", async t => {
  const write = t.mock.method(College, "findByIdAndUpdate", async () => ({}));
  for (const body of [undefined, { imageUrl: "https://example.com/old.jpg" }]) {
    assert.equal((await edit(body, { path: url })).code, 200);
    assert.deepEqual(write.mock.calls.at(-1).arguments[1], { $set: { imageUrl: url } });
  }
});

test("invalid IDs, empty edits and unsupported fields cause no writes", async t => {
  const write = t.mock.method(College, "findByIdAndUpdate", async () => ({}));
  assert.equal((await edit({ location: "Delhi" }, undefined, "invalid")).code, 400);
  for (const body of [null, {}, [], { name: "Demo", slug: "other" }, { createdAt: "today" },
    { name: ["Demo"] }, { address: {} }, { location: " " }, { name: "!!!" }]) {
    assert.equal((await edit(body)).code, 400);
  }
  assert.equal(write.mock.callCount(), 0);
});

test("malformed contact fields and long descriptions are rejected", async t => {
  const write = t.mock.method(College, "findByIdAndUpdate", async () => ({}));
  for (const body of [{ email: "invalid" }, { phone: "abc" }, { websiteUrl: "not a URL" },
    { imageUrl: "file:///demo" }, { description: "a".repeat(2001) }]) {
    assert.equal((await edit(body)).code, 400);
  }
  assert.equal(write.mock.callCount(), 0);
});

test("missing college returns 404 and a duplicate name returns 409", async t => {
  const write = t.mock.method(College, "findByIdAndUpdate", async () => null);
  assert.equal((await edit({ name: "Demo College" })).code, 404);
  write.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: 11000 }); });
  assert.equal((await edit({ name: "Demo College" })).code, 409);
});

test("Mongoose sends only the selected text change and its timestamp to storage", async t => {
  const write = t.mock.method(College.collection, "findOneAndUpdate", async () => null);
  const res = await edit({ location: " Delhi " });
  assert.equal(res.code, 404);
  const [filter, update] = write.mock.calls[0].arguments;
  assert.equal(String(filter._id), id);
  assert.equal(update.$set.location, "Delhi");
  assert.ok(update.$set.updatedAt instanceof Date);
  assert.deepEqual(Object.keys(update.$set).sort(), ["location", "updatedAt"]);
});
