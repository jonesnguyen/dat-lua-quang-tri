// Bảng vàng tuổi trẻ Quảng Trị và cách tính điểm, dấu ấn, huy hiệu của Hành trình khám phá lịch sử.
// Phần gọi API chạy trên một cơ sở dữ liệu tạm (tạo rồi xóa ngay) ở PostgreSQL trên máy; không có PostgreSQL thì bỏ qua.
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import pg from "pg";
import { ROOT, readJourneySites, journeyLimits } from "../server/site.js";
import { cleanText, groupKey, isRude } from "../server/board-text.js";

const sites = readJourneySites();
const max = journeyLimits(sites);
const plain = (o) => JSON.parse(JSON.stringify(o)); // đối tượng tạo trong vm khác "realm", so sánh qua JSON

/** Chạy web/journey-store.js như trong trình duyệt, với localStorage, đồng hồ hẹn giờ và máy chủ giả. */
function openStore(saved = {}, api = null) {
  const storage = new Map(Object.entries(saved));
  const timers = [];
  const events = [];
  const listeners = {};
  const window = { addEventListener: (type, fn) => (listeners[type] ??= []).push(fn), dispatchEvent: (e) => events.push(e) };
  if (api) window.DLQT = { api };
  const context = {
    window,
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    fetch: () => Promise.reject(new Error("không gọi mạng")),
    crypto: globalThis.crypto,
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    clearTimeout() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web", "journey-store.js"), "utf8"), context);
  /** Chạy hết các hẹn giờ đang chờ rồi đợi các lệnh gửi xong. */
  const tick = async () => {
    while (timers.length) timers.shift().fn();
    await new Promise((r) => setImmediate(r));
  };
  /** Giả lập trình duyệt báo một sự kiện, vd "online" khi có mạng trở lại. */
  const fire = (type) => (listeners[type] || []).forEach((fn) => fn({ type }));
  return { J: context.window.DLQT_JOURNEY, storage, timers, events, tick, fire };
}

test("chơi hoàn hảo cả bảy di tích được đúng mức điểm tối đa mà máy chủ cho phép", () => {
  const { J } = openStore();
  const [L1, , L3] = J.LEVELS;
  for (const s of sites) {
    s.mystery.clues.forEach((c) => J.findClue(s.id, c.id));
    J.answerMystery(s.id, true);
    J.recordLevel(s.id, 1, s.quiz.level1.length * (L1.base + L1.bonus), true);
    J.recordLevel(s.id, 2, 80, true); // xếp mốc 40 + nối thông tin 40 (web/journey.js)
    J.recordLevel(s.id, 3, s.quiz.level3.length * (L3.base + L3.bonus), true);
    J.checkStamp(s.id);
  }
  const { points, stars, stamps } = J.totals();
  assert.deepEqual({ points, stars, stamps }, { points: max.points, stars: max.stars, stamps: max.stamps });
});

test("thời gian làm bài: mỗi cấp lấy lần điểm cao nhất, bằng điểm mà nhanh hơn thì lấy thời gian mới; bản cũ chưa đo thì null", () => {
  const { J, storage } = openStore();
  assert.equal(J.totals().seconds, 0, "chưa làm bài thì 0 giây");
  J.findClue("thanh-co", "a");
  assert.equal(J.totals().seconds, 0, "tìm manh mối không tính vào thời gian làm bài");
  let r = J.recordLevel("thanh-co", 1, 60, true, 95_400);
  assert.deepEqual([r.isRecord, r.faster, J.totals().seconds], [true, false, 95]);
  r = J.recordLevel("thanh-co", 1, 60, true, 80_000);
  assert.deepEqual([r.isRecord, r.faster, J.levelState("thanh-co", 1).ms], [false, true, 80_000], "bằng điểm mà nhanh hơn thì lấy thời gian mới");
  r = J.recordLevel("thanh-co", 1, 60, true, 90_000);
  assert.deepEqual([r.faster, J.levelState("thanh-co", 1).ms], [false, 80_000], "chậm hơn thì giữ");
  J.recordLevel("thanh-co", 1, 50, true, 10_000);
  assert.equal(J.levelState("thanh-co", 1).ms, 80_000, "điểm thấp hơn thì giữ");
  r = J.recordLevel("thanh-co", 1, 70, true, 120_000);
  assert.deepEqual([r.isRecord, J.levelState("thanh-co", 1).ms], [true, 120_000], "điểm cao hơn thì lấy thời gian của lần ấy, dù chậm hơn");
  J.recordLevel("thanh-co", 2, 0, false, 30_000);
  assert.equal(J.totals().seconds, 120, "cấp chưa có điểm không tính");
  J.recordLevel("vinh-moc", 2, 80, true, 45_600);
  assert.equal(J.totals().seconds, 166, "cộng các cấp ở mọi di tích");
  assert.equal(openStore(Object.fromEntries(storage)).J.totals().seconds, 166, "mở lại trang vẫn còn");
  J.recordLevel("hien-luong", 1, 10, false, 30 * 24 * 3600 * 1000);
  assert.equal(J.totals().seconds, J.MAX_SECONDS, "quá mức máy chủ nhận thì gửi đúng mức tối đa");
  assert.equal(J.MAX_SECONDS, max.seconds, "khớp mức tối đa ở máy chủ");

  // Bản cũ: cấp đã có điểm mà chưa đo thời gian thì tổng là null, không coi thiếu là nhanh
  const level = { best: 60, passed: true, plays: 1, last: 60, at: 1 };
  const old = { v: 1, sites: { "thanh-co": { seen: {}, clues: {}, mystery: null, levels: { 1: level }, stampAt: null, checkinAt: null } },
    profile: { name: "", className: "", school: "" }, relaxed: false, board: null, join: null };
  const o = openStore({ "dlqt-hanh-trinh-v1": JSON.stringify(old) }).J;
  assert.equal(o.totals().seconds, null);
  o.recordLevel("thanh-co", 1, 50, true, 30_000);
  assert.equal(o.totals().seconds, null, "thấp hơn kỷ lục cũ thì vẫn chưa đo được");
  r = o.recordLevel("thanh-co", 1, 60, true, 70_000);
  assert.deepEqual([r.faster, o.totals().seconds], [false, 70], "chơi lại bằng kỷ lục cũ thì đo được");

  assert.deepEqual([0, 45, 60, 725, 3725].map((n) => J.duration(n)), ["0 giây", "45 giây", "1 phút 00 giây", "12 phút 05 giây", "1 giờ 02 phút 05 giây"]);
  assert.deepEqual([null, undefined, NaN].map((n) => J.duration(n)), ["", "", ""]);
});

test("dấu ấn cần cả giải mã và Cấp 1; huy hiệu lên theo số sao; trả lời sai thì ít điểm hơn", () => {
  const { J, storage } = openStore();
  J.recordLevel("thanh-co", 1, 50, true);
  assert.equal(J.checkStamp("thanh-co"), false, "chưa giải mã thì chưa có dấu ấn");
  assert.equal(J.answerMystery("thanh-co", false), 0);
  assert.equal(J.answerMystery("thanh-co", true), 15, "đúng ở lần hai được nửa điểm");
  assert.equal(J.checkStamp("thanh-co"), true);
  assert.equal(J.checkStamp("thanh-co"), false, "chỉ ghi một lần");
  assert.equal(J.points("thanh-co"), 65);
  assert.deepEqual([0, 1, 6, 7, 13, 14, 21].map((n) => J.badge(n).name),
    ["Chưa có huy hiệu", "Người khám phá", "Người khám phá", "Người am hiểu", "Người am hiểu", "Nhà sử học trẻ", "Nhà sử học trẻ"]);
  assert.equal(openStore(Object.fromEntries(storage)).J.hasStamp("thanh-co"), true, "mở lại trang vẫn còn");
  assert.equal(openStore({ "dlqt-hanh-trinh-v1": "{hỏng" }).J.totals().points, 0, "dữ liệu hỏng thì bắt đầu lại, không lỗi");
});

test("họ tên, lớp, trường lưu trên máy và tự điền lại; bản cũ chuyển sang được; xóa tiến trình là xóa hết", () => {
  const old = { v: 1, sites: {}, name: "Nhóm 3", relaxed: false, board: { classCode: "MA-10A1", className: "Lớp 10A1", studentNo: 5 } };
  const { J, storage } = openStore({ "dlqt-hanh-trinh-v1": JSON.stringify(old) });
  assert.deepEqual(plain(J.profile), { name: "Nhóm 3", className: "", school: "" }, "tên in chứng nhận của bản cũ vẫn giữ");
  assert.equal(J.board, null, "mã lớp, số thứ tự của bản cũ bỏ đi");
  J.setProfile({ name: "  Nguyễn   Văn An ", className: " 10A1", school: "THPT  Đông Hà " });
  const me = { name: "Nguyễn Văn An", className: "10A1", school: "THPT Đông Hà" };
  assert.deepEqual(plain(J.profile), me);
  assert.equal(J.name, me.name);
  assert.deepEqual(plain(openStore(Object.fromEntries(storage)).J.profile), me, "mở lại trang vẫn điền sẵn");
  J.reset();
  assert.deepEqual(plain(J.profile), { name: "", className: "", school: "" });
});

test("ghi tên lên Bảng vàng: điểm tăng là máy tự gửi; thầy cô gỡ tên thì thôi gửi; tự gỡ tên được", async () => {
  const calls = [];
  const ok = (body) => ({
    me: { id: 7, rank: 2, total: 5, points: body.points, stars: body.stars, stamps: body.stamps, seconds: body.seconds, hidden: false, classKey: "10a1", schoolKey: "thptdongha",
      reachedAt: "2026-12-18T06:05:10.000Z" },
    students: [], classes: [], schools: [],
  });
  let reply = (method, body) => ok(body);
  const api = async (p, { method, body }) => {
    calls.push({ p, method, body: plain(body) });
    const r = reply(method, body);
    if (r instanceof Error) throw r;
    return r;
  };
  const { J, timers, events, tick } = openStore({}, api);
  await tick();
  J.findClue("thanh-co", "a");
  await tick();
  assert.equal(calls.length, 0, "chưa ghi tên thì không gửi gì");

  J.setProfile({ name: "Nguyễn Văn An", className: "10A1", school: "THPT Đông Hà" });
  await J.joinBoard();
  const [first] = calls;
  assert.deepEqual([first.p, first.method], ["/api/bang-vang", "POST"]);
  assert.match(first.body.token, /^[0-9a-f]{64}$/);
  assert.deepEqual({ ...first.body, token: "" },
    { token: "", name: "Nguyễn Văn An", className: "10A1", school: "THPT Đông Hà", points: 10, stars: 0, stamps: 0, seconds: 0 }, "điểm, sao, dấu ấn, thời gian làm bài tự điền");
  assert.equal(J.board.rank, 2);
  assert.equal(J.board.reachedAt, "2026-12-18T06:05:10.000Z", "nhớ thời gian hoàn thành để hiện hàng của mình khi ngoài top");

  // Điểm tăng: tự gửi, gom nhiều lần tăng vào một lần, cùng chuỗi ngẫu nhiên của máy
  J.findClue("thanh-co", "b");
  J.findClue("thanh-co", "c");
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms >= 3000);
  await tick();
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[1].body.token, calls[1].body.points], [first.body.token, 30]);
  J.markSeen("thanh-co", "cau-chuyen");
  await tick();
  assert.equal(calls.length, 2, "điểm không tăng thì không gửi");

  // Thời gian làm bài: điểm tăng thì gửi kèm; chơi lại bằng điểm mà chậm hơn thì thôi, nhanh hơn thì tự gửi để bảng xếp lại
  J.recordLevel("thanh-co", 1, 60, true, 90_000);
  await tick();
  assert.deepEqual([calls.length, calls[2].body.points, calls[2].body.seconds, J.board.seconds], [3, 90, 90, 90]);
  J.recordLevel("thanh-co", 1, 60, true, 95_000);
  await tick();
  assert.equal(calls.length, 3, "bằng điểm mà chậm hơn thì không gửi");
  J.recordLevel("thanh-co", 1, 60, true, 70_000);
  await tick();
  assert.deepEqual([calls.length, calls[3].body.points, calls[3].body.seconds, J.board.seconds], [4, 90, 70, 70], "bằng điểm mà nhanh hơn thì tự gửi");

  // Thầy cô đã gỡ tên: thôi tự gửi
  reply = () => Object.assign(new Error("Thầy cô đã gỡ tên của máy này khỏi Bảng vàng."), { status: 410 });
  J.findClue("thanh-co", "d");
  await tick();
  assert.equal(calls.length, 5);
  assert.equal(J.board, null);
  assert.ok(events.some((e) => e.type === "dlqt:board" && e.detail.removed));
  J.findClue("thanh-co", "e");
  await tick();
  assert.equal(calls.length, 5);

  // Ghi tên lại thì dùng chuỗi mới; tự gỡ tên
  reply = (method, body) => (method === "DELETE" ? { ok: true, students: [], classes: [], schools: [] } : ok(body));
  await J.joinBoard();
  assert.notEqual(calls[5].body.token, first.body.token);
  await J.leaveBoard();
  assert.deepEqual([calls[6].method, calls[6].body], ["DELETE", { token: calls[5].body.token }]);
  assert.equal(J.board, null);
});

