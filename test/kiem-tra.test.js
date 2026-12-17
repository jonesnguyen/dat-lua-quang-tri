// Bài kiểm tra từng di tích: ngân hàng 30 câu mỗi di tích, đề rút ngẫu nhiên 10 câu, gửi bài là có điểm.
// Phần gọi API chạy trên một cơ sở dữ liệu tạm (tạo rồi xóa ngay) ở PostgreSQL trên máy; không có PostgreSQL thì bỏ qua.
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { ROOT, readIndexHtml, extractMonuments, readJourneyQuestions, readTestQuestions } from "../server/site.js";

const monumentRows = extractMonuments(readIndexHtml());
const ids = monumentRows.map((m) => m.id);
const bank = readTestQuestions();

test("mỗi di tích đủ 30 câu, 4 lựa chọn khác nhau, có đáp án và giải thích, không trùng câu", () => {
  for (const id of ids) {
    const qs = bank.filter((q) => q.monument_id === id);
    assert.equal(qs.length, 30, id);
    assert.equal(new Set(qs.map((q) => q.prompt)).size, 30, `${id}: trùng câu hỏi`);
    for (const q of qs) {
      assert.ok(q.seed_key.startsWith(`${id}-`), q.seed_key);
      assert.equal(new Set(q.choices).size, 4, q.seed_key);
      assert.ok(q.choices[q.answer_index] && q.explanation, q.seed_key);
    }
    const perLetter = [0, 1, 2, 3].map((k) => qs.filter((q) => q.answer_index === k).length);
    assert.ok(Math.min(...perLetter) >= 5, `${id}: đáp án đúng dồn vào một vài chữ cái (${perLetter})`);
  }
  assert.equal(new Set(bank.map((q) => q.seed_key)).size, ids.length * 30);
});

// ---------- API, trên cơ sở dữ liệu tạm ----------
const url = new URL(process.env.DATABASE_URL || "postgres://datlua:datlua@localhost:5432/datlua");
const dbName = `datlua_test_kt_${process.pid}`;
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

