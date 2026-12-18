// Tự động chạy thử và chụp ảnh Hành trình khám phá lịch sử: npm run chup-anh
// - Dựng máy chủ tạm với cơ sở dữ liệu tạm (tạo rồi xóa ngay), không đụng dữ liệu thật.
// - Mở Chrome (hoặc Edge) không hiện cửa sổ, chơi thử 3 di tích, ghi tên Bảng vàng lúc mất mạng rồi có mạng lại,
//   xem và chia sẻ chứng nhận (cả khi chưa có Dấu ấn), vào trang giáo viên; chụp ảnh từng bước trên máy tính và điện thoại.
// - Trên điện thoại: nút nổi (lên đầu trang, xuống cuối trang, hướng dẫn viên AI) đang cuộn thì hiện, dừng cuộn thì không che trang.
// - Trang chủ: cuộn tới bản đồ thì thư viện bản đồ (Leaflet) tải về kèm ?v= đúng nội dung file, bản đồ hiện ghim.
// - Ảnh lưu ở thư mục anh-kiem-thu/ (không đưa lên GitHub), kèm ket-qua.txt ghi các bước kiểm tra và lỗi JavaScript nếu có.
// Cần Node 22 trở lên, PostgreSQL chạy trên máy này (DATABASE_URL trong .env) và Chrome hoặc Edge. Đường dẫn trình duyệt khác:
// đặt biến CHROME_PATH.
import "dotenv/config";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { ROOT } from "../server/site.js";

const OUT = path.join(ROOT, "anh-kiem-thu");
const SITES = ["thanh-co", "vinh-moc", "hien-luong"];
const STUDENT = { name: "Nguyễn Thị Minh Anh", className: "10A1", school: "THPT Minh Hóa" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const check = (ok, text) => { checks.push({ ok: Boolean(ok), text }); console.log(`${ok ? "  ĐẠT" : "  LỖI"}  ${text}`); };

if (typeof WebSocket !== "function") throw new Error("Cần Node 22 trở lên (có sẵn WebSocket).");

// Chạy trong trang: các nút nổi đang hiện (lên đầu trang, xuống cuối trang, hướng dẫn viên AI)
const FLOATING_VISIBLE = `[...document.querySelectorAll(".dl-scroll button, .dl-chat-fab")].filter((el) => {
  const cs = getComputedStyle(el), r = el.getBoundingClientRect();
  return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.05 && r.width > 0;
})`;
const FLOATING_SHOWN = `${FLOATING_VISIBLE}.map((el) => el.getAttribute("aria-label") || el.textContent.trim())`;
// Chạy trong trang: nút nổi đang hiện nằm đè lên nút bấm, liên kết, ô nhập hay chữ nào (xem 6×6 điểm trên mỗi nút)
const FLOATING_COVERS = `(() => {
  const ours = (el) => el.closest(".dl-scroll, .dl-chat-fab, .dl-chat");
  const INTERACTIVE = 'a[href], button, input, select, textarea, summary, label, [role="button"], [tabindex]:not([tabindex="-1"])';
  const range = document.createRange();
  const name = (el) => el.tagName.toLowerCase() + ' "' + (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " ").slice(0, 40) + '"';
  const found = new Set();
  for (const f of ${FLOATING_VISIBLE}) {
    const r = f.getBoundingClientRect(), round = Math.abs(r.width - r.height) < 2;
    const who = f.getAttribute("aria-label") || "Hướng dẫn viên AI";
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      const x = r.left + (r.width * (i + 0.5)) / 6, y = r.top + (r.height * (j + 0.5)) / 6;
      if (round && (x - r.left - r.width / 2) ** 2 + (y - r.top - r.height / 2) ** 2 > (r.width / 2) ** 2) continue;
      const under = document.elementsFromPoint(x, y).find((el) => !ours(el));
      if (!under || under === document.body || under === document.documentElement) continue;
      const hit = under.closest(INTERACTIVE);
      if (hit) { found.add(who + " che " + name(hit)); continue; }
      for (const n of under.childNodes) if (n.nodeType === 3 && n.data.trim()) {
        range.selectNodeContents(n);
        for (const q of range.getClientRects()) if (x >= q.left && x <= q.right && y >= q.top && y <= q.bottom) found.add(who + " che chữ " + name(under));
      }
    }
  }
  return [...found];
})()`;

function findBrowser() {
  const list = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    path.join(os.homedir(), "AppData/Local/Google/Chrome/Application/chrome.exe"),
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge",
  ];
  const found = list.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error("Không tìm thấy Chrome hay Edge. Đặt biến CHROME_PATH tới tệp chạy trình duyệt.");
  return found;
}

