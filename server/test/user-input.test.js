const { test } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { getAllUsers, updateUserProfile, updateUserById } = require("../controllers/userController");
const { getStudentsByCollege, getCoursesByCollege } = require("../controllers/studentController");
const { validateProfileUpdate, validateUserQuery } = require("../middleware/validators");

const id = "0123456789abcdef01234567";
const params = { id, collegeId: id };
function response() {
  return {
    code: 200,
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; },
  };
}

// Replace only the database boundary and preserve Mongoose's chainable interface.
function mockQuery(t, method) {
  return t.mock.method(User, method, () => ({
    select() { return this; }, populate() { return this; },
    sort() { return this; }, limit() { return this; }, skip() { return this; },
    then(resolve) { resolve(method === "find" ? [] : { _id: id }); },
  }));
}

test("user filters use literal search and the same count filter", async t => {
  const find = mockQuery(t, "find");
  const count = t.mock.method(User, "countDocuments", async () => 0);
  const query = { search: "a.b+c", college: id, role: "user", course: " MBA " };
  const res = response();
  await getAllUsers({ query }, res);
  assert.equal(res.code, 200);
  const filter = find.mock.calls[0].arguments[0];
  assert.equal(filter.course, "MBA");
  assert.equal(filter.role, "user");
  assert.equal(String(filter.college), id);
  assert.equal(filter.$or[0].name.$regex, "a\\.b\\+c");
  assert.deepEqual(count.mock.calls[0].arguments[0], filter);
});

test("invalid list filters are rejected before lookup", async t => {
  const find = mockQuery(t, "find");
  for (const query of [{ role: ["user"] }, { college: "bad" }, { course: {} }, { search: [] }]) {
    const res = response();
    await getAllUsers({ query }, res);
    assert.equal(res.code, 400);
  }
  assert.equal(find.mock.callCount(), 0);
});

test("students can filter by course or select all, excluding admins", async t => {
  const find = mockQuery(t, "find");
  for (const course of ["all", "MBA"]) {
    const res = response();
    await getStudentsByCollege({ params, query: { course } }, res);
    assert.equal(res.code, 200);
    const filter = find.mock.calls.at(-1).arguments[0];
    assert.equal(String(filter.college), id);
    assert.deepEqual(filter.role, { $ne: "admin" });
    assert.equal(filter.course, course === "all" ? undefined : course);
  }
});

test("invalid student course or college is rejected before lookup", async t => {
  const find = mockQuery(t, "find");
  const distinct = t.mock.method(User, "distinct", async () => []);
  for (const handler of [getStudentsByCollege, getCoursesByCollege]) {
    const res = response();
    await handler({ params: { collegeId: "bad" }, query: {} }, res);
    assert.equal(res.code, 400);
  }
  const res = response();
  await getStudentsByCollege({ params, query: { course: ["MBA"] } }, res);
  assert.equal(res.code, 400);
  assert.equal(find.mock.callCount() + distinct.mock.callCount(), 0);
});

test("current profile form still updates the signed-in account", async t => {
  const write = mockQuery(t, "findByIdAndUpdate");
  const body = { name: "Demo Student", bio: "", course: "MBA", year: "2", skills: ["JS"] };
  const res = response();
  await updateUserProfile({ user: { _id: id }, body }, res);
  assert.equal(res.code, 200);
  const [target, update, options] = write.mock.calls[0].arguments;
  assert.equal(target, id);
  assert.deepEqual(update, { $set: body });
  assert.equal(options.runValidators, true);
});

test("self updates reject restricted or malformed fields without writing", async t => {
  const write = mockQuery(t, "findByIdAndUpdate");
  for (const body of [{ role: "admin" }, { rating: 5 }, { bio: {} }, { skills: [42] }, {}]) {
    const res = response();
    await updateUserProfile({ user: { _id: id }, body }, res);
    assert.equal(res.code, 400);
  }
  assert.equal(write.mock.callCount(), 0);
});

test("administrator updates preserve hashing and reject non-admin callers", async t => {
  const write = mockQuery(t, "findByIdAndUpdate");
  const body = Object.freeze({ role: "counsellor", password: "DummyOnly42" });
  const blocked = response();
  await updateUserById({ user: { role: "user" }, params, body }, blocked);
  assert.equal(blocked.code, 403);
  assert.equal(write.mock.callCount(), 0);
  const res = response();
  await updateUserById({ user: { role: "admin" }, params, body }, res);
  assert.equal(res.code, 200);
  const fields = write.mock.calls[0].arguments[1].$set;
  assert.equal(fields.role, body.role);
  assert.ok(await bcrypt.compare(body.password, fields.password));
});

test("validators check field types before trimming", async () => {
  for (const [rules, req] of [
    [validateProfileUpdate, { body: { bio: 123 } }],
    [validateUserQuery, { query: { search: ["sample"] } }],
  ]) {
    for (const rule of rules.slice(0, -1)) await rule.run(req);
    const res = response();
    rules.at(-1)(req, res, () => assert.fail("expected validation error"));
    assert.equal(res.code, 400);
  }
});
