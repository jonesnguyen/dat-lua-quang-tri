// Máy chủ gắn mã phiên bản (?v=) vào CSS/JS của mọi trang, để sau mỗi lần cập nhật trình duyệt tải ngay bản mới.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { ROOT } from "../server/site.js";
import { ROOT_FILES, addVersions, assetFile, withVersion } from "../server/pages.js";
import { createApp } from "../server/index.js";
import { pool } from "../server/db.js";

const sha = (file) => createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 10);

test("chỉ gắn phiên bản cho file .js/.css của trang, giữ nguyên liên kết ngoài và tham số khác", () => {
  for (const url of ["https://fonts.googleapis.com/css2?family=x", "data:text/css,x", "//cdn.example.com/x.js",
    "web/../server/config.js", "../x.js", "di-tich.html", "assets/images/thanh-co.webp", "server/config.js"]) {
    assert.equal(assetFile(url), null, url);
  }
  assert.equal(assetFile("./web/journey.js?v=1"), path.join(ROOT, "web", "journey.js"));
  assert.equal(assetFile("style.css"), path.join(ROOT, "style.css"));
  assert.equal(withVersion("web/a.js", "abc"), "web/a.js?v=abc");
  assert.equal(withVersion("web/a.css?v=20261218d", "abc"), "web/a.css?v=abc");
  assert.equal(withVersion("web/a.css?x=1&v=old#top", "abc"), "web/a.css?x=1&v=abc#top");
});

test("sửa file thì mã phiên bản trong trang đổi theo, không cần khởi động lại máy chủ", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phien-ban-"));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "web"));
  const js = path.join(dir, "web", "a.js");
  const html = '<link rel="stylesheet" href="https://x.test/y.css"><link rel="canonical" href="trang.html">'
    + '<script src="web/a.js" defer></script><script src="web/khong-co.js"></script>';
  const version = (out) => out.match(/src="web\/a\.js\?v=([0-9a-f]{10})"/)?.[1];

  fs.writeFileSync(js, "console.log(1);");
  const v1 = version(await addVersions(html, dir));
  assert.equal(v1, sha(js));
  fs.writeFileSync(js, "console.log(22);"); // khác kích thước nên chắc chắn được đọc lại dù cùng thời điểm sửa
  const out = await addVersions(html, dir);
  assert.equal(version(out), sha(js));
  assert.notEqual(version(out), v1);
  for (const keep of ['href="https://x.test/y.css"', 'href="trang.html"', 'src="web/khong-co.js"']) assert.ok(out.includes(keep), keep);
});

test("CSS/JS nạp lúc chạy (thư viện bản đồ) cũng có mã phiên bản", async () => {
  // Chỉ map.js tự tạo thẻ <script>/<link>, và đường dẫn lấy từ <template id="thu-vien-ban-do"> trong index.html, nơi máy chủ
  // đã gắn ?v=. File JS nào khác tự nạp CSS/JS thì phải làm như vậy (bài này báo để khỏi sót).
  const scripts = [...ROOT_FILES.filter((f) => f.endsWith(".js")),
    ...fs.readdirSync(path.join(ROOT, "web")).filter((f) => f.endsWith(".js")).map((f) => `web/${f}`)];
  const loaders = scripts.filter((f) => /createElement\(\s*["'](?:script|link)["']\s*\)/.test(fs.readFileSync(path.join(ROOT, f), "utf8")));
  assert.deepEqual(loaders, ["map.js"]);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "map.js"), "utf8"), /(?:loadCss|loadScript)\(\s*["'`]/, "map.js không ghi cứng đường dẫn thư viện");
  const html = await addVersions(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"));
  const box = html.match(/<template id="thu-vien-ban-do">([\s\S]*?)<\/template>/)?.[1] ?? "";
  const refs = [...box.matchAll(/\s(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(refs.length, 5, "3 file CSS và 2 file JS của Leaflet");
  for (const ref of refs) {
    const [file, v] = ref.split("?v=");
    assert.equal(v, sha(path.join(ROOT, file)), ref);
  }
});

test("mọi trang gắn đúng mã phiên bản cho CSS/JS, trang HTML luôn hỏi lại máy chủ", async () => {
  const server = createApp().listen(0);
  after(() => { server.close(); pool.end(); });
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const page of ["/", "/di-tich.html", "/nha-su-hoc-tre", "/ma-qr.html", "/kiem-tra", "/giao-vien", "/khong-gian-3d"]) {
    const res = await fetch(base + page);
    assert.equal(res.status, 200, page);
    assert.match(res.headers.get("content-type"), /^text\/html/, page);
    assert.equal(res.headers.get("cache-control"), "no-cache", page);
    const html = await res.text();
    const refs = [...html.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)="((?!https?:|data:)[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 3, `${page}: chỉ có ${refs.length} file CSS/JS`);
    for (const ref of refs) {
      const [file, v] = ref.split("?v=");
      assert.equal(v, sha(path.join(ROOT, file)), `${page}: ${ref}`);
      assert.equal((await fetch(new URL(ref, `${base}/`))).status, 200, `${page}: ${ref}`);
    }
    // Lần sau trình duyệt hỏi lại kèm ETag: trang không đổi thì chỉ nhận 304, không tải lại cả trang.
    // Dùng http.get vì fetch tự thêm "Cache-Control: no-cache" khi có If-None-Match, máy chủ sẽ gửi lại cả trang.
    const status = await new Promise((resolve, reject) => {
      http.get(base + page, { headers: { "If-None-Match": res.headers.get("etag") } }, (r) => { r.resume(); resolve(r.statusCode); })
        .on("error", reject);
    });
    assert.equal(status, 304, page);
  }
});
