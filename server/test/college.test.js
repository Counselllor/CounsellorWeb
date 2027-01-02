const { test } = require("node:test");
const assert = require("node:assert/strict");
const College = require("../models/College");

test("college save generates and refreshes the slug before writing", async (t) => {
  // Exercise real Mongoose validation and middleware without a database.
  const insert = t.mock.method(College.collection, "insertOne", async (doc) => ({
    acknowledged: true,
    insertedId: doc._id,
  }));
  const update = t.mock.method(College.collection, "updateOne", async () => ({
    acknowledged: true,
    matchedCount: 1,
    modifiedCount: 1,
  }));

  const college = new College({ name: "Example Institute!", location: "Test City" });
  await college.save();
  assert.equal(insert.mock.calls[0].arguments[0].slug, "example-institute");

  college.name = "Example University";
  await college.save();
  assert.equal(update.mock.calls[0].arguments[1].$set.slug, "example-university");
});

test("college save requires a name before writing", async (t) => {
  const insert = t.mock.method(College.collection, "insertOne", async () => ({}));
  await assert.rejects(new College({ location: "Test City" }).save(), (err) =>
    err.name === "ValidationError" && err.errors.name.kind === "required"
  );
  assert.equal(insert.mock.callCount(), 0);
});
