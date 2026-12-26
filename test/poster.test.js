import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import sharp from "sharp";

process.env.AI_PROVIDER = "mock";
process.env.BG_REMOVAL_PROVIDER = "none";
process.env.POSTER_AI_COPY = "false";
process.env.RATE_LIMIT_MAX = "100";
process.env.POSTER_RATE_LIMIT_MAX = "100";
process.env.TRUST_PROXY = "false";

const { app } = await import("../src/app.js");

let server;
let baseUrl;
let samplePng;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  samplePng = await sharp({
    create: { width: 300, height: 300, channels: 3, background: "#c97b4a" },
  })
    .png()
    .toBuffer();
});

after(() => {
  server.close();
});

function buildPosterForm({ withPhoto = true, namaUsaha = "Kopi Senja" } = {}) {
  const form = new FormData();
  if (withPhoto) {
    form.append("photos", new Blob([samplePng], { type: "image/png" }), "produk.png");
  }
  if (namaUsaha) form.append("namaUsaha", namaUsaha);
  form.append("produk", "Kopi Susu Gula Aren");
  form.append("harga", "Mulai Rp18.000");
  form.append("kontak", "WA 0812-3456-7890");
  form.append("gaya", "hangat");
  form.append("hapusBg", "false");
  return form;
}

test("POST /api/umkm/poster menolak request tanpa foto", async () => {
  const res = await fetch(`${baseUrl}/api/umkm/poster`, {
    method: "POST",
    body: buildPosterForm({ withPhoto: false }),
  });
  assert.equal(res.status, 400);
});

test("GET /api/umkm/poster/styles mengembalikan daftar preset", async () => {
  const res = await fetch(`${baseUrl}/api/umkm/poster/styles`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.data));
  assert.ok(body.data.length >= 10);
  const ids = body.data.map((style) => style.id);
  for (const id of ["hangat", "elegan", "bersih", "gelap", "segar", "minimal"]) {
    assert.ok(ids.includes(id), `style ${id} harus ada`);
  }
});

test("POST /api/umkm/poster menghasilkan PNG 1080x1350", async () => {
  const res = await fetch(`${baseUrl}/api/umkm/poster`, {
    method: "POST",
    body: buildPosterForm(),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(res.headers.get("x-poster-gaya"), "hangat");
  assert.equal(res.headers.get("x-poster-bg-removed"), "false");

  const buffer = Buffer.from(await res.arrayBuffer());
  assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  const meta = await sharp(buffer).metadata();
  assert.equal(meta.width, 1080);
  assert.equal(meta.height, 1350);
});

test("semua preset bisa dirender", async () => {
  const stylesRes = await fetch(`${baseUrl}/api/umkm/poster/styles`);
  const { data: styles } = await stylesRes.json();

  for (const style of styles) {
    const form = buildPosterForm();
    form.set("gaya", style.id);
    const res = await fetch(`${baseUrl}/api/umkm/poster`, {
      method: "POST",
      body: form,
    });
    assert.equal(res.status, 200, `gaya ${style.id} harus 200`);
    assert.equal(res.headers.get("x-poster-gaya"), style.id);
    const buffer = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buffer).metadata();
    assert.equal(meta.width, 1080, `lebar ${style.id}`);
    assert.equal(meta.height, 1350, `tinggi ${style.id}`);
  }
});
