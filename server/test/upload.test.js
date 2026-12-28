const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { Writable } = require("node:stream");
const { once } = require("node:events");
const express = require("express");
const { cloudinary, uploadCollegeImage } = require("../config/cloudinary");

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
let server, url;
before(async () => {
  const app = express();
  app.post("/", uploadCollegeImage.single("image"), (req, res) =>
    res.json({ name: req.body.name, path: req.file?.path, buffered: !!req.file?.buffer }));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port;
});
after(() => server.close());

function stub(t, fail = false) {
  return t.mock.method(cloudinary.uploader, "upload_stream", (options, done) =>
    new Writable({
      write(chunk, encoding, cb) { cb(); },
      final(cb) {
        if (fail) done(new Error("private provider details"));
        else done(null, {
          secure_url: "https://example.test/image/upload/v1/test.png",
          public_id: "test",
        });
        cb();
      },
    }));
}

async function send(data, type = "image/png", field = "image") {
  const body = new FormData();
  body.append("name", "Example");
  if (data) body.append(field, new Blob([data], { type }), "test.png");
  return fetch(url, { method: "POST", body });
}

test("PNG reaches the uploader and controller receives the delivery URL", async (t) => {
  const upload = stub(t);
  const response = await send(png);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    name: "Example", path: "https://example.test/image/upload/f_auto/v1/test.png", buffered: false,
  });
  assert.equal(upload.mock.calls[0].arguments[0].folder, "counsellor/colleges");
});

test("image is optional", async (t) => {
  const upload = stub(t);
  assert.deepEqual(await (await send()).json(), { name: "Example", buffered: false });
  assert.equal(upload.mock.callCount(), 0);
});

test("reject invalid image headers, mismatched MIME and wrong field before upload", async (t) => {
  const upload = stub(t);
  assert.equal((await send("plain text")).status, 415);
  assert.equal((await send(png, "image/jpeg")).status, 415);
  assert.equal((await send(png, "image/png", "other")).status, 400);
  assert.equal(upload.mock.callCount(), 0);
});

test("accept the size boundary and reject one extra byte", async (t) => {
  const upload = stub(t);
  const data = Buffer.alloc(5 * 1024 * 1024 + 1);
  png.copy(data);
  assert.equal((await send(data.subarray(0, -1))).status, 200);
  assert.equal((await send(data)).status, 413);
  assert.equal(upload.mock.callCount(), 1);
});

test("provider errors return a generic message", async (t) => {
  stub(t, true);
  const response = await send(png);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { message: "Image upload failed" });
});
