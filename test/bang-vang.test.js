// Bảng vàng tuổi trẻ Quảng Trị và cách tính điểm, dấu ấn, huy hiệu của Hành trình khám phá lịch sử.
// Phần gọi API chạy trên một cơ sở dữ liệu tạm (tạo rồi xóa ngay) ở PostgreSQL trên máy; không có PostgreSQL thì bỏ qua.
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import pg from "pg";
import { ROOT, readJourneySites, journeyLimits } from "../server/site.js";

const sites = readJourneySites();
const max = journeyLimits(sites);

/** Chạy web/journey-store.js như trong trình duyệt, với một localStorage giả. */
function openStore(saved = {}) {
  const storage = new Map(Object.entries(saved));
  const context = {
    window: { addEventListener() {}, dispatchEvent() {} },
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    CustomEvent: class {},
    fetch: () => Promise.reject(new Error("không gọi mạng")),
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web", "journey-store.js"), "utf8"), context);
  return { J: context.window.DLQT_JOURNEY, storage };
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
  assert.deepEqual({ points, stars, stamps }, { ...max });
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

test("Bảng vàng: ghi điểm, xếp hạng, giữ mức cao nhất, thầy cô ẩn và xóa", { skip }, async () => {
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
  const send = (classCode, studentNo, points, stars = 3, stamps = 1) => call("POST", "/bang-vang", { classCode, studentNo, points, stars, stamps });

  const early = await call("GET", "/bang-vang");
  assert.equal(early.status, 503, "chưa tạo bảng thì báo rõ, không phải lỗi 500");
  assert.match(early.body.error, /db:init/);

  await pool.query(fs.readFileSync(path.join(ROOT, "db", "schema.sql"), "utf8"));
  assert.deepEqual((await call("GET", "/bang-vang")).body, { students: [], classes: [] });
  assert.equal((await teacher("POST", "/classes", { code: "MA-10A1", name: "Lớp 10A1" })).status, 201);
  assert.equal((await teacher("POST", "/classes", { code: "MA-10A2", name: "Lớp 10A2" })).status, 201);

  // Dữ liệu sai bị chặn
  assert.equal((await send("KHONG-CO", 1, 100)).status, 404);
  for (const [no, points, stars, stamps] of [[0, 100, 3, 1], [100, 100, 3, 1], [1, 0, 0, 0], [1, max.points + 1, 3, 1], [1, 100, max.stars + 1, 1], [1, 100, 3, max.stamps + 1], [1, 10.5, 3, 1]]) {
    assert.equal((await send("MA-10A1", no, points, stars, stamps)).status, 400, JSON.stringify([no, points, stars, stamps]));
  }

  // Ghi điểm: không phân biệt hoa thường ở mã lớp, chỉ giữ mức cao nhất
  let r = await send("ma-10a1", 5, 200);
  assert.deepEqual(r.body.me, { classCode: "MA-10A1", className: "Lớp 10A1", studentNo: 5, points: 200, stars: 3, stamps: 1, hidden: false, rank: 1, total: 1 });
  r = await send("MA-10A1", 5, 120, 2, 1);
  assert.equal(r.body.me.points, 200, "điểm thấp hơn không ghi đè");

  // Xếp hạng: điểm cao đứng trên; bằng điểm và sao thì ai đạt trước đứng trên
  await send("MA-10A2", 9, 900, 12, 4);
  r = await send("MA-10A1", 7, 200);
  assert.equal(r.body.me.rank, 3);
  assert.deepEqual(r.body.students.map((s) => [s.className, s.studentNo, s.points]), [["Lớp 10A2", 9, 900], ["Lớp 10A1", 5, 200], ["Lớp 10A1", 7, 200]]);
  assert.deepEqual(r.body.classes.map((c) => [c.className, c.students, c.points]), [["Lớp 10A2", 1, 900], ["Lớp 10A1", 2, 400]]);
  assert.ok(!JSON.stringify((await call("GET", "/bang-vang")).body).includes("MA-10"), "bảng công khai không lộ mã lớp");

  // Thầy cô: cần mật khẩu; ẩn thì gửi lại vẫn ẩn; xóa thì gửi lại được từ đầu
  assert.equal((await call("GET", "/teacher/bang-vang")).status, 401);
  assert.equal((await teacher("GET", "/bang-vang")).body.entries.length, 3);
  assert.equal((await teacher("PATCH", "/bang-vang/MA-10A2/9", { hidden: true })).status, 200);
  r = await send("MA-10A2", 9, 1000, 12, 4);
  assert.deepEqual([r.body.me.hidden, r.body.me.rank, r.body.students.length, r.body.classes.length], [true, null, 2, 1]);
  await teacher("PATCH", "/bang-vang/MA-10A2/9", { hidden: false });
  assert.equal((await call("GET", "/bang-vang")).body.students[0].points, 1000);
  assert.equal((await teacher("DELETE", "/bang-vang/MA-10A2/9")).status, 200);
  assert.equal((await teacher("DELETE", "/bang-vang/MA-10A2/9")).status, 404);
  assert.equal((await send("MA-10A2", 9, 50, 1, 0)).body.me.points, 50);
});
