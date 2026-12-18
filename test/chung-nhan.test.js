// Chứng nhận Nhà sử học trẻ chia sẻ lên Facebook: câu chữ, ảnh vẽ trên máy chủ, trang có thẻ Open Graph, thầy cô gỡ.
// Phần gọi API chạy trên một cơ sở dữ liệu tạm (tạo rồi xóa ngay) ở PostgreSQL trên máy; không có PostgreSQL thì bỏ qua.
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import pg from "pg";
import { ROOT } from "../server/site.js";
import { certContent, footerFor, isLocalUrl, readJourneyIndex, renderCertPng } from "../server/cert-image.js";

const idx = readJourneyIndex();
const pngSize = (buf) => ({ png: buf.subarray(1, 4).toString() === "PNG", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });
const student = { name: "Nguyễn Thị Thu Hà", className: "10A1", school: "THPT Đông Hà", badge: "Người am hiểu", date: "2026-12-17" };

test("câu chữ chứng nhận: họ tên, lớp, trường, đã đạt danh hiệu hoàn thành tương ứng; chỉ ghi ngày", () => {
  const s = certContent({ ...student, kind: "site", id: "thanh-co" });
  assert.equal(s.label, "Đã đạt danh hiệu");
  assert.equal(s.title, "Hoàn thành hành trình khám phá Thành cổ Quảng Trị");
  assert.equal(s.sentence, "đã đạt danh hiệu hoàn thành hành trình khám phá Thành cổ Quảng Trị.");
  assert.equal(s.who, "Lớp 10A1 · Trường THPT Đông Hà");
  assert.equal(s.meta, "Ngày 17/12/2026", "không ghi điểm số, huy hiệu");
  const r = certContent({ ...student, kind: "route", id: "chi-vien", className: "Lớp 11B", school: "Trường THCS Gio Linh" });
  assert.equal(r.title, "Hoàn thành tuyến “Mạch máu chi viện”");
  assert.equal(r.sentence, "đã đạt danh hiệu hoàn thành tuyến “Mạch máu chi viện”.");
  assert.equal(r.who, "Lớp 11B · Trường THCS Gio Linh", "đã ghi sẵn Lớp, Trường thì không lặp lại");
  assert.equal(r.sites.length, 3);
  const all = certContent({ ...student, kind: "route", id: "dat-lua" });
  assert.equal(all.title, "Hoàn thành Hành trình khám phá lịch sử");
  assert.equal(all.sites.length, idx.sites.length);
  // Trang web soạn cùng câu chữ (web/nha-su-hoc-tre.js), để ảnh tải về và ảnh trên Facebook giống nhau
  const web = fs.readFileSync(path.join(ROOT, "web", "nha-su-hoc-tre.js"), "utf8");
  for (const piece of ["Hoàn thành hành trình khám phá ${s.name}", "Hoàn thành Hành trình khám phá lịch sử", "Hoàn thành tuyến “${route.name}”",
    'label = "Đã đạt danh hiệu"',
    "Hoàn thành hành trình khám phá ${all ? `cả ${n}` : n} di tích", "Hoàn thành hành trình khám phá ${sites[0].name}",
    "” trong Hành trình khám phá lịch sử"]) {
    assert.ok(web.includes(piece), piece);
  }
  assert.doesNotMatch(web, /triển lãm số/i, "chứng nhận không ghi chữ Triển lãm số Đất lửa Quảng Trị");
  assert.doesNotMatch(web, /Được ghi tên trên|Xếp hạng \$\{/, "chứng nhận Bảng vàng không ghi hạng");
  // Dấu ấn lịch sử, Huy hiệu, Bảng vàng
  const st = certContent({ ...student, kind: "stamps", id: "dau-an", sites: ["thanh-co", "vinh-moc"] });
  assert.equal(st.title, "Hoàn thành hành trình khám phá 2 di tích");
  assert.equal(st.sentence, "đã đạt danh hiệu hoàn thành hành trình khám phá 2 di tích: Thành cổ Quảng Trị, Địa đạo Vịnh Mốc.");
  assert.equal(st.doing, "ghi Dấu ấn lịch sử tại 2 di tích");
  const bd = certContent({ ...student, kind: "badge", id: "2", sites: idx.sites.map((s) => s.id) });
  assert.equal(bd.title, "Người am hiểu");
  assert.equal(bd.sentence, "đã đạt danh hiệu “Người am hiểu” trong Hành trình khám phá lịch sử.");
  assert.equal(bd.meta, "Ngày 17/12/2026");
  // Bảng vàng: ghi hành trình khám phá đã hoàn thành (khớp các Dấu ấn), không ghi "Được ghi tên trên Bảng vàng", không ghi hạng
  const bv = certContent({ ...student, kind: "board", id: "bang-vang", sites: ["thanh-co"], rank: 3, total: 1250 });
  assert.equal(bv.label, "Đã đạt danh hiệu");
  assert.equal(bv.title, "Hoàn thành hành trình khám phá Thành cổ Quảng Trị", "mới có một di tích thì ghi tên di tích");
  assert.equal(bv.sentence, "đã đạt danh hiệu hoàn thành hành trình khám phá Thành cổ Quảng Trị.");
  assert.equal(bv.meta, "Ngày 17/12/2026");
  assert.equal(bv.doing, "hoàn thành hành trình khám phá Thành cổ Quảng Trị");
  const st1 = certContent({ ...student, kind: "stamps", id: "dau-an", sites: ["vinh-moc"] });
  assert.equal(st1.title, "Hoàn thành hành trình khám phá Địa đạo Vịnh Mốc");
  assert.equal(st1.sentence, "đã đạt danh hiệu hoàn thành hành trình khám phá Địa đạo Vịnh Mốc.");
  assert.equal(st1.doing, "ghi Dấu ấn lịch sử tại Địa đạo Vịnh Mốc");
  const bvAll = certContent({ ...student, kind: "board", id: "bang-vang", sites: idx.sites.map((s) => s.id) });
  assert.equal(bvAll.title, `Hoàn thành hành trình khám phá cả ${idx.sites.length} di tích`);
  assert.equal(bvAll.doing, `hoàn thành hành trình khám phá cả ${idx.sites.length} di tích của Đất lửa Quảng Trị`);
  assert.doesNotMatch(JSON.stringify([bv, bvAll]), /hạng|Bảng vàng/);
  for (const x of [s, r, all, st, bd, bv]) assert.doesNotMatch(JSON.stringify(x), /triển lãm số/i);
  // Dòng nhỏ cuối ảnh: chỉ địa chỉ trang khi chạy trên mạng thật
  assert.equal(footerFor("http://localhost:8080"), "");
  assert.equal(footerFor("https://vidu.edu.vn"), "vidu.edu.vn");
  // Địa chỉ Facebook không vào được: chỉ máy này hoặc mạng nội bộ
  for (const u of ["http://localhost:8080", "http://127.0.0.1:8080", "http://192.168.1.20:8080", "http://10.0.0.5", "http://172.20.1.1", "http://may-chu:8080", "http://datlua.local", ""]) {
    assert.equal(isLocalUrl(u), true, u);
  }
  for (const u of ["https://vidu.edu.vn", "http://datluaquangtri.vn:8080", "https://abc.trycloudflare.com", "http://172.32.0.1"]) assert.equal(isLocalUrl(u), false, u);
});

test("danh hiệu dài: ngắt dòng trước tên di tích, tên tuyến, không cắt đôi tên", () => {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web", "anh-chung-nhan.js"), "utf8"), box);
  const split = (t) => Array.from(box.window.DLQT_CERT_IMAGE.splitTitle(t)); // mảng tạo trong vùng vm
  assert.deepEqual(split("Hoàn thành hành trình khám phá Thành cổ Quảng Trị"), ["Hoàn thành hành trình khám phá", "Thành cổ Quảng Trị"]);
  for (const s of idx.sites) assert.equal(split(`Hoàn thành hành trình khám phá ${s.name}`)[1], s.name);
  for (const r of idx.routes) assert.equal(split(`Hoàn thành tuyến “${r.name}”`)[1], `“${r.name}”`);
  for (const t of ["Hoàn thành hành trình khám phá 2 di tích", "Hoàn thành hành trình khám phá cả 7 di tích", "Nhà sử học trẻ", "Người am hiểu"]) {
    assert.deepEqual(split(t), [t]);
  }
});

test("máy chủ vẽ ảnh chứng nhận 1600×1000 và ảnh Facebook 1910×1000, nén ảnh không chặn máy chủ", async () => {
  const c = { ...student, kind: "route", id: "dat-lua" };
  assert.deepEqual(pngSize(await renderCertPng(c)), { png: true, width: 1600, height: 1000 });
  // Trong lúc nén ảnh (chừng 0,2 giây), máy chủ vẫn trả lời yêu cầu khác: vòng sự kiện không bị chặn lâu.
  let longest = 0;
  let last = performance.now();
  const beat = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 5);
  const share = await renderCertPng(c, { variant: "share", origin: "https://vidu.edu.vn" });
  clearInterval(beat);
  assert.deepEqual(pngSize(share), { png: true, width: 1910, height: 1000 });
  assert.ok(longest < 150, `vòng sự kiện bị chặn ${Math.round(longest)} ms`);
});