test("ghi tên lúc mất mạng hay máy chủ bận: máy nhớ và tự ghi lên Bảng vàng khi gửi được, không phải bấm lại", async () => {
  const calls = [];
  let online = false;
  let reply = (method, body) => ({
    me: { id: 9, rank: 1, total: 1, points: body.points, stars: body.stars, stamps: body.stamps, hidden: false, classKey: "10a1", schoolKey: "thptdongha" },
    students: [], classes: [], schools: [],
  });
  const api = async (p, { method, body }) => {
    calls.push({ p, method, body: plain(body) });
    if (!online) throw new Error("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.");
    const r = reply(method, body);
    if (r instanceof Error) throw r;
    return r;
  };
  const { J, timers, events, tick, fire, storage } = openStore({}, api);
  await tick();
  J.findClue("thanh-co", "a");
  J.setProfile({ name: "Nguyễn Văn An", className: "10A1", school: "THPT Đông Hà" });
  await tick();
  assert.equal(calls.length, 0, "chưa bấm ghi tên thì không gửi gì");

  await assert.rejects(J.joinBoard(), /Không kết nối/);
  assert.equal(J.board, null);
  assert.equal(J.joinPending, true, "máy nhớ tên đang chờ ghi");
  const token = calls[0].body.token;
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(openStore(Object.fromEntries(storage)).J.joinPending, true, "đóng trang mở lại vẫn nhớ");

  // Còn mất mạng: tự thử lại, mỗi lần giãn thêm
  assert.equal(timers.length, 1);
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.token, token, "gửi lại đúng chuỗi cũ: máy chủ vẫn chỉ ghi một tên");
  assert.ok(timers[0].ms >= 79000, `lần sau chờ lâu hơn (${timers[0].ms} ms)`);

  // Có mạng trở lại: gửi ngay, ghi tên xong
  timers.length = 0;
  online = true;
  fire("online");
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 3000);
  await tick();
  assert.equal(calls.length, 3);
  assert.equal(J.joinPending, false);
  assert.equal(J.board.token, token);
  assert.equal(J.board.points, 10);
  const done = events.filter((e) => e.type === "dlqt:board").at(-1).detail;
  assert.ok(done.me && !done.before, "trang báo đã ghi tên");
  await tick();
  assert.equal(calls.length, 3, "xong rồi thì thôi gửi");

  // Đã có tên, sửa họ tên lúc mất mạng: có mạng lại thì tự cập nhật
  online = false;
  J.setProfile({ name: "Nguyễn Văn Ân", className: "10A1", school: "THPT Đông Hà" });
  await assert.rejects(J.joinBoard());
  online = true;
  fire("online");
  await tick();
  assert.equal(calls.at(-1).body.name, "Nguyễn Văn Ân");
  assert.equal(calls.at(-1).body.token, token);
  const sent = calls.length;
  await tick();
  assert.equal(calls.length, sent);

  // Máy chủ không nhận họ tên mới (dữ liệu sai): báo cho trang, không gửi lại mãi
  reply = () => Object.assign(new Error("Em ghi lớp, ví dụ 10A1 (tối đa 30 ký tự)."), { status: 400 });
  J.setProfile({ name: "Nguyễn Văn Ân", className: "Lớp", school: "THPT Đông Hà" });
  await tick();
  assert.equal(calls.length, sent + 1);
  assert.ok(events.at(-1).detail.error, "trang hiện lời báo");
  J.markSeen("thanh-co", "cau-chuyen");
  await tick();
  assert.equal(calls.length, sent + 1, "không gửi lại họ tên đã bị từ chối");
});

