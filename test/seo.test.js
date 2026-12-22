// Thẻ cho Google và mạng xã hội, robots.txt, sitemap.xml, biểu tượng trang, tìm trên thanh địa chỉ (README mục Tìm trên Google).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadImage } from "@napi-rs/canvas";
import { ROOT, readJourneySites } from "../server/site.js";
import { SITE_URL, SITE_NAME, applyMeta } from "../server/seo.js";
import { createApp } from "../server/index.js";
import { pool } from "../server/db.js";

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const sites = readJourneySites();
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const localFile = (url) => path.join(ROOT, decodeURIComponent(new URL(url).pathname));
const CHOOSER = "Hành trình khám phá lịch sử — Đất lửa Quảng Trị";

function head(html) {
  const one = (re) => html.match(re)?.[1] ?? null;
  return {
    titles: (html.match(/<title>/g) || []).length,
    title: one(/<title>([^<]*)<\/title>/),
    description: one(/<meta name="description" content="([^"]*)">/),
    robots: one(/<meta name="robots" content="([^"]*)">/) || "",
    canonical: one(/<link rel="canonical" href="([^"]*)">/),
    og: Object.fromEntries([...html.matchAll(/<meta property="og:([a-z_:]+)" content="([^"]*)">/g)].map((m) => [m[1], m[2]])),
    twitter: one(/<meta name="twitter:card" content="([^"]*)">/),
    ld: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])),
  };
}

let server = null;
after(() => {
  server?.close();
  return pool.end();
});
async function base() {
  if (!server) {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
  }
  return `http://127.0.0.1:${server.address().port}`;
}

const PUBLIC = [
  ["index.html", `${SITE_URL}/`],
  ["di-tich.html", `${SITE_URL}/di-tich.html`],
  ["nha-su-hoc-tre.html", `${SITE_URL}/nha-su-hoc-tre.html`],
  ["web/kiem-tra.html", `${SITE_URL}/kiem-tra.html`],
  ["khong-gian-3d.html", `${SITE_URL}/khong-gian-3d.html?id=thanh-co`],
];

test("trang công khai có tiêu đề, mô tả, địa chỉ chuẩn, thẻ chia sẻ có ảnh 1200×630 và biểu tượng trang", async () => {
  const titles = new Set();
  for (const [file, url] of PUBLIC) {
    const html = read(file);
    const h = head(html);
    assert.match(html, /<html lang="vi">/, file);
    assert.equal(h.titles, 1, file);
    assert.ok(h.title.length >= 20 && h.title.length <= 65, `${file}: tiêu đề dài ${h.title.length} ký tự`);
    assert.ok(!titles.has(h.title), `${file}: tiêu đề trùng trang khác`);
    titles.add(h.title);
    assert.ok(h.description.length >= 80 && h.description.length <= 170, `${file}: mô tả dài ${h.description.length} ký tự`);
    assert.doesNotMatch(h.robots, /noindex/, file);
    assert.equal(h.canonical, url, file);
    assert.equal(h.og.url, url, file);
    assert.equal(decode(h.og.title), h.title, file);
    assert.equal(h.og.description, h.description, file);
    assert.deepEqual([h.og.type, h.og.site_name, h.og.locale, h.twitter], ["website", SITE_NAME, "vi_VN", "summary_large_image"], file);
    assert.ok(h.og.image.startsWith(`${SITE_URL}/assets/images/chia-se/`), file);
    const img = await loadImage(fs.readFileSync(localFile(h.og.image)));
    assert.deepEqual([img.width, img.height, h.og["image:width"], h.og["image:height"]], [1200, 630, "1200", "630"], file);
    for (const href of ["favicon.ico", "favicon.svg", "apple-touch-icon.png", "opensearch.xml"]) {
      assert.ok(html.includes(`href="${href}"`), `${file}: thiếu ${href}`);
    }
  }
  for (const file of ["index.html", "di-tich.html", "nha-su-hoc-tre.html", "ma-qr.html", "web/kiem-tra.html", "web/giao-vien.html", "khong-gian-3d.html"]) {
    assert.ok(!read(file).includes('rel="icon" href="data:'), `${file}: biểu tượng trang phải là tệp riêng thì Google mới hiện`);
  }
  // Tiêu đề trình duyệt đặt sau khi chạy JavaScript (Google đọc tiêu đề này) giống tiêu đề máy chủ gửi
  const journeyJs = read("web/journey.js");
  assert.ok(journeyJs.includes(`document.title = "${CHOOSER}"`));
  assert.ok(journeyJs.includes("document.title = `${data.name} — Hành trình khám phá lịch sử`"));
  assert.equal(head(read("di-tich.html")).title, CHOOSER);
});

test("trang giáo viên, in mã QR không lên Google; robots.txt chỉ chặn /api/ và chỉ tới sitemap", () => {
  for (const file of ["ma-qr.html", "web/giao-vien.html"]) assert.match(head(read(file)).robots, /noindex/, file);
  const robots = read("robots.txt");
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Disallow: \/api\/$/m, "Bảng vàng (họ tên học sinh) tải qua /api/, không để Google đọc");
  assert.doesNotMatch(robots, /^Disallow: \/\s*$/m, "không được chặn cả trang");
  assert.match(robots, new RegExp(`^Sitemap: ${SITE_URL}/sitemap\\.xml$`, "m"));
});

