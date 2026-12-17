// AI ngoại tuyến, kiểm thử không cần tệp mô hình: thay bộ máy thật bằng bản giả để kiểm tra chọn nguồn AI, lời nhắc,
// hàng chờ, hủy, luồng chat qua API (SSE), chấm muộn khi nộp bài và soạn câu trắc nghiệm.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config, resolveAiProvider, findLocalModel } from "../server/config.js";
import { ROOT } from "../server/site.js";
import { runLocal, setLocalEngineForTests } from "../server/local-llm.js";
import { chatStream, gradeEssay, draftMcqs, AiBusyError } from "../server/ai.js";
import { createApp } from "../server/index.js";
import { pool } from "../server/db.js";

config.aiProvider = "local";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Bộ máy giả: trả lời theo kịch bản của từng bài kiểm thử, phát chữ từng mẩu như mô hình thật.
let script = async () => ({ text: "" });
const calls = [];
setLocalEngineForTests({
  device: "test",
  async generate(p) {
    calls.push(p);
    const out = await script(p);
    for (const piece of out.text.match(/[\s\S]{1,8}/g) ?? []) {
      if (p.signal?.aborted) break;
      p.onText?.(piece);
    }
    return { usage: { input_tokens: 10, output_tokens: 5 }, ...out };
  },
});

const server = createApp().listen(0);
const base = `http://localhost:${server.address().port}`;
after(() => { server.close(); pool.end(); });