test("ghi tên bị từ chối vì dữ liệu sai thì thôi chờ; chọn \"Chỉ lưu trên máy này\" thì bỏ tên đang chờ", async () => {
  const calls = [];
  let reply = () => Object.assign(new Error("Em ghi lớp, ví dụ 10A1."), { status: 400 });
  const api = async (p, { method, body }) => {
    calls.push({ method, body: plain(body) });
    const r = reply(method, body);
    if (r instanceof Error) throw r;
    return r;
  };
  const { J, timers, tick } = openStore({}, api);
  await tick();
  J.setProfile({ name: "Nguyễn Văn An", className: "Lớp", school: "THPT Đông Hà" });
  await assert.rejects(J.joinBoard(), /lớp/);
  assert.equal(J.joinPending, false, "dữ liệu sai: không tự gửi lại, chờ người học sửa");
  await tick();
  assert.equal(calls.length, 1);

  reply = () => Object.assign(new Error("Nhiều bạn đang ghi tên cùng lúc."), { status: 429 });
  await assert.rejects(J.joinBoard());
  assert.equal(J.joinPending, true, "máy chủ bận: chờ gửi lại");
  const token = calls[1].body.token;
  reply = () => ({ ok: true });
  J.cancelJoin();
  assert.equal(J.joinPending, false);
  assert.deepEqual(calls[2], { method: "DELETE", body: { token } }, "lỡ máy chủ đã nhận thì xóa luôn");
  timers.length = 0;
  J.findClue("thanh-co", "a");
  await tick();
  assert.equal(calls.length, 3, "không còn gì để gửi");
});