test("sitemap.xml có mọi trang công khai và từng di tích; mỗi địa chỉ đúng là địa chỉ chuẩn của trang đó", async () => {
  const locs = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const want = [...PUBLIC.map(([, url]) => url), ...sites.map((s) => `${SITE_URL}/di-tich.html?id=${s.id}`)];
  assert.deepEqual([...locs].sort(), [...want].sort());
  const b = await base();
  for (const loc of locs) {
    const u = new URL(loc);
    const res = await fetch(b + u.pathname + u.search);
    assert.equal(res.status, 200, loc);
    const h = head(await res.text());
    assert.equal(h.canonical, loc, `${loc}: địa chỉ chuẩn`);
    assert.doesNotMatch(h.robots, /noindex/, loc);
  }
});

test("trang từng di tích: máy chủ ghi tiêu đề, mô tả, ảnh chia sẻ, JSON-LD của di tích; mã lạ thì giữ thẻ chung", async () => {
  const b = await base();
  for (const s of sites) {
    const html = await (await fetch(`${b}/di-tich.html?id=${s.id}&qr=1`)).text();
    const h = head(html);
    const url = `${SITE_URL}/di-tich.html?id=${s.id}`;
    assert.equal(h.titles, 1, s.id);
    assert.equal(h.title, `${s.name} — Hành trình khám phá lịch sử`);
    assert.equal(h.canonical, url, "bỏ ?qr= và các tham số khác");
    assert.equal(h.og.url, url);
    assert.equal(decode(h.og.title), h.title);
    assert.ok(decode(h.description).startsWith(`${s.name}: ${s.tagline}.`), h.description);
    assert.equal(h.og.description, h.description);
    assert.equal(h.og.image, `${SITE_URL}/assets/images/chia-se/${s.id}.jpg`);
    assert.ok(fs.existsSync(localFile(h.og.image)), `chưa có ảnh chia sẻ ${s.id}: chạy npm run anh-chia-se`);
    assert.deepEqual(h.ld.map((x) => [].concat(x["@type"])[0]), ["TouristAttraction", "BreadcrumbList"]);
    assert.equal(h.ld[0].name, s.name);
    assert.equal(h.ld[1].itemListElement.at(-1).item, url);
  }
  assert.equal(head(await (await fetch(`${b}/di-tich?id=thanh-co`)).text()).canonical, `${SITE_URL}/di-tich.html?id=thanh-co`);
  for (const q of ["", "?id=khong-co", "?id=thanh-co&id=hang-tam", "?id=%3Cscript%3E"]) {
    const h = head(await (await fetch(`${b}/di-tich.html${q}`)).text());
    assert.deepEqual([h.title, h.canonical, h.ld.length], [CHOOSER, `${SITE_URL}/di-tich.html`, 0], q);
  }
});

test("thẻ riêng thoát ký tự đặc biệt, JSON-LD không đóng được thẻ <script>", () => {
  const out = applyMeta(read("di-tich.html"), {
    title: 'A "B" <C>', description: 'x"y', url: `${SITE_URL}/di-tich.html?id=a&b`, image: `${SITE_URL}/i.jpg`,
    imageAlt: "<a>", jsonLd: [{ name: "</script><b>x</b>" }],
  });
  assert.ok(out.includes('<title>A "B" &lt;C&gt;</title>'));
  assert.ok(out.includes('<meta name="description" content="x&quot;y">'));
  assert.ok(out.includes(`<link rel="canonical" href="${SITE_URL}/di-tich.html?id=a&amp;b">`));
  assert.ok(out.includes('<meta property="og:image:alt" content="&lt;a&gt;">'));
  assert.ok(!out.includes("</script><b>"));
  assert.equal(head(out).ld[0].name, "</script><b>x</b>");
});

test("máy chủ phục vụ robots.txt, sitemap.xml, tệp tìm kiếm và biểu tượng trang đúng kiểu", async () => {
  const b = await base();
  const types = {
    "/robots.txt": /^text\/plain/,
    "/sitemap.xml": /xml/,
    "/opensearch.xml": /^application\/opensearchdescription\+xml/,
    "/favicon.ico": /^image\/(x-icon|vnd\.microsoft\.icon)/,
    "/favicon.svg": /^image\/svg\+xml/,
    "/apple-touch-icon.png": /^image\/png/,
  };
  for (const [p, type] of Object.entries(types)) {
    const res = await fetch(b + p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get("content-type"), type, p);
  }
  const ico = Buffer.from(await (await fetch(`${b}/favicon.ico`)).arrayBuffer());
  assert.deepEqual([...ico.subarray(0, 4)], [0, 0, 1, 0]);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i]);
  assert.ok(sizes.includes(48), "Google cần biểu tượng vuông, bội số của 48 px");
  const touch = await loadImage(Buffer.from(await (await fetch(`${b}/apple-touch-icon.png`)).arrayBuffer()));
  assert.deepEqual([touch.width, touch.height], [180, 180]);
});

test("tìm trên thanh địa chỉ: opensearch.xml và JSON-LD trỏ tới ?q= mà trang chủ đọc", () => {
  assert.match(read("opensearch.xml"), new RegExp(`template="${SITE_URL}/\\?q=\\{searchTerms\\}"`));
  const site = head(read("index.html")).ld.find((x) => x["@type"] === "WebSite");
  assert.equal(site.name, SITE_NAME);
  assert.equal(site.url, `${SITE_URL}/`);
  assert.equal(site.potentialAction.target.urlTemplate, `${SITE_URL}/?q={search_term_string}`);
  assert.match(read("main.js"), /URLSearchParams\(location\.search\)\.get\("q"\)/);
  assert.match(read("index.html"), /<input class="search" id="q" type="search"/);
});
