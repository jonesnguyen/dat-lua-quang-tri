// Hướng dẫn viên AI chạy trên máy chủ, kiểm thử không cần tệp mô hình: thay bộ máy thật bằng bản giả để kiểm tra
// chọn nguồn AI, câu soạn sẵn, lời nhắc, đoạn trích khi AI bận/chậm/bịa số, hàng chờ, hủy, luồng chat qua API (SSE)
// và soạn câu trắc nghiệm.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config, resolveAiProvider, findLocalModel } from "../server/config.js";
import { ROOT } from "../server/site.js";
import { runLocal, setLocalEngineForTests } from "../server/local-llm.js";
import { chatStream, draftMcqs, reloadKnowledge, AiBusyError } from "../server/ai.js";
import { grounded, focusOf } from "../server/guide.js";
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
beforeEach(() => {
  config.aiProvider = "local";
  reloadKnowledge(); // mỗi bài bắt đầu với bộ nhớ đệm câu trả lời trống
});

/** Gọi chatStream, ghi lại mọi sự kiện phát cho trình duyệt. */
async function ask(message, { history = [], monumentId = null } = {}) {
  const ev = { text: "", sources: [], resets: 0, waits: [] };
  const before = calls.length;
  const r = await chatStream({ history, message, monumentId }, {
    text: (t) => (ev.text += t),
    source: (s) => ev.sources.push(s),
    reset: () => { ev.resets++; ev.text = ""; },
    wait: (n) => ev.waits.push(n),
  });
  return { ...r, ev, aiCalls: calls.length - before, prompt: calls.length > before ? calls.at(-1) : null };
}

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
    assert.equal(resolveAiProvider({ provider: "auto", hasKey: false, localModelPath: missing }), "basic", "chưa tải mô hình: vẫn có chatbot cơ bản");
    assert.equal(resolveAiProvider({ provider: "auto", hasKey: false, localModelPath: "" }), "basic");
    assert.equal(resolveAiProvider({ provider: "local", hasKey: true, localModelPath: gguf }), "local");
    assert.equal(resolveAiProvider({ provider: "claude", hasKey: false, localModelPath: gguf }), "basic");
    assert.equal(resolveAiProvider({ provider: "basic", hasKey: true, localModelPath: gguf }), "basic");
    assert.equal(resolveAiProvider({ provider: "off", hasKey: true, localModelPath: gguf }), "off");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("câu đã soạn sẵn: trả lời ngay, không gọi AI, có liên kết Đọc thêm", async () => {
  const r = await ask("Địa đạo Vịnh Mốc có mấy tầng?");
  assert.equal(r.aiCalls, 0);
  assert.equal(r.model, "soan-san");
  assert.match(r.text, /12–15 m/);
  assert.match(r.text, /\n\nĐọc thêm: \[Địa đạo Vịnh Mốc[^\]]*\]\(#vinh-moc\)$/);
  assert.equal(r.ev.text, r.text);

  // Gõ không dấu, viết tắt kiểu chat vẫn nhận ra.
  assert.equal((await ask("có bn em bé sinh ra ở vịnh mốc z")).model, "soan-san");
  // "Bao lâu" là hỏi thời gian, không nhầm sang câu "bao nhiêu ngày công".
  assert.match((await ask("Đào địa đạo Vịnh Mốc mất bao lâu?")).text, /18\/2\/1966/);
  // Câu nối tiếp không nhắc tên: hiểu theo di tích vừa hỏi.
  const follow = await ask("nằm ở đâu?", { history: [{ role: "user", content: "Kể về Hang Tám Cô" }, { role: "assistant", content: "…" }] });
  assert.match(follow.text, /Km 16\+500/);
});

test("câu mới: AI đọc vài câu văn liên quan, học sinh thấy đoạn tài liệu trong lúc chờ", async () => {
  script = async () => ({ text: "Vì Vĩnh Linh ở vị trí tiền đồn tuyến đầu, bình quân mỗi người dân phải chịu hơn 7 tấn bom đạn." });
  const r = await ask("Vì sao Mỹ ném nhiều bom xuống Vĩnh Linh vậy?");
  assert.equal(r.aiCalls, 1);
  assert.match(r.prompt.system, /Chỉ dùng thông tin trong TÀI LIỆU/);
  assert.match(r.prompt.user, /^TÀI LIỆU:\n\[/);
  assert.match(r.prompt.user, /7 tấn bom đạn/);
  assert.match(r.prompt.user, /CÂU HỎI: Vì sao Mỹ ném nhiều bom xuống Vĩnh Linh vậy\?$/);
  assert.ok(r.prompt.user.length < 2000, "lời nhắc ngắn để máy chủ nhỏ trả lời kịp");
  assert.equal(r.ev.sources.length, 1);
  assert.equal(r.ev.sources[0].id, "vinh-moc");
  assert.match(r.text, /^Vì Vĩnh Linh.*\n\nĐọc thêm: \[Địa đạo Vịnh Mốc[^\]]*\]\(#vinh-moc\)$/s);
  assert.equal(typeof r.model, "string");

  // Bạn khác hỏi y hệt: dùng lại, không chờ AI nữa.
  const again = await ask("vì sao Mỹ ném nhiều bom xuống Vĩnh Linh vậy");
  assert.equal(again.aiCalls, 0);
  assert.equal(again.model, "dung-lai");
  assert.equal(again.text, r.text);
});

test("AI viết ra con số không có trong tài liệu: bỏ, thay bằng câu văn của tài liệu", async () => {
  script = async () => ({ text: "Vì Mỹ ném 999 tấn bom mỗi ngày." });
  const r = await ask("Vì sao Mỹ ném nhiều bom xuống Vĩnh Linh vậy?");
  assert.equal(r.aiCalls, 1);
  assert.equal(r.ev.resets, 1, "báo trình duyệt xóa phần chữ đã hiện");
  assert.equal(r.model, "trich-tai-lieu");
  assert.match(r.text, /^Mình chưa chắc chắn về câu trả lời/);
  assert.match(r.text, /7 tấn bom đạn/);
  assert.doesNotMatch(r.text, /999/);
  assert.equal(r.ev.text, r.text);

  assert.equal(grounded("Đường dài 125 km.", "Đường 20 Quyết Thắng dài 125 km"), true);
  assert.equal(grounded("Đường dài 126 km.", "Đường 20 Quyết Thắng dài 125 km"), false);
  assert.equal(grounded("答案是 125", "125"), false, "lẫn chữ nước ngoài");
});

test("câu ngoài tài liệu: nói rõ là chưa có, không kèm liên kết", async () => {
  script = async () => ({ text: "Tài liệu của triển lãm chưa đề cập điều này." });
  const r = await ask("Ai thiết kế cầu Hiền Lương?");
  assert.match(r.text, /^Tài liệu của triển lãm chưa đề cập điều này\. Bạn có thể hỏi thầy cô/);
  assert.doesNotMatch(r.text, /Đọc thêm/);
});

test("AI quá đông hoặc chưa có mô hình: trả lời ngay bằng đoạn tài liệu", async () => {
  const saved = config.localMaxQueue;
  config.localMaxQueue = 0;
  try {
    const r = await ask("Cầu Hiền Lương bắc qua sông nào?");
    assert.equal(r.aiCalls, 0);
    assert.match(r.text, /^Nhiều bạn đang hỏi cùng lúc/);
    assert.match(r.text, /sông Bến Hải/);
  } finally {
    config.localMaxQueue = saved;
  }

  config.aiProvider = "basic";
  const b = await ask("Cầu Hiền Lương bắc qua sông nào?");
  assert.equal(b.aiCalls, 0);
  assert.match(b.text, /^Tài liệu của triển lãm có đoạn liên quan:\n- /);
  assert.match(b.text, /Đọc thêm: \[Đôi bờ Hiền Lương/);
  const off = await ask("Hôm nay thời tiết thế nào?");
  assert.match(off.text, /^Tài liệu của triển lãm chưa đề cập điều này/);
  assert.equal((await ask("Thành cổ Quảng Trị xây năm nào?")).model, "soan-san", "câu soạn sẵn vẫn dùng được");
});

test("di tích của câu hỏi: tên trong câu, rồi câu vừa hỏi, rồi di tích đang xem", () => {
  assert.equal(focusOf("Thành cổ xây năm nào?", [], "vinh-moc"), "thanh-co");
  assert.equal(focusOf("xây năm nào?", [{ role: "user", content: "kể về thành cổ" }], "vinh-moc"), "thanh-co");
  assert.equal(focusOf("xây năm nào?", [], "vinh-moc"), "vinh-moc");
  assert.equal(focusOf("so sánh Thành cổ và Vịnh Mốc", [], null), null);
});

test("hàng chờ: mỗi lúc một yêu cầu, chat được ưu tiên, hủy khi đang chờ, quá tải thì từ chối", async () => {
  const order = [];
  script = async (p) => { order.push(p.user); await sleep(20); return { text: "ok" }; };
  const waits = [];
  const a = runLocal("draft", { user: "draft-1" });
  const b = runLocal("draft", { user: "draft-2" });
  const c = runLocal("chat", { user: "chat-1" }, { onWait: (n) => waits.push(n) });
  const ac = new AbortController();
  const d = runLocal("chat", { user: "chat-2" }, { signal: ac.signal });
  ac.abort();
  await assert.rejects(d, { name: "AbortError" });
  await Promise.all([a, b, c]);
  assert.deepEqual(order, ["draft-1", "chat-1", "draft-2"]);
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

/** Gửi câu hỏi qua API như trình duyệt, đọc hết luồng SSE. */
async function post(message, extra = {}) {
  const sessionId = `test_route_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, sessionId, history: [], ...extra }),
  });
  const body = await res.text();
  const events = res.ok ? body.split("\n\n").filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, ""))) : [];
  return { res, events, sessionId, text: events.filter((e) => e.t).map((e) => e.t).join("") };
}

test("API /api/chat: phát SSE (đoạn tài liệu, chữ, kết thúc) và ghi nhật ký", async () => {
  script = async () => ({ text: "Cầu Hiền Lương bắc qua sông Bến Hải." });
  const r = await post("Cầu Hiền Lương có tên từ đâu mà ra?", { monumentId: "hien-luong" });
  assert.equal(r.res.status, 200);
  assert.match(r.res.headers.get("content-type"), /text\/event-stream/);
  assert.equal(r.res.headers.get("content-encoding"), null, "luồng chat không nén để chữ hiện ngay");
  assert.ok(r.events.some((e) => e.src?.id === "hien-luong"));
  assert.match(r.text, /^Cầu Hiền Lương bắc qua sông Bến Hải\.\n\nĐọc thêm: /);
  assert.deepEqual(r.events.at(-1), { done: true });
  assert.match(calls.at(-1).user, /\(Học sinh đang xem: Đôi bờ Hiền Lương – Bến Hải\)/);

  const prepared = await post("Thành cổ Quảng Trị xây năm nào?");
  assert.match(prepared.text, /1809/);

  let rows = [];
  for (let i = 0; i < 20 && rows.length < 2; i++) {
    await sleep(50);
    rows = (await pool.query("SELECT model, status FROM chat_logs WHERE session_id = ANY($1)", [[r.sessionId, prepared.sessionId]])).rows;
  }
  await pool.query("DELETE FROM chat_logs WHERE session_id = ANY($1)", [[r.sessionId, prepared.sessionId]]);
  assert.deepEqual(rows.map((x) => x.status), ["ok", "ok"]);
  assert.ok(rows.some((x) => x.model === "soan-san"));

  const bad = await post("");
  assert.equal(bad.res.status, 400);
});