test("làm bài: 10 câu ngẫu nhiên, không lộ đáp án, chấm đúng, nạp lại không trùng", { skip }, async () => {
  url.pathname = `/${dbName}`;
  Object.assign(process.env, { DATABASE_URL: url.href, DATABASE_SSL: "false", TEACHER_PASSWORD: "mat-khau-thu", QUIZ_MCQ_COUNT: "10" });
  const { createApp } = await import("../server/index.js");
  const { pool } = await import("../server/db.js");
  const { seed } = await import("../db/seed.js");
  const server = createApp().listen(0);
  after(async () => {
    server.close();
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, body) => {
    const res = await fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  const schema = fs.readFileSync(path.join(ROOT, "db", "schema.sql"), "utf8");
  await pool.query(schema);
  const approved = async () => (await (await fetch(`${base}/api/monuments`)).json()).monuments.map((m) => m.mcq);

  // Cơ sở dữ liệu nạp từ trước khi có bài kiểm tra này: 63 câu của hành trình nằm sẵn ở dạng nháp 3 lựa chọn
  for (const m of monumentRows) {
    await pool.query("INSERT INTO monuments (id, name, region, sort_order) VALUES ($1,$2,$3,$4)", [m.id, m.name, m.region, m.sort_order]);
  }
  const journey = readJourneyQuestions();
  for (const q of journey) {
    await pool.query(
      `INSERT INTO questions (monument_id, kind, prompt, choices, answer_index, explanation, status, source)
       VALUES ($1,'mcq',$2,$3,$4,$5,'draft','site')`,
      [q.monument_id, q.prompt, JSON.stringify(q.choices), q.answer_index, q.explanation]);
  }
  const [kept, hidden] = journey.filter((q) => q.monument_id === "hien-luong").map((q) => q.prompt);
  const touch = (status, prompt) => pool.query("UPDATE questions SET status = $1, updated_at = now() WHERE monument_id = 'hien-luong' AND prompt = $2", [status, prompt]);
  await touch("approved", kept);
  await touch("archived", hidden);
  assert.equal((await seed()).bankAdded, 208, "mọi câu vào ngân hàng, trừ hai câu thầy cô đã xử lý");
  assert.deepEqual(await approved(), ids.map((id) => (id === "hien-luong" ? 29 : 30)), "chỉ thiếu câu thầy cô đã ẩn");
  const after1 = (await pool.query("SELECT prompt, status, jsonb_array_length(choices) AS n, seed_key FROM questions WHERE kind = 'mcq'")).rows;
  const byPrompt = new Map(after1.map((q) => [q.prompt, q]));
  assert.deepEqual([byPrompt.get(kept).status, byPrompt.get(kept).n], ["approved", 3], "câu thầy cô đã duyệt giữ nguyên lựa chọn");
  assert.deepEqual([byPrompt.get(hidden).status, byPrompt.get(hidden).n], ["archived", 3], "câu thầy cô đã ẩn vẫn ẩn");
  assert.ok(after1.every((q) => q.seed_key), "câu nào cũng có mã, sửa lời rồi nạp lại không sinh câu trùng");
  assert.equal(after1.filter((q) => q.n === 4).length, 208);

  // Cơ sở dữ liệu mới tinh
  await pool.query("TRUNCATE questions, monuments CASCADE");
  assert.equal((await seed()).bankAdded, 210);
  await pool.query(schema); // chạy lại db:init vẫn an toàn
  // Thầy cô sửa lời một câu rồi nạp lại: giữ bản đã sửa, không thêm lại câu cũ
  await pool.query("UPDATE questions SET prompt = 'Câu thầy cô đã sửa?' WHERE seed_key = 'vinh-moc-01'");
  const again = await seed();
  assert.deepEqual([again.bankAdded, again.drafts], [0, 0]);

  // Cơ sở dữ liệu cũ còn câu tự luận đã duyệt: không được tính vào ngân hàng và không bao giờ lọt vào đề
  const essayId = (await pool.query("INSERT INTO questions (monument_id, kind, prompt, status) VALUES ('thanh-co', 'essay', 'Câu tự luận từ bản cũ', 'approved') RETURNING id")).rows[0].id;
  assert.deepEqual(await approved(), ids.map(() => 30));

  // Đề của một di tích: 10 câu khác nhau, đúng di tích, không có đáp án; hai lượt ra đề khác nhau
  const first = (await post("/api/quiz/start", { monumentId: "thanh-co" })).body;
  assert.equal(first.monumentName, "Thành cổ Quảng Trị");
  assert.equal(new Set(first.questions.map((q) => q.id)).size, 10);
  assert.ok(first.questions.every((q) => q.monumentId === "thanh-co" && q.choices.length === 4));
  assert.ok(!/answer|explanation|correct/i.test(JSON.stringify(first)), "đề không được kèm đáp án");
  const unsent = await (await fetch(`${base}/api/quiz/${first.attemptId}`)).json();
  assert.ok(unsent.questions.every((q) => q.answer_index === null && q.explanation === null), "chưa gửi bài thì chưa xem được đáp án");
  const seen = new Set(first.questions.map((q) => q.id));
  for (let i = 0; i < 12; i++) (await post("/api/quiz/start", { monumentId: "thanh-co" })).body.questions.forEach((q) => seen.add(q.id));
  assert.ok(seen.size > 20, `13 đề chỉ gặp ${seen.size} câu khác nhau`);
  assert.ok(!seen.has(essayId), "đề chỉ có trắc nghiệm");

  // Chấm: 7 đúng, 2 sai, 1 bỏ trống = 7 điểm
  const key = new Map((await pool.query("SELECT id, answer_index FROM questions WHERE kind = 'mcq'")).rows.map((q) => [q.id, q.answer_index]));
  const answers = first.questions.map((q, i) => ({ questionId: q.id, choiceIndex: i < 7 ? key.get(q.id) : i < 9 ? (key.get(q.id) + 1) % 4 : null }));
  const done = await post(`/api/quiz/${first.attemptId}/submit`, { answers });
  assert.equal(done.status, 200);
  assert.deepEqual([done.body.score.mcqCorrect, done.body.score.mcqTotal, done.body.score.score10], [7, 10, 7]);
  assert.ok(done.body.questions.every((q) => q.answer_index === key.get(q.id) && q.explanation));
  assert.equal((await post(`/api/quiz/${first.attemptId}/submit`, { answers })).status, 409, "không gửi hai lần");

  // Đề tổng hợp và di tích không có thật
  const mixed = (await post("/api/quiz/start", {})).body;
  assert.equal(mixed.questions.length, 10);
  assert.ok(mixed.questions.every((q) => q.monumentName));
  assert.equal((await post("/api/quiz/start", { monumentId: "khong-co" })).status, 404);

  // Thầy cô xem kết quả theo di tích
  const teacher = (p) => fetch(`${base}/api/teacher${p}`, { headers: { Authorization: "Bearer mat-khau-thu" } }).then((r) => r.json());
  assert.equal((await teacher("/attempts?monument=thanh-co")).attempts.length, 1);
  assert.equal((await teacher("/attempts?monument=vinh-moc")).attempts.length, 0);
});