/** Nói chuyện với trình duyệt qua Chrome DevTools Protocol. */
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("Không kết nối được trình duyệt.")); });
  let seq = 0;
  const pending = new Map();
  const handlers = {};
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) reject(new Error(`${m.error.message} ${m.error.data || ""}`.trim()));
      else resolve(m.result);
    } else if (m.method) (handlers[m.method] || []).forEach((fn) => fn(m.params));
  };
  return {
    send: (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    }),
    on: (method, fn) => (handlers[method] ??= []).push(fn),
    once: (method) => new Promise((resolve) => {
      const fn = (params) => { handlers[method] = handlers[method].filter((h) => h !== fn); resolve(params); };
      (handlers[method] ??= []).push(fn);
    }),
    close: () => ws.close(),
  };
}

// ---------- Máy chủ tạm ----------
const base = new URL(process.env.DATABASE_URL || "postgres://datlua:datlua@localhost:5432/datlua");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("Chỉ chạy với PostgreSQL trên máy này (DATABASE_URL trỏ tới localhost).");
const dbName = `datlua_anh_${process.pid}`;
const admin = new pg.Client({ connectionString: base.href, connectionTimeoutMillis: 3000 });
await admin.connect();
await admin.query(`CREATE DATABASE ${dbName}`);
base.pathname = `/${dbName}`;
const teacherPassword = crypto.randomBytes(12).toString("hex");
Object.assign(process.env, {
  DATABASE_URL: base.href, DATABASE_SSL: "false", TEACHER_PASSWORD: teacherPassword, AI_PROVIDER: "off", PUBLIC_URL: "", TRUST_PROXY: "", ALLOWED_ORIGINS: "",
});
const { createApp } = await import("../server/index.js");
const { pool } = await import("../server/db.js");
const { migrate } = await import("../server/migrate.js");