test("Bảng vàng: chuẩn hóa chữ, gom lớp và trường viết khác nhau, lọc từ tục", () => {
  assert.equal(cleanText("  Nguyễn​  Văn\tAn ‮"), "Nguyễn Văn An");
  const same = [["Lớp 10A1", "10a1"], ["lớp 10 a1", "10a1"], ["LỚP10A1", "10a1"], ["Lớp", ""],
    ["Trường THPT Đông Hà", "thptdongha"], ["THPT Đông Hà", "thptdongha"], ["Trung học phổ thông Đông Hà", "thptdongha"], ["trường thcs Đông Hà", "thcsdongha"]];
  for (const [text, key] of same) assert.equal(groupKey(text), key, text);
  for (const text of ["Nguyễn Văn Các", "Buổi sáng", "Đèo Ngang", "Đĩa", "xshitx"]) assert.equal(isRude(text), false, text);
  for (const text of ["vcl", "Đéo", "SHIT"]) assert.equal(isRude(text), true, text);
});

// ---------- API, trên cơ sở dữ liệu tạm ----------
const url = new URL(process.env.DATABASE_URL || "postgres://datlua:datlua@localhost:5432/datlua");
const dbName = `datlua_test_${process.pid}`;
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

test("Bảng vàng: tự ghi họ tên, lớp, trường; xếp hạng cá nhân, lớp, trường; thầy cô ẩn và gỡ; tự gỡ tên", { skip }, async () => {
  url.pathname = `/${dbName}`;
  Object.assign(process.env, { DATABASE_URL: url.href, DATABASE_SSL: "false", TEACHER_PASSWORD: "mat-khau-thu" });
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
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, p, body, token) => {
    const res = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const teacher = (method, p, body) => call(method, `/teacher${p}`, body, "mat-khau-thu");
  const tok = (n) => crypto.createHash("sha256").update(`may-${n}`).digest("hex"); // chuỗi ngẫu nhiên của từng máy
  // seconds: thời gian làm bài; bỏ trống như máy chơi từ bản cũ (chưa đo)
  const join = (n, name, className, school, points, stars = 3, stamps = 1, seconds = undefined) =>
    call("POST", "/bang-vang", { token: tok(n), name, className, school, points, stars, stamps, seconds });

  const early = await call("GET", "/bang-vang");
  assert.equal(early.status, 503, "chưa tạo bảng thì báo rõ, không phải lỗi 500");
  assert.match(early.body.error, /db:init/);

  // Tạo bảng; Bảng vàng bản cũ (mã lớp) còn điểm thì giữ, trống thì bỏ; chạy lại nhiều lần không lỗi
  const schema = fs.readFileSync(path.join(ROOT, "db", "schema.sql"), "utf8");
  const oldTable = async () => (await pool.query("SELECT to_regclass('leaderboard') AS t")).rows[0].t;
  await pool.query(schema);
  await pool.query("CREATE TABLE leaderboard (class_code TEXT, student_no INT, points INT)");
  await pool.query("INSERT INTO leaderboard VALUES ('MA-10A1', 5, 200)");
  await pool.query(schema);
  assert.ok(await oldTable(), "bảng cũ còn điểm thì giữ");
  await pool.query("DELETE FROM leaderboard");
  await pool.query(schema);
  assert.equal(await oldTable(), null, "bảng cũ trống thì bỏ");
  assert.deepEqual((await call("GET", "/bang-vang")).body, { students: [], classes: [], schools: [] });

  // Dữ liệu sai bị chặn, báo đúng ô cần sửa
  const good = { token: tok(0), name: "Nguyễn Văn An", className: "10A1", school: "THPT Đông Hà", points: 10, stars: 0, stamps: 0 };
  const bad = [[{ name: "A" }, /họ và tên/], [{ name: "12345" }, /họ và tên/], [{ name: undefined }, /họ và tên/],
    [{ className: "" }, /lớp/], [{ className: "Lớp" }, /lớp/], [{ school: "X" }, /trường/], [{ token: "abc" }, /Dữ liệu/],
    [{ points: max.points + 1 }, /Dữ liệu/], [{ points: 10.5 }, /Dữ liệu/], [{ stars: max.stars + 1 }, /Dữ liệu/], [{ stamps: -1 }, /Dữ liệu/],
    [{ seconds: -1 }, /Dữ liệu/], [{ seconds: 1.5 }, /Dữ liệu/], [{ seconds: "60" }, /Dữ liệu/], [{ seconds: max.seconds + 1 }, /Dữ liệu/]];
  for (const [change, msg] of bad) {
    const r = await call("POST", "/bang-vang", { ...good, ...change });
    assert.equal(r.status, 400, JSON.stringify(change));
    assert.match(r.body.error, msg, JSON.stringify(change));
  }

  // Ghi tên khi chưa có điểm: lưu, chưa hiện trên bảng
  let r = await join(1, "  Nguyễn   Văn An ", "10A1", "THPT Đông Hà", 0, 0, 0);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.me.name, r.body.me.rank, r.body.students.length], ["Nguyễn Văn An", null, 0]);
  const anId = r.body.me.id;

  // Máy tự gửi điểm: cùng một dòng, giữ mức cao nhất; sửa họ tên thì bảng đổi theo. Máy chơi từ bản cũ không gửi thời gian làm bài: null
  r = await join(1, "Nguyễn Văn Ân", "10A1", "THPT Đông Hà", 200);
  const { reachedAt: anAt, ...anMe } = r.body.me;
  assert.deepEqual(anMe, { id: anId, name: "Nguyễn Văn Ân", className: "10A1", school: "THPT Đông Hà", classKey: "10a1", schoolKey: "thptdongha",
    points: 200, stars: 3, stamps: 1, seconds: null, hidden: false, rank: 1, total: 1 });
  const savedAt = (await pool.query("SELECT updated_at FROM honor_board WHERE id = $1", [anId])).rows[0].updated_at;
  assert.equal(anAt, savedAt.toISOString(), "thời gian hoàn thành là lúc đạt mức điểm này");
  r = await join(1, "Nguyễn Văn Ân", "10A1", "THPT Đông Hà", 120, 2, 1, 30);
  assert.equal(r.body.me.points, 200, "điểm thấp hơn không ghi đè");
  assert.deepEqual([r.body.me.seconds, r.body.me.reachedAt], [null, anAt], "điểm thấp hơn thì giữ thời gian làm bài và lúc đạt cũ");

  // Nhiều bạn, nhiều lớp, nhiều trường: viết khác nhau vẫn gom đúng lớp, đúng trường
  await join(2, "Trần Thị Bình", "lớp 10a1", "Trường THPT Đông Hà", 900, 12, 4, 600);
  await join(3, "Lê Văn Cường", "11B2", "Trung học phổ thông Đông Hà", 200, 3, 1, 250);
  r = await join(4, "Phạm Thị Dung", "10A1", "THCS Đông Hà", 50, 1, 0, 40);
  const order = (b) => b.students.map((x) => [x.name, x.points, x.seconds]);
  assert.deepEqual(order(r.body), [["Trần Thị Bình", 900, 600], ["Lê Văn Cường", 200, 250], ["Nguyễn Văn Ân", 200, null], ["Phạm Thị Dung", 50, 40]],
    "bằng điểm: bạn đã đo thời gian làm bài đứng trước bạn chưa đo");
  const at = Object.fromEntries(r.body.students.map((s) => [s.name, s.reachedAt]));
  assert.ok(Object.values(at).every((t) => !Number.isNaN(Date.parse(t))), "bảng công khai có thời gian hoàn thành của từng bạn");
  assert.equal(at["Nguyễn Văn Ân"], anAt);
  assert.equal(r.body.me.reachedAt, at["Phạm Thị Dung"]);
  assert.equal(r.body.me.rank, 4);

  // Bằng điểm thì ai làm bài nhanh hơn đứng trên; chậm hơn hay điểm thấp hơn thì không đổi gì; vẫn bằng thì ai đạt trước
  r = await join(1, "Nguyễn Văn Ân", "10A1", "THPT Đông Hà", 200, 3, 1, 300);
  assert.deepEqual([r.body.me.seconds, r.body.me.rank], [300, 3], "lần đầu đo được: lấy thời gian, vẫn sau bạn nhanh hơn");
  assert.ok(Date.parse(r.body.me.reachedAt) > Date.parse(anAt), "lúc đạt đổi theo thời gian mới");
  r = await join(1, "Nguyễn Văn Ân", "10A1", "THPT Đông Hà", 200, 3, 1, 240);
  assert.deepEqual(order(r.body).slice(0, 3), [["Trần Thị Bình", 900, 600], ["Nguyễn Văn Ân", 200, 240], ["Lê Văn Cường", 200, 250]],
    "bằng điểm thì ai làm bài nhanh hơn đứng trên");
  const anFast = r.body.me.reachedAt;
  r = await join(1, "Nguyễn Văn Ân", "10A1", "THPT Đông Hà", 200, 3, 1, 260);
  assert.deepEqual([r.body.me.seconds, r.body.me.reachedAt], [240, anFast], "bằng điểm mà chậm hơn thì giữ");
  r = await join(1, "Nguyễn Văn Ân", "10A1", "THPT Đông Hà", 190, 3, 1, 100);
  assert.deepEqual([r.body.me.points, r.body.me.seconds, r.body.me.reachedAt], [200, 240, anFast], "điểm thấp hơn thì giữ cả điểm và thời gian");
  r = await join(1, "Nguyễn Văn Ân", "10A1", "THPT Đông Hà", 200, 3, 1);
  assert.deepEqual([r.body.me.seconds, r.body.me.reachedAt], [240, anFast], "bằng điểm mà không gửi thời gian (trang cũ còn mở) thì giữ");
  r = await join(3, "Lê Văn Cường", "11B2", "Trung học phổ thông Đông Hà", 200, 3, 1, 240);
  assert.deepEqual(order(r.body).slice(1, 3).map(([n]) => n), ["Nguyễn Văn Ân", "Lê Văn Cường"], "bằng điểm, bằng thời gian thì ai đạt trước đứng trên");
  assert.equal(r.body.me.rank, 3);
  assert.deepEqual(r.body.classes.map((c) => [c.schoolKey, c.classKey, c.students, c.points]),
    [["thptdongha", "10a1", 2, 1100], ["thptdongha", "11b2", 1, 200], ["thcsdongha", "10a1", 1, 50]]);
  assert.deepEqual(r.body.schools.map((s) => [s.schoolKey, s.classes, s.students, s.points]), [["thptdongha", 2, 3, 1300], ["thcsdongha", 1, 1, 50]]);
  const pub = JSON.stringify((await call("GET", "/bang-vang")).body);
  assert.ok(!pub.includes(tok(1)) && !pub.includes(crypto.createHash("sha256").update(tok(1)).digest("hex")), "bảng công khai không lộ chuỗi của máy");

  // Tên có từ tục: lưu nhưng ẩn
  r = await join(5, "Đéo Ai Bằng", "10A1", "THPT Đông Hà", 300);
  assert.deepEqual([r.body.me.hidden, r.body.me.rank], [true, null]);
  const rudeId = r.body.me.id;

  // Thầy cô: cần mật khẩu; ẩn thì máy học sinh gửi lại vẫn ẩn; cho hiện lại thì hiện
  assert.equal((await call("GET", "/teacher/bang-vang")).status, 401);
  const list = (await teacher("GET", "/bang-vang")).body.entries;
  assert.equal(list.length, 5);
  assert.ok(list.every((e) => !("token_hash" in e)), "trang giáo viên cũng không thấy chuỗi của máy");
  assert.deepEqual(list.slice(0, 3).map((e) => [e.name, e.points, e.seconds]),
    [["Trần Thị Bình", 900, 600], ["Đéo Ai Bằng", 300, null], ["Nguyễn Văn Ân", 200, 240]], "trang giáo viên xếp như bảng công khai, có thời gian làm bài");
  const idOf = (name) => list.find((e) => e.name === name).id;
  assert.equal((await teacher("PATCH", `/bang-vang/${idOf("Trần Thị Bình")}`, { hidden: true })).status, 200);
  r = await join(2, "Trần Thị Bình", "10A1", "THPT Đông Hà", 1000, 12, 4);
  assert.deepEqual([r.body.me.hidden, r.body.me.rank, r.body.students.length], [true, null, 3]);
  await teacher("PATCH", `/bang-vang/${idOf("Trần Thị Bình")}`, { hidden: false });
  assert.equal((await call("GET", "/bang-vang")).body.students[0].points, 1000);
  await teacher("PATCH", `/bang-vang/${rudeId}`, { hidden: false });
  r = await join(5, "Đéo Ai Bằng", "10A1", "THPT Đông Hà", 320);
  assert.equal(r.body.me.hidden, false, "thầy cô đã cho hiện thì gửi lại y như cũ vẫn hiện");

  // Gỡ: xóa họ tên, lớp, trường, điểm; máy đó gửi lại thì bị từ chối
  const dung = idOf("Phạm Thị Dung");
  assert.equal((await teacher("DELETE", `/bang-vang/${dung}`)).status, 200);
  assert.equal((await teacher("DELETE", `/bang-vang/${dung}`)).status, 404);
  r = await join(4, "Phạm Thị Dung", "10A1", "THCS Đông Hà", 60, 1, 0);
  assert.equal(r.status, 410);
  assert.match(r.body.error, /gỡ tên/);
  assert.deepEqual((await pool.query("SELECT name, class_name, school, points, seconds FROM honor_board WHERE id = $1", [dung])).rows[0],
    { name: "", class_name: "", school: "", points: 0, seconds: null });
  assert.ok(!(await teacher("GET", "/bang-vang")).body.entries.some((e) => e.id === dung));
  for (const p of ["/bang-vang/abc", "/bang-vang/99999999999", "/bang-vang/0"]) {
    assert.equal((await teacher("PATCH", p, { hidden: true })).status, 404, p);
  }

  // Học sinh tự gỡ tên: xóa hẳn khỏi máy chủ
  assert.equal((await call("DELETE", "/bang-vang", { token: tok(1) })).status, 200);
  assert.equal((await call("DELETE", "/bang-vang", { token: tok(1) })).status, 404);
  assert.equal((await call("DELETE", "/bang-vang", { token: tok(4) })).status, 404, "dòng thầy cô đã gỡ thì không tự xóa được");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM honor_board WHERE id = $1", [anId])).rows[0].n, 0);
  assert.ok(!(await call("GET", "/bang-vang")).body.students.some((s) => s.id === anId));

  // Một IP tạo hàng loạt tên mới: bị chặn sau BOARD_NEW_NAMES_PER_10_MIN tên / 10 phút (mặc định 300); tự ghi CF-Connecting-IP
  // để giả nhiều máy cũng không lách được (chỉ tin tiêu đề ấy khi yêu cầu đi từ Cloudflare vào). Máy đã có tên vẫn gửi điểm bình thường.
  const { config } = await import("../server/config.js");
  const cap = config.boardNewNamesPer10Min;
  let blocked = null;
  for (let i = 0; i < cap + 20 && blocked === null; i++) {
    const res = await fetch(`${base}/bang-vang`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": `203.0.113.${i % 250}` },
      body: JSON.stringify({ token: tok(`gia-${i}`), name: `Tên Giả ${i}`, className: "10A1", school: "THPT Đông Hà", points: 10, stars: 0, stamps: 0 }),
    });
    if (res.status === 429) {
      blocked = i;
      assert.match((await res.json()).error, /ghi tên cùng lúc/);
    }
  }
  assert.ok(blocked !== null && blocked <= cap, `bị chặn ở tên thứ ${blocked} (hạn mức ${cap})`);
  assert.equal((await join(2, "Trần Thị Bình", "10A1", "THPT Đông Hà", 1100, 12, 4)).status, 200, "máy đã có tên vẫn gửi điểm được");
});