test("chọn nguồn AI theo AI_PROVIDER, khóa API và tệp mô hình", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlqt-"));
  try {
    const gguf = path.join(dir, "b-model.gguf");
    fs.writeFileSync(gguf, "");
    fs.writeFileSync(path.join(dir, "a-model.gguf"), "");
    fs.writeFileSync(path.join(dir, "ghi-chu.txt"), "");
    assert.equal(findLocalModel({}, dir), path.join(dir, "a-model.gguf"), "lấy tệp .gguf đầu tiên theo tên");
    assert.equal(findLocalModel({}, path.join(dir, "khong-co")), "");
    assert.equal(findLocalModel({ LOCAL_MODEL_PATH: "models/x.gguf" }, dir), path.resolve(ROOT, "models/x.gguf"));

    const missing = path.join(dir, "khong-co.gguf");
    assert.equal(resolveAiProvider({ provider: undefined, hasKey: true, localModelPath: gguf }), "claude");
    assert.equal(resolveAiProvider({ provider: "auto", hasKey: false, localModelPath: gguf }), "local");
    assert.equal(resolveAiProvider({ provider: "auto", hasKey: false, localModelPath: missing }), "off");
    assert.equal(resolveAiProvider({ provider: "auto", hasKey: false, localModelPath: "" }), "off");
    assert.equal(resolveAiProvider({ provider: "local", hasKey: true, localModelPath: gguf }), "local");
    assert.equal(resolveAiProvider({ provider: "claude", hasKey: false, localModelPath: gguf }), "off");
    assert.equal(resolveAiProvider({ provider: "off", hasKey: true, localModelPath: gguf }), "off");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("chat: gửi đoạn trích đúng mục, phát chữ dần, tự thêm liên kết Đọc thêm khi mô hình quên", async () => {
  script = async () => ({ text: "Địa đạo Vịnh Mốc có 3 tầng." });
  let streamed = "";
  const r = await chatStream({ history: [], message: "Địa đạo Vịnh Mốc có mấy tầng?" }, (t) => (streamed += t));
  const p = calls.at(-1);
  assert.match(p.system, /Hướng dẫn viên Đất lửa/);
  assert.match(p.system, /\(#vinh-moc\)/, "lời nhắc liệt kê các mục để AI dẫn liên kết");
  assert.match(p.user, /^ĐOẠN TRÍCH TÀI LIỆU:\n/);
  assert.match(p.user, /\[#vinh-moc\]/);
  assert.match(p.user, /Câu hỏi: Địa đạo Vịnh Mốc có mấy tầng\?$/);
  assert.equal(streamed, r.text);
  assert.match(r.text, /\n\nĐọc thêm: \[Địa đạo Vịnh Mốc[^\]]*\]\(#vinh-moc\)$/);
  assert.equal(typeof r.model, "string", "tên mô hình để ghi nhật ký");
});

test("chat: không thêm liên kết cho câu ngoài chủ đề hoặc khi đã có; chỉ giữ 2 lượt gần nhất", async () => {
  script = async () => ({ text: "Mình chỉ trả lời về lịch sử Quảng Trị thôi nhé." });
  let r = await chatStream({ history: [], message: "Cho mình công thức nấu phở" }, () => {});
  assert.doesNotMatch(r.text, /Đọc thêm/);

  script = async () => ({ text: "Có 3 tầng.\n\nĐọc thêm: [Địa đạo](#vinh-moc)" });
  const long = "x".repeat(2000);
  const history = [1, 2, 3].flatMap((i) => [{ role: "user", content: `Câu ${i}` }, { role: "assistant", content: long }]);
  r = await chatStream({ history, message: "Còn tầng sâu nhất?", monumentName: "Địa đạo Vịnh Mốc", monumentId: "vinh-moc" }, () => {});
  assert.equal(r.text.match(/Đọc thêm/g).length, 1);
  const p = calls.at(-1);
  assert.equal(p.history.length, 4);
  assert.equal(p.history[0].content, "Câu 2");
  assert.ok(p.history.every((h) => h.content.length <= 700));
  assert.match(p.user, /\(Em đang xem mục: Địa đạo Vịnh Mốc\)\nCâu hỏi: Còn tầng sâu nhất\?/);
});

test("hàng chờ: mỗi lúc một yêu cầu, chat được ưu tiên, hủy khi đang chờ, quá tải thì từ chối", async () => {
  const order = [];
  script = async (p) => { order.push(p.user); await sleep(20); return { text: "ok" }; };
  const waits = [];
  const a = runLocal("grade", { user: "grade-1" });
  const b = runLocal("grade", { user: "grade-2" });
  const c = runLocal("chat", { user: "chat-1" }, { onWait: (n) => waits.push(n) });
  const ac = new AbortController();
  const d = runLocal("chat", { user: "chat-2" }, { signal: ac.signal });
  ac.abort();
  await assert.rejects(d, { name: "AbortError" });
  await Promise.all([a, b, c]);
  assert.deepEqual(order, ["grade-1", "chat-1", "grade-2"]);
  assert.deepEqual(waits, [1], "báo học sinh còn 1 yêu cầu đứng trước");

  const saved = config.localMaxQueue;
  config.localMaxQueue = 1;
  try {
    const x = runLocal("chat", { user: "x" }); // chạy ngay
    const y = runLocal("chat", { user: "y" }); // xếp hàng
    await assert.rejects(runLocal("chat", { user: "z" }), AiBusyError);
    await Promise.all([x, y]);
  } finally {
    config.localMaxQueue = saved;
  }
});

test("chấm tự luận: ép JSON theo thang (nhận xét trước), kẹp điểm, đổi mốc trơ trọi thành liên kết", async () => {
  script = async (p) => {
    assert.deepEqual(Object.keys(p.schema.properties), ["nhan_xet", "trong_tam", "chinh_xac", "giai_thich", "dien_dat"]);
    assert.match(p.user, /<bai_lam>\nBài của em\n<\/bai_lam>$/);
    return { text: "{}", parsed: { nhan_xet: "Em đọc lại mục [vinh-moc] nhé.", trong_tam: 2, chinh_xac: 1, giai_thich: 0, dien_dat: 2 } };
  };
  const g = await gradeEssay({ prompt: "Địa đạo Vịnh Mốc có mấy tầng?", referenceAnswer: null, essay: "Bài của em" });
  assert.deepEqual(g.scores, { trong_tam: 2, chinh_xac: 1, giai_thich: 0, dien_dat: 2 });
  assert.equal(g.total, 5);
  assert.match(g.feedback, /\[Địa đạo Vịnh Mốc[^\]]*\]\(#vinh-moc\)/);
});

test("soạn trắc nghiệm: dùng tài liệu của di tích, đảo lựa chọn nhưng giữ đúng đáp án", async () => {
  script = async (p) => {
    assert.equal(p.schema.properties.questions.minItems, 2);
    assert.match(p.user, /\[#vinh-moc\]/);
    return {
      text: "{}",
      parsed: {
        questions: [
          { prompt: "Địa đạo có mấy tầng?", choices: ["3 tầng", "2 tầng", "4 tầng", "5 tầng"], answer_index: 0, explanation: "Xem [#vinh-moc]." },
          { prompt: "Câu có phương án gộp?", choices: ["A", "B", "C", "Tất cả các đáp án trên"], answer_index: 3, explanation: "" },
        ],
      },
    };
  };
  const qs = await draftMcqs({ monument: { id: "vinh-moc", name: "Địa đạo Vịnh Mốc" }, count: 2 });
  assert.equal(qs.length, 2);
  assert.equal(qs[0].choices[qs[0].answer_index], "3 tầng");
  assert.deepEqual([...qs[0].choices].sort(), ["2 tầng", "3 tầng", "4 tầng", "5 tầng"]);
  assert.match(qs[0].explanation, /\]\(#vinh-moc\)/);
  assert.deepEqual(qs[1].choices, ["A", "B", "C", "Tất cả các đáp án trên"], "không đảo khi có phương án gộp");
  assert.equal(qs[1].answer_index, 3);
});

test("API /api/chat phát SSE từ AI ngoại tuyến và ghi nhật ký", async () => {
  script = async () => ({ text: "Thành cổ được xây năm 1809.\n\nĐọc thêm: [Thành cổ Quảng Trị](#thanh-co)" });
  const sessionId = `test_route_${Date.now()}`;
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Thành cổ Quảng Trị xây năm nào?", sessionId, monumentId: "thanh-co", history: [] }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  const events = (await res.text()).split("\n\n").filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, "")));
  assert.equal(events.filter((e) => e.t).map((e) => e.t).join(""), "Thành cổ được xây năm 1809.\n\nĐọc thêm: [Thành cổ Quảng Trị](#thanh-co)");
  assert.deepEqual(events.at(-1), { done: true });
  assert.match(calls.at(-1).user, /\(Em đang xem mục: Thành cổ Quảng Trị\)/);

  let row;
  for (let i = 0; i < 20 && !row; i++) {
    await sleep(50);
    row = (await pool.query("SELECT status, model, output_tokens FROM chat_logs WHERE session_id = $1", [sessionId])).rows[0];
  }
  await pool.query("DELETE FROM chat_logs WHERE session_id = $1", [sessionId]);
  assert.equal(row?.status, "ok");
  assert.equal(row.output_tokens, 5);
});

test("nộp bài: AI chấm quá thời gian chờ thì trả kết quả trước, chấm xong tự ghi điểm", async () => {
  const saved = { gradeWaitMs: config.gradeWaitMs, quizEssayCount: config.quizEssayCount };
  Object.assign(config, { gradeWaitMs: 50, quizEssayCount: 2 }); // mặc định đề chỉ có trắc nghiệm
  // AI chỉ chấm xong sau khi bài kiểm thử đã xem kết quả lúc nộp, nên máy chạy nhanh hay chậm đều như nhau.
  let finishGrading;
  const graded = new Promise((resolve) => { finishGrading = resolve; });
  script = async () => {
    await graded;
    return { text: "{}", parsed: { nhan_xet: "Bài làm tốt.", trong_tam: 2, chinh_xac: 2, giai_thich: 1, dien_dat: 1 } };
  };
  const post = (p, body) => fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const quiz = await post("/api/quiz/start", { monumentId: "vinh-moc" });
  try {
    const essays = quiz.questions.filter((q) => q.kind === "essay");
    assert.ok(essays.length >= 1);
    const answers = quiz.questions.map((q) => (q.kind === "mcq" ? { questionId: q.id, choiceIndex: 0 } : { questionId: q.id, essayText: "Bài làm thử." }));
    let r = await post(`/api/quiz/${quiz.attemptId}/submit`, { answers });
    assert.equal(r.aiGrading, true);
    assert.ok(r.questions.filter((q) => q.kind === "essay").every((q) => q.grading_status === "pending"));
    assert.equal(r.score.score10, null);
    finishGrading();
    for (let i = 0; i < 600 && r.aiGrading; i++) {
      await sleep(10);
      r = await fetch(`${base}/api/quiz/${quiz.attemptId}`).then((x) => x.json());
    }
    assert.equal(r.aiGrading, false);
    for (const q of r.questions.filter((x) => x.kind === "essay")) {
      assert.equal(q.grading_status, "ai");
      assert.equal(q.ai_total, 6);
      assert.equal(q.ai_feedback, "Bài làm tốt.");
    }
    assert.notEqual(r.score.score10, null);
  } finally {
    finishGrading();
    Object.assign(config, saved);
    await pool.query("DELETE FROM attempts WHERE id = $1", [quiz.attemptId]);
  }
});