// ---------- API và trang chứng nhận, trên cơ sở dữ liệu tạm ----------
const url = new URL(process.env.DATABASE_URL || "postgres://datlua:datlua@localhost:5432/datlua");
const dbName = `datlua_cn_${process.pid}`;
const admin = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 3000 });
let skip = false;
if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
  skip = "DATABASE_URL không phải máy cục bộ";
} else {
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
  } catch (err) {
    skip = `không dùng được PostgreSQL (${err.code || err.message})`;
  }
}

test("chia sẻ lên Facebook: tạo trang có ảnh, tiêu đề mang họ tên; thầy cô gỡ được", { skip }, async () => {
  url.pathname = `/${dbName}`;
  Object.assign(process.env, {
    DATABASE_URL: url.href, DATABASE_SSL: "false", TEACHER_PASSWORD: "mat-khau-thu", PUBLIC_URL: "https://vidu.edu.vn/",
  });
  const { createApp } = await import("../server/index.js");
  const { pool } = await import("../server/db.js");
  const server = createApp().listen(0);
  after(async () => {
    server.close();
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });
  await new Promise((r) => server.once("listening", r));
  const root = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, token) => {
    const res = await fetch(root + p, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const share = (extra = {}) => call("POST", "/api/chung-nhan", { ...student, kind: "site", id: "thanh-co", ...extra });
  const get = async (p) => {
    const res = await fetch(root + p);
    return { status: res.status, type: res.headers.get("content-type") || "", buf: Buffer.from(await res.arrayBuffer()) };
  };

  const early = await share();
  assert.equal(early.status, 503, "chưa tạo bảng thì báo rõ");
  assert.match(early.body.error, /db:init/);
  await pool.query(fs.readFileSync(path.join(ROOT, "db", "schema.sql"), "utf8"));

  // Kiểm tra dữ liệu
  assert.match((await share({ name: "A" })).body.error, /họ và tên/);
  assert.match((await share({ className: "" })).body.error, /lớp/);
  assert.match((await share({ school: "" })).body.error, /trường/);
  assert.equal((await share({ id: "khong-co" })).status, 400, "di tích không có thật");
  assert.equal((await share({ kind: "route", id: "thanh-co" })).status, 400, "mã di tích không phải mã tuyến");
  assert.equal((await share({ badge: "Siêu nhân" })).status, 400, "chỉ nhận ba huy hiệu có thật");
  assert.equal((await share({ date: "2099-01-01" })).status, 400, "ngày trong tương lai");
  assert.equal((await share({ title: "Chữ tùy ý" })).status, 200, "chữ tùy ý bị bỏ qua, máy chủ tự soạn câu chữ");
  assert.match((await share({ name: "Nguyễn vcl" })).body.error, /chưa phù hợp/);

  const first = await share();
  assert.equal(first.status, 200);
  assert.match(first.body.url, /^https:\/\/vidu\.edu\.vn\/chung-nhan\/[A-Za-z0-9]{10}$/, "địa chỉ theo PUBLIC_URL");
  const again = await share();
  assert.equal(again.body.slug, first.body.slug, "cùng chứng nhận thì dùng lại một trang");
  const other = await share({ kind: "route", id: "dat-lua", name: "<b>Lê \"Văn\" An</b>" });
  assert.notEqual(other.body.slug, first.body.slug);

  // Trang chứng nhận: thẻ Open Graph cho Facebook
  const pg1 = await get(`/chung-nhan/${first.body.slug}`);
  assert.equal(pg1.status, 200);
  const html = pg1.buf.toString();
  const meta = (prop) => html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))?.[1];
  assert.equal(meta("og:title"), "Chứng nhận: Nguyễn Thị Thu Hà hoàn thành hành trình khám phá di tích Thành cổ Quảng Trị");
  assert.equal(meta("og:url"), first.body.url);
  assert.equal(meta("og:image"), `${first.body.url}-facebook.png`);
  assert.equal(meta("og:image:width"), "1910");
  assert.equal(meta("og:image:height"), "1000");
  assert.equal(meta("og:type"), "website");
  assert.equal(meta("og:locale"), "vi_VN");
  assert.equal(meta("og:description"), "Em Nguyễn Thị Thu Hà (Lớp 10A1 · Trường THPT Đông Hà) đã đạt danh hiệu hoàn thành hành trình khám phá Thành cổ Quảng Trị. Nhà sử học trẻ Quảng Trị.");
  assert.doesNotMatch(html, /triển lãm số/i);
  assert.equal(meta("twitter:card"), "summary_large_image");
  assert.equal(meta("robots"), "noindex, follow", "không đưa họ tên học sinh lên máy tìm kiếm");
  assert.match(html, /<title>Chứng nhận: Nguyễn Thị Thu Hà/);
  assert.match(html, /facebook\.com\/sharer\/sharer\.php\?u=https%3A%2F%2Fvidu\.edu\.vn%2Fchung-nhan%2F/);
  assert.ok(!html.includes('class="note warn"'), "địa chỉ trên mạng: không cảnh báo");
  // Trang hỏi trước địa chỉ ghi trong liên kết (PUBLIC_URL), dù đang mở bằng 127.0.0.1
  assert.deepEqual((await call("GET", "/api/chung-nhan/dia-chi")).body, { origin: "https://vidu.edu.vn", local: false });

  // Chưa đặt PUBLIC_URL, trang mở ở 127.0.0.1: Facebook không đọc được nên ẩn nút chia sẻ và báo rõ
  const { config } = await import("../server/config.js");
  const savedUrl = config.publicUrl;
  config.publicUrl = "";
  try {
    const local = (await get(`/chung-nhan/${first.body.slug}`)).buf.toString();
    assert.match(local, /<p class="note warn">Trang đang chạy ở địa chỉ “127\.0\.0\.1:\d+”.*Facebook chưa đọc được liên kết này/s);
    assert.ok(!local.includes("sharer.php"), "không có nút chia sẻ Facebook");
    assert.match(local, /download="[^"]+\.png">Tải ảnh chứng nhận<\/a>/, "vẫn còn nút tải ảnh");
    assert.deepEqual((await call("GET", "/api/chung-nhan/dia-chi")).body, { origin: root, local: true });
    // Sau Cloudflare hay proxy https (đoạn vào máy chủ chỉ là http): liên kết vẫn phải là https,
    // không thì Facebook gặp vòng chuyển hướng http → https và bài chia sẻ không có ảnh.
    const https = root.replace("http:", "https:");
    for (const headers of [{ "CF-Visitor": '{"scheme":"https"}' }, { "X-Forwarded-Proto": "https" }, { "X-Forwarded-Proto": "https, http" }]) {
      const r = await fetch(`${root}/api/chung-nhan/dia-chi`, { headers });
      assert.equal((await r.json()).origin, https, JSON.stringify(headers));
    }
    for (const headers of [{ "CF-Visitor": "{hong" }, { "CF-Visitor": "null" }, { "X-Forwarded-Proto": "ftp" }]) {
      const r = await fetch(`${root}/api/chung-nhan/dia-chi`, { headers: { ...headers } });
      assert.equal((await r.json()).origin, root, JSON.stringify(headers));
    }
  } finally {
    config.publicUrl = savedUrl;
  }

  const xss = (await get(`/chung-nhan/${other.body.slug}`)).buf.toString();
  assert.ok(!xss.includes("<b>Lê"), "họ tên hiện dưới dạng chữ");
  assert.match(xss, /&lt;b&gt;Lê &quot;Văn&quot; An&lt;\/b&gt;/);
  assert.match(xss, /hoàn thành trọn Hành trình khám phá lịch sử 7 di tích/);

  // Ảnh
  const img = await get(`/chung-nhan/${first.body.slug}.png`);
  assert.equal(img.type, "image/png");
  assert.deepEqual(pngSize(img.buf), { png: true, width: 1600, height: 1000 });
  const fb = await get(`/chung-nhan/${first.body.slug}-facebook.png`);
  assert.deepEqual(pngSize(fb.buf), { png: true, width: 1910, height: 1000 });
  assert.equal((await get("/chung-nhan/khongcoday")).status, 404);
  assert.equal((await get("/chung-nhan/khongcoday.png")).status, 404);
  assert.equal((await get("/chung-nhan/../.env")).status, 404);

  // Chứng nhận Dấu ấn lịch sử, Huy hiệu
  const stamps = await share({ kind: "stamps", id: "dau-an", sites: ["vinh-moc", "thanh-co"] });
  assert.equal(stamps.status, 200);
  const stHtml = (await get(`/chung-nhan/${stamps.body.slug}`)).buf.toString();
  assert.match(stHtml, /og:title" content="Chứng nhận: Nguyễn Thị Thu Hà ghi Dấu ấn lịch sử tại 2 di tích"/);
  assert.match(stHtml, /Thành cổ Quảng Trị, Địa đạo Vịnh Mốc/, "di tích xếp theo thứ tự trên trang");
  assert.equal((await share({ kind: "stamps", id: "dau-an", sites: [] })).status, 400, "chưa có dấu ấn");
  assert.equal((await share({ kind: "stamps", id: "dau-an", sites: ["khong-co"] })).status, 400);
  assert.equal((await share({ kind: "badge", id: "2", sites: ["thanh-co"], badge: "Người khám phá" })).status, 400, "bậc huy hiệu phải khớp tên");
  const badge = await share({ kind: "badge", id: "2", sites: ["thanh-co"] });
  assert.equal(badge.status, 200, JSON.stringify(badge.body));
  assert.match((await get(`/chung-nhan/${badge.body.slug}`)).buf.toString(), /og:title" content="Chứng nhận: Nguyễn Thị Thu Hà đạt Huy hiệu nhà sử học trẻ “Người am hiểu”"/);
  assert.equal(pngSize((await get(`/chung-nhan/${badge.body.slug}-facebook.png`)).buf).width, 1910);

  // Chứng nhận Bảng vàng: họ tên, lớp, trường, số dấu ấn lấy từ Bảng vàng trên máy chủ; không ghi hạng
  const tokA = "a".repeat(64);
  const tokB = "b".repeat(64);
  const join = (token, name, points, stars) => call("POST", "/api/bang-vang", { token, name, className: "11B", school: "THPT Gio Linh", points, stars, stamps: 2 });
  await join(tokA, "Trần Văn Bình", 400, 8);
  await join(tokB, "Lê Thị Cúc", 300, 3);
  assert.equal((await share({ kind: "board", id: "bang-vang", sites: ["thanh-co"] })).status, 400, "chưa ghi tên lên Bảng vàng");
  assert.equal((await share({ kind: "board", id: "bang-vang", sites: ["thanh-co"], token: "c".repeat(64) })).status, 400);
  const board = await share({ kind: "board", id: "bang-vang", sites: ["thanh-co", "vinh-moc", "hien-luong"], token: tokB, name: "Tên giả mạo" });
  assert.equal(board.status, 200);
  const bvHtml = (await get(`/chung-nhan/${board.body.slug}`)).buf.toString();
  assert.match(bvHtml, /og:title" content="Chứng nhận: Lê Thị Cúc hoàn thành hành trình khám phá 2 di tích"/);
  assert.match(bvHtml, /đã đạt danh hiệu hoàn thành hành trình khám phá 2 di tích: Thành cổ Quảng Trị, /);
  assert.doesNotMatch(bvHtml, /hạng|Được ghi tên trên/);
  const bvRow = (await pool.query("SELECT badge, sites FROM shared_certificates WHERE slug = $1", [board.body.slug])).rows[0];
  assert.deepEqual({ ...bvRow }, { badge: "Người khám phá", sites: "thanh-co,hien-luong" }, "huy hiệu, số dấu ấn theo Bảng vàng");
  assert.ok(!bvHtml.includes("Tên giả mạo"));
  // Bảng vàng chưa có dấu ấn nào (mới có điểm): không tạo chứng nhận "0 di tích"
  const tokD = "d".repeat(64);
  await call("POST", "/api/bang-vang", { token: tokD, name: "Phạm Văn Dũng", className: "11B", school: "THPT Gio Linh", points: 100, stars: 0, stamps: 0 });
  const none = await share({ kind: "board", id: "bang-vang", sites: ["thanh-co"], token: tokD });
  assert.equal(none.status, 400);
  assert.match(none.body.error, /Dấu ấn/);

  // Bảng vàng bấm chia sẻ lại: dùng lại trang; máy khác ghi trùng họ tên không thay được chứng nhận của bạn
  const boardAgain = await share({ kind: "board", id: "bang-vang", sites: ["thanh-co", "vinh-moc", "hien-luong"], token: tokB, date: "2026-12-18" });
  assert.equal(boardAgain.body.slug, board.body.slug, "chứng nhận Bảng vàng bấm lại hôm khác: một trang");
  const tokE = "e".repeat(64);
  await call("POST", "/api/bang-vang", { token: tokE, name: "Lê Thị Cúc", className: "11B", school: "THPT Gio Linh", points: 50, stars: 1, stamps: 1 });
  const twin = await share({ kind: "board", id: "bang-vang", sites: ["thanh-co"], token: tokE });
  assert.notEqual(twin.body.slug, board.body.slug);
  assert.equal((await fetch(`${root}/chung-nhan/${board.body.slug}`, { redirect: "manual" })).status, 200, "trang của bạn kia vẫn nguyên");

  // Mỗi học sinh, mỗi chứng nhận một trang: bấm lại (huy hiệu đã lên, hôm khác) thì dùng lại trang cũ, giữ ngày cũ;
  // viết lại họ tên, lớp, trường thì trang mới thay trang cũ, liên kết cũ tự chuyển sang.
  const vo = { name: "Võ Thị Trùng", className: "10A2", school: "THPT Đông Hà" };
  const v1 = await share(vo);
  assert.equal((await share({ ...vo, badge: "Nhà sử học trẻ" })).body.slug, v1.body.slug, "huy hiệu không in trên chứng nhận di tích");
  assert.equal((await share({ ...vo, date: "2026-12-18" })).body.slug, v1.body.slug, "bấm lại hôm khác");
  const v2 = await share({ name: "võ thị  trùng", className: "Lớp 10a2", school: "Trường THPT Đông Hà" });
  assert.notEqual(v2.body.slug, v1.body.slug, "viết lại họ tên, lớp, trường: trang mới");
  assert.equal((await share({ name: "Võ Thị Trùng", className: "10a2", school: "THPT ĐÔNG HÀ" })).status, 200);
  const v3 = await share({ name: "võ thị trùng", className: "Lớp 10a2", school: "Trường THPT Đông Hà" });
  const moved = await fetch(`${root}/chung-nhan/${v1.body.slug}`, { redirect: "manual" });
  assert.equal(moved.status, 302, "liên kết cũ chuyển sang trang mới nhất");
  assert.equal(moved.headers.get("location"), `/chung-nhan/${v3.body.slug}`);
  assert.equal((await get(`/chung-nhan/${v1.body.slug}-facebook.png`)).status, 200, "ảnh cũ vẫn còn cho bài đã đăng");
  const vRows = (await pool.query(
    "SELECT count(*)::int AS n, count(*) FILTER (WHERE replaced_by IS NULL)::int AS live FROM shared_certificates WHERE name ILIKE 'võ thị trùng'")).rows[0];
  assert.deepEqual({ ...vRows }, { n: 4, live: 1 }, "bốn cách viết: bốn bản, một bản đang dùng");
  // Dấu ấn: cùng dấu ấn khác ngày thì dùng lại; thêm dấu ấn thì trang mới (gom cả dấu ấn lần trước);
  // gửi ít dấu ấn hơn không làm chứng nhận ít đi (không ai "hạ" được chứng nhận của bạn khác)
  const st1 = await share({ ...vo, kind: "stamps", id: "dau-an", sites: ["thanh-co"], date: "2026-12-16" });
  const st2 = await share({ ...vo, kind: "stamps", id: "dau-an", sites: ["thanh-co"], date: "2026-12-17" });
  assert.equal(st2.body.slug, st1.body.slug);
  const dayOf = async (slug) => (await pool.query("SELECT to_char(done_on, 'YYYY-MM-DD') AS d, sites FROM shared_certificates WHERE slug = $1", [slug])).rows[0];
  assert.deepEqual({ ...(await dayOf(st1.body.slug)) }, { d: "2026-12-16", sites: "thanh-co" }, "giữ ngày nhận lần đầu");
  const st3 = await share({ ...vo, kind: "stamps", id: "dau-an", sites: ["vinh-moc"] });
  assert.notEqual(st3.body.slug, st1.body.slug);
  assert.equal((await dayOf(st3.body.slug)).sites, "thanh-co,vinh-moc", "gom dấu ấn các lần trước");
  assert.equal((await share({ ...vo, kind: "stamps", id: "dau-an", sites: ["thanh-co"] })).body.slug, st3.body.slug);
  assert.match((await get(`/chung-nhan/${st3.body.slug}`)).buf.toString(), /og:title" content="Chứng nhận: Võ Thị Trùng ghi Dấu ấn lịch sử tại 2 di tích"/);
  // Bấm nhiều lần cùng lúc: vẫn một trang
  const burst = await Promise.all(Array.from({ length: 6 }, () => share({ name: "Đặng Văn Đồng", className: "12C", school: "THPT Đông Hà" })));
  assert.deepEqual(burst.map((r) => r.status), Array(6).fill(200));
  assert.equal(new Set(burst.map((r) => r.body.slug)).size, 1);

  // Thầy cô xem danh sách và gỡ
  const teacher = (method, p) => call(method, `/api/teacher${p}`, undefined, "mat-khau-thu");
  assert.equal((await call("GET", "/api/teacher/chung-nhan")).status, 401);
  const list = (await teacher("GET", "/chung-nhan")).body.certificates;
  assert.equal(list.length, 9, "mỗi học sinh, mỗi chứng nhận một dòng");
  assert.equal(list.filter((c) => /trùng/i.test(c.name)).length, 2);
  assert.ok(list.some((c) => c.kind === "board" && c.title === "Hoàn thành hành trình khám phá 2 di tích"));
  const mine = list.find((c) => c.slug === first.body.slug);
  assert.equal(mine.title, "Hoàn thành hành trình khám phá Thành cổ Quảng Trị");
  assert.equal((await teacher("DELETE", `/chung-nhan/${mine.id}`)).status, 200);
  assert.equal((await teacher("DELETE", `/chung-nhan/${mine.id}`)).status, 404);
  const gone = await get(`/chung-nhan/${first.body.slug}`);
  assert.equal(gone.status, 410);
  assert.ok(!gone.buf.toString().includes("Thu Hà"), "trang đã gỡ không còn họ tên");
  assert.equal((await get(`/chung-nhan/${first.body.slug}-facebook.png`)).status, 410, "ảnh đã vẽ sẵn cũng không còn");
  assert.equal((await share()).status, 410, "đã gỡ thì không tạo lại được");
  const row = (await pool.query("SELECT name, class_name, school FROM shared_certificates WHERE slug = $1", [first.body.slug])).rows[0];
  assert.deepEqual(row, { name: "", class_name: "", school: "" });

  // Gỡ chứng nhận đã có nhiều bản: gỡ hết các bản, kể cả liên kết cũ và ảnh cũ
  const voHead = list.find((c) => c.slug === v3.body.slug);
  assert.equal((await teacher("DELETE", `/chung-nhan/${voHead.id}`)).body.pages, 4);
  assert.equal((await get(`/chung-nhan/${v1.body.slug}`)).status, 410);
  assert.equal((await get(`/chung-nhan/${v1.body.slug}-facebook.png`)).status, 410);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM shared_certificates WHERE name ILIKE 'võ thị trùng' AND kind = 'site'")).rows[0].n, 0);
  assert.equal((await share({ name: "Võ Thị Trùng", className: "10A2", school: "THPT Đông Hà" })).status, 410, "đã gỡ thì không tạo lại được");
  assert.equal((await share({ ...vo, kind: "stamps", id: "dau-an", sites: ["thanh-co"] })).status, 200, "chứng nhận khác của bạn ấy vẫn còn");

  // Dữ liệu từ bản trước (mỗi nội dung một trang): khởi động lại máy chủ hay chạy npm run db:init thì gom theo học sinh
  const legacy = (slug, name, at) => pool.query(
    `INSERT INTO shared_certificates (slug, kind, target, name, class_name, school, badge, done_on, created_at)
     VALUES ($1, 'site', 'vinh-moc', $2, '11A', 'THPT Vĩnh Linh', 'Người khám phá', '2026-12-10', $3)`, [slug, name, at]);
  await legacy("CuCuCuCu01", "Hồ Văn Cũ", "2026-12-10T08:00:00Z");
  await legacy("CuCuCuCu02", "Hồ Văn Cũ", "2026-12-11T08:00:00Z");
  await legacy("CuCuCuCu03", "Hồ Thị Khác", "2026-12-11T09:00:00Z");
  const { migrate } = await import("../server/migrate.js");
  assert.equal((await migrate(pool)).certificates, 3);
  assert.equal((await migrate(pool)).certificates, 0, "chạy lại không gom lại");
  assert.equal((await fetch(`${root}/chung-nhan/CuCuCuCu01`, { redirect: "manual" })).headers.get("location"), "/chung-nhan/CuCuCuCu02");
  assert.equal((await fetch(`${root}/chung-nhan/CuCuCuCu03`, { redirect: "manual" })).status, 200);
  const reuse = await share({ kind: "site", id: "vinh-moc", name: "Hồ Văn Cũ", className: "11A", school: "THPT Vĩnh Linh" });
  assert.equal(reuse.body.slug, "CuCuCuCu02", "bấm chia sẻ lại thì dùng trang đã có từ bản trước");
});