let server;
let browser;
let devPort;
let profileDir;
const jsErrors = [];
try {
  await migrate(pool);
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const SITE = `http://127.0.0.1:${server.address().port}`;
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  // ---------- Trình duyệt ----------
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "dlqt-chup-anh-"));
  browser = spawn(findBrowser(), ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--mute-audio",
    "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profileDir}`, "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profileDir, "DevToolsActivePort");
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  if (!fs.existsSync(portFile)) throw new Error("Trình duyệt không mở được cổng điều khiển.");
  devPort = fs.readFileSync(portFile, "utf8").split("\n")[0].trim();
  const target = await (await fetch(`http://127.0.0.1:${devPort}/json/new?about:blank`, { method: "PUT" })).json();
  const cdp = await connect(target.webSocketDebuggerUrl);
  let offline = false; // đang giả mất mạng: lỗi tải trang lúc này là cố ý
  await Promise.all(["Page.enable", "Runtime.enable", "Log.enable"].map((m) => cdp.send(m)));
  cdp.on("Runtime.exceptionThrown", (p) => jsErrors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
  cdp.on("Runtime.consoleAPICalled", (p) => { if (p.type === "error") jsErrors.push(p.args.map((a) => a.value ?? a.description).join(" ")); });
  cdp.on("Log.entryAdded", ({ entry }) => {
    if (entry.level === "error" && !offline && !/fonts\.g(oogleapis|static)\.com/.test(entry.url || "")) jsErrors.push(`${entry.text} ${entry.url || ""}`.trim());
  });
  await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });

  const evaluate = async (expression) => {
    const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, what, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
      if (await evaluate(expression).catch(() => false)) return true;
    }
    throw new Error(`Chờ quá lâu: ${what}`);
  };
  const viewport = (mobile) => cdp.send("Emulation.setDeviceMetricsOverride", mobile
    ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
    : { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  async function open(url, ready) {
    const loaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: SITE + url });
    await loaded;
    await waitFor(ready, `mở ${url}`);
    await sleep(500);
  }
  const files = [];
  async function shot(file, selector = null, maxHeight = 2400) {
    let clip;
    if (selector) {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "start" })`);
      await sleep(700); // chờ ảnh tải lười hiện ra
      clip = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return { x: 0, y: Math.round(b.top + scrollY), width: document.documentElement.clientWidth, height: Math.round(b.height) }; })()`);
      clip = { ...clip, height: Math.min(clip.height, maxHeight), scale: 1 };
    } else {
      await evaluate("scrollTo(0, 0)");
      await sleep(300);
    }
    // Chụp một mục dài hơn màn hình: tạm ẩn thanh đầu trang, nút nổi (dính hay cố định) kẻo chúng hiện chồng giữa ảnh.
    if (selector) await evaluate(`(() => {
      const keep = document.querySelector(${JSON.stringify(selector)});
      for (const el of document.querySelectorAll("body *")) {
        const pos = getComputedStyle(el).position;
        if ((pos === "fixed" || pos === "sticky") && !keep.contains(el)) { el.dataset.anHien = el.style.visibility; el.style.visibility = "hidden"; }
      }
    })()`);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", ...(clip ? { clip, captureBeyondViewport: true } : {}) });
    if (selector) await evaluate(`document.querySelectorAll("[data-an-hien]").forEach((el) => { el.style.visibility = el.dataset.anHien; delete el.dataset.anHien; })`);
    fs.writeFileSync(path.join(OUT, file), Buffer.from(data, "base64"));
    files.push(file);
    console.log(`  ảnh  ${file}`);
  }
  const journeyReady = "Boolean(window.DLQT_JOURNEY && document.querySelector('#jr-app section'))";

  console.log(`Máy chủ tạm: ${SITE}`);
  await viewport(false);
  // 1. Lần đầu mở trang Nhà sử học trẻ
  await open("/nha-su-hoc-tre.html", journeyReady);
  await shot("01-nha-su-hoc-tre-luc-dau.png");

  // 2. Chơi xong 3 di tích (ghi thẳng vào tiến trình trên máy, như khi chơi đủ các chặng) và ghi họ tên
  await evaluate(`(async () => {
    const J = window.DLQT_JOURNEY;
    for (const [k, id] of ${JSON.stringify(SITES)}.entries()) {
      const s = await J.site(id);
      s.mystery.clues.forEach((c) => J.findClue(id, c.id));
      J.answerMystery(id, true);
      // thời gian làm bài từng cấp (ms), như khi chơi thật
      J.recordLevel(id, 1, s.quiz.level1.length * 15, true, 62000 + k * 3100);
      J.recordLevel(id, 2, 80, true, 95000 + k * 5200);
      J.recordLevel(id, 3, s.quiz.level3.length * 30, true, 118000 + k * 7300);
      J.checkStamp(id);
    }
    J.setProfile(${JSON.stringify(STUDENT)});
  })()`);
  check((await evaluate("DLQT_JOURNEY.totals().stamps")) === SITES.length, `Chơi xong ${SITES.length} di tích: có ${SITES.length} Dấu ấn`);

  await open("/di-tich.html?id=thanh-co", journeyReady + " && Boolean(document.querySelector('#thu-thach'))");
  await shot("02-di-tich-dau-trang.png");
  await shot("03-chang-1-kham-pha.png", "#kham-pha");
  await shot("04-chang-2-nguoc-dong.png", "#nguoc-dong");
  await shot("05-chang-3-giai-ma.png", "#giai-ma");
  await shot("06-chang-4-thu-thach.png", "#thu-thach");

  await open("/nha-su-hoc-tre.html", journeyReady + " && Boolean(document.querySelector('#dau-an'))");
  await shot("07-dau-an.png", "#dau-an");
  await shot("08-huy-hieu.png", "#huy-hieu");
  await shot("09-bang-vang-chua-ghi-ten.png", "#bang-vang");

  // 3. Bấm "Ghi tên lên Bảng vàng" lúc mất mạng: máy nhớ, có mạng lại thì tự ghi tên
  offline = true;
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/bang-vang*" }] });
  cdp.on("Fetch.requestPaused", (p) => {
    if (offline && p.request.method === "POST") cdp.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "InternetDisconnected" }).catch(() => {});
    else cdp.send("Fetch.continueRequest", { requestId: p.requestId }).catch(() => {});
  });
  await evaluate("document.querySelector('[data-board-send]').click()");
  await waitFor("document.querySelector('[data-board-msg]').textContent.includes('Máy đã nhớ')", "lời báo khi mất mạng");
  check(await evaluate("DLQT_JOURNEY.joinPending && !DLQT_JOURNEY.board"), "Ghi tên lúc mất mạng: trang báo máy đã nhớ và sẽ tự ghi lên Bảng vàng");
  await shot("10-ghi-ten-luc-mat-mang.png", "#bang-vang");
  offline = false;
  await cdp.send("Fetch.disable");
  await evaluate("window.dispatchEvent(new Event('online'))");
  await waitFor("Boolean(DLQT_JOURNEY.board) && !DLQT_JOURNEY.joinPending", "tự ghi tên khi có mạng lại", 20000);
  await sleep(500);
  const saved = await pool.query("SELECT name, class_name, school, points, stamps, seconds FROM honor_board WHERE name = $1", [STUDENT.name]);
  const took = await evaluate("[DLQT_JOURNEY.totals().seconds, DLQT_JOURNEY.duration(DLQT_JOURNEY.totals().seconds)]");
  check(saved.rowCount === 1 && saved.rows[0].stamps === SITES.length && saved.rows[0].seconds === took[0],
    `Có mạng lại: máy tự ghi tên, cơ sở dữ liệu có đúng 1 dòng "${STUDENT.name}" (${saved.rows[0]?.points} điểm, ${saved.rows[0]?.stamps} dấu ấn, thời gian làm bài ${took[1]})`);
  check(await evaluate(`document.querySelector(".jr-board-students tbody td.jr-board-when")?.textContent.startsWith(${JSON.stringify(took[1])})`),
    `Bảng vàng: cột Thời gian hoàn thành hiện "${took[1]}"`);
  await shot("11-ghi-ten-tu-gui-lai.png", "#bang-vang");

  // 4. Chứng nhận: một ô duy nhất, ở mục Chứng nhận cuối trang; mục xếp hạng chỉ một tiêu đề.
  //    Xem trên trang; chia sẻ nhiều lần (cả hôm khác) vẫn một trang.
  const layout = await evaluate(`({ boxes: document.querySelectorAll(".jr-share").length,
    inCert: Boolean(document.querySelector("#nhan-chung-nhan .jr-share")),
    rankHeads: [...document.querySelectorAll("#bang-vang .jr-sec-head > :is(h2, .jr-no)")].map((e) => e.textContent.trim()) })`);
  check(layout.boxes === 1 && layout.inCert && layout.rankHeads.join(" / ") === "Xếp hạng thành viên tham gia",
    `Trang Nhà sử học trẻ: ${layout.boxes} ô chứng nhận${layout.inCert ? " (ở mục Chứng nhận)" : ""}; mục xếp hạng có tiêu đề "${layout.rankHeads.join(" / ")}"`);
  await evaluate("document.querySelector('#nhan-chung-nhan [data-share-go=\"view\"]').click()");
  check(await waitFor("Boolean(document.querySelector('#chung-nhan .jr-cert-name'))", "khung chứng nhận").catch(() => false),
    "Mục Chứng nhận: có Dấu ấn thì bấm \"Xem chứng nhận\" hiện chứng nhận ngay bên dưới");
  await shot("12-chung-nhan.png", "#chung-nhan");
  const share = (date) => evaluate(`DLQT.api("/api/chung-nhan", { method: "POST", body: { kind: "stamps", id: "dau-an", ...${JSON.stringify(STUDENT)},
    badge: "Người am hiểu", date: "${date}", sites: ${JSON.stringify(SITES)} } })`);
  const today = new Date().toISOString().slice(0, 10);
  const a = await share(today);
  const b = await share("2026-01-02");
  const c = await share(today);
  check(a.slug === b.slug && b.slug === c.slug, `Chia sẻ chứng nhận 3 lần (có lần khác ngày): cùng một trang /chung-nhan/${a.slug}`);
  await open(`/chung-nhan/${a.slug}`, "Boolean(document.querySelector('main img')?.complete)");
  await shot("13-trang-chia-se.png", "main");

  // 5. Trang giáo viên
  await open("/giao-vien", "Boolean(document.querySelector('#pw'))");
  await evaluate(`document.querySelector('#pw').value = ${JSON.stringify(teacherPassword)}; document.querySelector('#login').requestSubmit()`);
  await waitFor("!document.querySelector('#app').classList.contains('hidden')", "đăng nhập giáo viên");
  await evaluate("document.querySelector('[data-tab=\"board\"]').click()");
  await waitFor(`document.querySelector('#tab').textContent.includes(${JSON.stringify(STUDENT.name)})`, "thẻ Bảng vàng");
  await shot("14-giao-vien-bang-vang.png", "#app");
  await evaluate("document.querySelector('[data-tab=\"certs\"]').click()");
  await waitFor("document.querySelector('#tab').textContent.includes('chứng nhận')", "thẻ Chứng nhận chia sẻ");
  const rows = await evaluate(`[...document.querySelectorAll('#tab tbody tr')].filter((tr) => tr.textContent.includes(${JSON.stringify(STUDENT.name)})).length`);
  check(rows === 1, `Trang giáo viên: học sinh ấy có ${rows} dòng chứng nhận (không trùng)`);
  await shot("15-giao-vien-chung-nhan.png", "#app");

  // 6. Điện thoại
  await viewport(true);
  await open("/di-tich.html?id=vinh-moc", journeyReady);
  await shot("16-dien-thoai-di-tich.png");
  await open("/nha-su-hoc-tre.html", journeyReady + " && Boolean(document.querySelector('#bang-vang table'))");
  await shot("17-dien-thoai-bang-vang.png", "#bang-vang", 1800);

  // 7. Nút nổi (lên đầu trang, xuống cuối trang, hướng dẫn viên AI): đang cuộn thì hiện, dừng cuộn thì không che trang
  const screen = async (file) => {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(data, "base64"));
    files.push(file);
    console.log(`  ảnh  ${file}`);
  };
  const scrollTo = (expr) => evaluate(`window.scrollTo({ top: ${expr}, behavior: "instant" })`);
  await scrollTo("document.querySelector('#bang-vang table').getBoundingClientRect().top + scrollY - innerHeight / 2");
  await sleep(300);
  const showing = await evaluate(FLOATING_SHOWN);
  await screen("18-dien-thoai-dang-cuon.png");
  await sleep(2600); // web/cuon-trang.js: dừng cuộn 2 giây mà nút đè lên trang thì ẩn
  await screen("19-dien-thoai-dung-yen.png");
  check(showing.length > 0, `Điện thoại, đang cuộn: nút nổi hiện (${showing.join(", ") || "không nút nào"})`);
  await evaluate("document.querySelector('.jr-share-f input').focus()");
  await sleep(400);
  const typingShown = await evaluate(FLOATING_SHOWN);
  await evaluate("document.activeElement.blur()");
  check(typingShown.length === 0, `Điện thoại, đang gõ vào ô nhập: ẩn hết nút nổi${typingShown.length ? ` (còn ${typingShown.join(", ")})` : ""}`);
  const covered = [];
  for (const url of ["/di-tich.html?id=vinh-moc", "/nha-su-hoc-tre.html", "/"]) {
    await open(url, "document.readyState === 'complete' && Boolean(document.querySelector('.dl-scroll'))");
    const max = await evaluate("document.scrollingElement.scrollHeight - innerHeight");
    for (const part of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      await scrollTo(Math.round(max * part));
      await sleep(2600);
      for (const what of await evaluate(FLOATING_COVERS)) covered.push(`${url} (${Math.round(part * 100)}% trang): ${what}`);
    }
  }
  check(covered.length === 0, covered.length ? `Điện thoại, dừng cuộn: nút nổi che trang ở ${covered.length} chỗ`
    : "Điện thoại, dừng cuộn: nút nổi không che chữ, nút bấm, ô nhập (3 trang, 18 vị trí)");
  covered.forEach((c) => console.log(`        ${c}`));

  // 8. Có điểm, có sao, tên đã lên Bảng vàng mà chưa có Dấu ấn (chưa giải mã bí mật): trước đây nút chứng nhận bấm không thấy gì.
  // Tạm bỏ Dấu ấn trên máy này (không cần trả lại: bước sau không dùng Dấu ấn; điểm không đổi nên máy không gửi gì lên Bảng vàng).
  await evaluate(`(() => { const st = JSON.parse(localStorage.getItem("dlqt-hanh-trinh-v1"));
    for (const r of Object.values(st.sites)) r.stampAt = null;
    localStorage.setItem("dlqt-hanh-trinh-v1", JSON.stringify(st)); })()`);
  await open("/nha-su-hoc-tre.html", journeyReady + " && Boolean(document.querySelector('#nhan-chung-nhan .jr-share')) && Boolean(DLQT_JOURNEY.board?.rank)");
  await evaluate("document.querySelector('#nhan-chung-nhan .jr-share').scrollIntoView({ block: 'center' })");
  await evaluate("document.querySelector('#nhan-chung-nhan [data-share-go=\"view\"]').click()");
  await sleep(400);
  const noStamp = await evaluate(`(() => { const box = document.querySelector('#nhan-chung-nhan .jr-share'), m = box.querySelector('[data-share-msg]');
    return { locked: box.classList.contains('is-locked'), err: m.classList.contains('is-err'), msg: m.textContent.trim(),
      cert: Boolean(document.querySelector('#chung-nhan')), stamps: DLQT_JOURNEY.totals().stamps }; })()`);
  await screen("20-dien-thoai-chung-nhan-chua-co-dau-an.png");
  check(noStamp.stamps === 0 && noStamp.locked && noStamp.err && !noStamp.cert && noStamp.msg.includes("Dấu ấn"),
    `Mục Chứng nhận: tên đã lên bảng mà chưa có Dấu ấn thì bấm "Xem chứng nhận" báo lý do: "${noStamp.msg}"`);

  // 9. Trang chủ, máy tính: cuộn tới bản đồ thì map.js mới tải thư viện Leaflet (3 CSS, 2 JS). Các file ấy cũng phải kèm ?v= đúng
  //    nội dung file (đường dẫn lấy từ <template id="thu-vien-ban-do"> mà máy chủ đã gắn mã), không thì máy đã xem trang giữ bản cũ.
  await viewport(false);
  await open("/", "document.readyState === 'complete' && Boolean(document.querySelector('[data-map=\"overview\"]'))");
  await evaluate("document.querySelector('[data-map=\"overview\"]').scrollIntoView({ block: 'start' })");
  const mapOk = await waitFor(`Boolean(window.L?.markerClusterGroup)
    && document.querySelectorAll('[data-map="overview"] .bm-pinwrap, [data-map="overview"] .marker-cluster').length > 0`, "bản đồ trang chủ").catch(() => false);
  const vendor = await evaluate(`[...document.head.querySelectorAll('link[href*="assets/vendor/"], script[src*="assets/vendor/"]')]
    .map((el) => el.getAttribute("href") || el.getAttribute("src"))`);
  const sha1 = (rel) => crypto.createHash("sha1").update(fs.readFileSync(path.join(ROOT, rel))).digest("hex").slice(0, 10);
  const stale = vendor.filter((ref) => { const [file, v] = ref.split("?v="); return v !== sha1(file); });
  await shot("21-trang-chu-ban-do.png", '[data-map="overview"]', 1400);
  check(mapOk && vendor.length === 5 && stale.length === 0, `Trang chủ: cuộn tới bản đồ thì hiện ghim; ${vendor.length}/5 file thư viện bản đồ tải kèm ?v= đúng nội dung`
    + (stale.length ? ` (sai hoặc thiếu mã: ${stale.join(", ")})` : "") + (mapOk ? "" : " (bản đồ không hiện)"));

  check(jsErrors.length === 0, jsErrors.length ? `Lỗi JavaScript, lỗi tải tệp: ${jsErrors.length}` : "Không có lỗi JavaScript hay lỗi tải tệp");
  jsErrors.forEach((e) => console.log(`        ${e}`));
  cdp.close();
  fs.writeFileSync(path.join(OUT, "ket-qua.txt"), [
    `Chạy thử Hành trình khám phá lịch sử lúc ${new Date().toLocaleString("vi-VN")} (máy chủ tạm, cơ sở dữ liệu tạm đã xóa).`,
    "", ...checks.map((x) => `${x.ok ? "ĐẠT" : "LỖI"}  ${x.text}`), ...covered.map((c) => `      ${c}`), ...jsErrors.map((e) => `      ${e}`),
    "", "Ảnh:", ...files.map((f) => `  ${f}`), "",
  ].join("\n"));
  console.log(`\nĐã lưu ${files.length} ảnh và ket-qua.txt vào ${OUT}`);
} finally {
  // Đóng trình duyệt cho đàng hoàng (cả các tiến trình con) rồi mới xóa thư mục hồ sơ tạm.
  if (browser) {
    const exited = new Promise((r) => (browser.exitCode !== null ? r() : browser.once("exit", r)));
    try {
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${devPort}/json/version`)).json();
      const b = await connect(webSocketDebuggerUrl);
      await b.send("Browser.close").catch(() => {});
    } catch {
      browser.kill();
    }
    await Promise.race([exited, sleep(5000)]);
    if (browser.exitCode === null) browser.kill();
  }
  server?.close();
  await pool.end().catch(() => {});
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => {});
  await admin.end().catch(() => {});
  if (profileDir) {
    await sleep(500);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      console.log(`Chưa xóa được thư mục tạm ${profileDir} (trình duyệt chưa đóng hẳn), xóa tay sau cũng được.`);
    }
  }
}
const failed = checks.filter((x) => !x.ok).length;
console.log(failed ? `${failed} bước chưa đạt.` : "Tất cả các bước đều đạt.");
process.exit(failed ? 1 : 0);
