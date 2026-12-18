// Kiểm tra trang sau khi tối ưu bản đồ (GĐ1): HTML nhẹ, ảnh là file riêng, một bản đồ, ranh giới rút gọn.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, readIndexHtml, extractMonuments, isMainModule } from "../server/site.js";
import { createApp } from "../server/index.js";
import { pool } from "../server/db.js";

const html = readIndexHtml();
const mapJs = fs.readFileSync(path.join(ROOT, "map.js"), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test("index.html nhẹ, không còn ảnh base64 hay mã bản đồ nội tuyến", () => {
  assert.ok(Buffer.byteLength(html) < 150_000, `index.html nặng ${Buffer.byteLength(html)} byte`);
  assert.ok(!html.includes("base64,"));
  assert.ok(!html.includes("QUANG_TRI_BOUNDARY"));
  assert.ok(!html.includes('type="text/plain"'), "mã trang không còn phải chờ Leaflet");
  assert.ok(!/unpkg\.com|jsdelivr\.net/.test(html), "Leaflet tự lưu trong repo, không gọi CDN");
});

test("mọi ảnh trỏ tới file có thật, có kích thước, chỉ ảnh đầu tải ngay", () => {
  const imgs = [...html.matchAll(/<img\s[^>]*src="(assets\/[^"]+)"[^>]*>/g)];
  assert.equal(imgs.length, 12);
  for (const [tag, src] of imgs) {
    assert.ok(exists(src), `thiếu ${src}`);
    assert.match(tag, /\swidth="\d+" height="\d+"/, `ảnh ${src} thiếu width/height`);
  }
  assert.match(imgs[0][0], /fetchpriority="high"/);
  assert.ok(imgs.slice(1).every(([tag]) => tag.includes('loading="lazy"')));
});

test("chỉ còn một bản đồ; mỗi di tích có nút Xem trên bản đồ với tọa độ trong map.js", () => {
  assert.equal((html.match(/data-map="/g) || []).length, 1);
  const ids = extractMonuments(html).map((m) => m.id);
  const jumps = [...html.matchAll(/class="map-jump" data-place="([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...jumps].sort(), [...ids].sort());
  for (const id of ids) {
    assert.match(mapJs, new RegExp(`"${id}": \\{\\s*name: "[^"]+"`), `map.js thiếu ghim ${id}`);
  }
});

test("file mà trang và map.js cần đều có trong repo", () => {
  for (const [, src] of html.matchAll(/<(?:script|link)\s[^>]*(?:src|href)="((?!https?:|data:)[^"]+)"/g)) {
    assert.ok(exists(src), `thiếu ${src}`);
  }
  // Thư viện bản đồ map.js tải khi cần: đường dẫn ghi trong <template id="thu-vien-ban-do"> của index.html (để có ?v=).
  const vendor = html.match(/<template id="thu-vien-ban-do">([\s\S]*?)<\/template>/)?.[1] ?? "";
  assert.ok(mapJs.includes('getElementById("thu-vien-ban-do")'), "map.js đọc thư viện từ template");
  for (const f of ["leaflet/leaflet.js", "leaflet/leaflet.css", "leaflet.markercluster/leaflet.markercluster.js",
    "leaflet.markercluster/MarkerCluster.css", "leaflet.markercluster/MarkerCluster.Default.css"]) {
    assert.ok(vendor.includes(`"assets/vendor/${f}"`) && exists(`assets/vendor/${f}`), `thiếu assets/vendor/${f}`);
  }
  assert.ok(vendor.indexOf("leaflet/leaflet.js") < vendor.indexOf("leaflet.markercluster.js"), "leaflet.js nạp trước markercluster");
});

test("ranh giới tỉnh đã rút gọn, hợp lệ và bao trọn các ghim", () => {
  const file = path.join(ROOT, "assets/data/quang-tri.geojson");
  assert.ok(fs.statSync(file).size < 40_000);
  const geo = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(geo.type, "FeatureCollection");
  const coords = geo.features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates)).flat(2);
  assert.ok(coords.length > 300 && coords.length < 1500, `${coords.length} điểm`);
  const lons = coords.map((c) => c[0]), lats = coords.map((c) => c[1]);
  for (const [, lat, lon] of mapJs.matchAll(/lat: ([\d.]+), lon: ([\d.]+)/g)) {
    assert.ok(+lat > Math.min(...lats) && +lat < Math.max(...lats) && +lon > Math.min(...lons) && +lon < Math.max(...lons));
  }
});

test("nhận ra file được chạy trực tiếp kể cả trên Windows và thư mục có dấu cách", () => {
  assert.equal(isMainModule(pathToFileURL(process.argv[1]).href), true);
  assert.equal(isMainModule(pathToFileURL(path.join(ROOT, "server", "index.js")).href), false);
});

test("máy chủ phục vụ trang và tài nguyên, không lộ mã nguồn hay .env", async () => {
  const server = createApp().listen(0);
  after(() => { server.close(); pool.end(); });
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p, headers = {}) => fetch(base + p, { headers });

  for (const p of ["/", "/style.css", "/main.js", "/map.js", "/assets/data/quang-tri.geojson",
    "/assets/vendor/leaflet/leaflet.js", "/assets/images/thanh-co.webp", "/kiem-tra.html", "/giao-vien.html"]) {
    assert.equal((await get(p)).status, 200, p);
  }
  const page = await get("/", { "Accept-Encoding": "gzip" });
  assert.equal(page.headers.get("content-encoding"), "gzip");
  for (const p of ["/.env", "/.env.example", "/server/config.js", "/db/schema.sql", "/package.json", "/.ban-goc/index.html",
    "/models/README.md", "/models/gemma-4-E4B-it-Q4_0.gguf", "/node_modules/node-llama-cpp/package.json"]) {
    assert.equal((await get(p)).status, 404, p);
  }
});
