// Hướng dẫn viên AI dùng Claude API. Không gọi Claude thật, không cần khóa: một máy chủ giả trên máy này đóng vai Claude API
// để kiểm tra lời nhắc gửi đi, chữ hiện dần, dùng lại câu trả lời, giới hạn mỗi ngày và lúc Claude lỗi thì học sinh vẫn có câu trả lời.
import "dotenv/config";
import { test, after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import pg from "pg";
import { ROOT } from "../server/site.js";

// ---------- Claude API giả ----------
const requests = []; // thân các yêu cầu /v1/messages nhận được
let reply = { text: "" }; // { text, stop, status, error, midError, hang, output }
const fake = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const fail = (status, type, message, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(JSON.stringify({ type: "error", error: { type, message } }));
  };
  if (req.headers.authorization !== "Bearer khoa-thu") return fail(401, "authentication_error", "invalid API key");
  if (req.url.startsWith("/v1/models/")) {
    const id = decodeURIComponent(req.url.split("/").pop());
    if (!id.startsWith("claude-")) return fail(404, "not_found_error", `model: ${id}`);
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ type: "model", id, display_name: "Claude Thử", created_at: "2026-01-01T00:00:00Z" }));
  }
  const ask = JSON.parse(body);
  requests.push({ ...ask, beta: req.headers["anthropic-beta"] ?? "" });
  const r = typeof reply === "function" ? reply(ask) : reply;
  if (r.hang) return; // không trả lời gì cho tới khi bên gọi bỏ cuộc
  if (r.status) return fail(r.status, r.error, r.message ?? r.error, { "x-should-retry": "false" });
  const usage = { input_tokens: 30, cache_creation_input_tokens: 0, cache_read_input_tokens: 12000, output_tokens: 1 };
  const message = { id: "msg_1", type: "message", role: "assistant", model: ask.model, content: [], stop_reason: null, stop_sequence: null, usage };
  if (!ask.stream) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ...message, content: [{ type: "text", text: r.text }], stop_reason: "end_turn" }));
  }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send("message_start", { message });
  send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  for (const text of r.text.match(/[\s\S]{1,12}/g) ?? []) send("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
  if (r.midError) {
    send("error", { error: { type: "overloaded_error", message: "Overloaded" } });
    return res.end();
  }
  send("content_block_stop", { index: 0 });
  send("message_delta", { delta: { stop_reason: r.stop ?? "end_turn", stop_sequence: null }, usage: { output_tokens: 40 } });
  send("message_stop", {});
  res.end();
});
await new Promise((r) => fake.listen(0, "127.0.0.1", r));
Object.assign(process.env, {
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${fake.address().port}`, ANTHROPIC_API_KEY: "khoa-thu", ANTHROPIC_AUTH_TOKEN: "",
  AI_PROVIDER: "auto", CLAUDE_MODEL: "claude-opus-5-5", CLAUDE_DAILY_LIMIT: "500", CLAUDE_TIMEOUT_SECONDS: "25", TEACHER_PASSWORD: "mat-khau-thu",
});

// ---------- Cơ sở dữ liệu tạm: nhật ký chat dùng để đếm số câu trong ngày ----------
const url = new URL(process.env.DATABASE_URL || "postgres://datlua:datlua@localhost:5432/datlua");
const dbName = `datlua_test_claude_${process.pid}`;
const admin = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 3000 });
let skip = false;
if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
  skip = "DATABASE_URL không phải máy cục bộ";
} else {
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    url.pathname = `/${dbName}`;
    Object.assign(process.env, { DATABASE_URL: url.href, DATABASE_SSL: "false" });
  } catch (err) {
    skip = `không dùng được PostgreSQL (${err.code || err.message})`;
  }
}

const { config } = await import("../server/config.js");
const { pool } = await import("../server/db.js");
const { chatStream, draftMcqs, reloadKnowledge, preloadAi, aiInfo, AiUnavailableError } = await import("../server/ai.js");
const { checkClaude, claudeWorked, claudeToday, explainClaudeError } = await import("../server/claude.js");
const { createApp } = await import("../server/index.js");

const logs = [];
const realError = console.error;
before(async () => {
  console.error = (...a) => logs.push(a.join(" ")); // các lỗi dưới đây là cố ý, đừng in ra lẫn với kết quả kiểm thử
  if (!skip) await pool.query(fs.readFileSync(path.join(ROOT, "db", "schema.sql"), "utf8"));
});
after(async () => {
  console.error = realError;
  fake.closeAllConnections();
  fake.close();
  await pool.end();
  if (!skip) await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end().catch(() => {});
});
beforeEach(() => {
  reply = { text: "" };
  requests.length = 0;
  logs.length = 0;
  claudeWorked(); // bỏ trạng thái lỗi, tạm ngừng của bài trước
  reloadKnowledge(); // và các câu trả lời đã nhớ
});

/** Gọi chatStream như trình duyệt: chữ hiện dần, có lệnh xóa thì bỏ phần đã hiện. */
async function ask(message, { history = [], monumentId = null, monumentName, signal } = {}) {
  const ev = { text: "", pieces: 0, resets: 0 };
  const r = await chatStream({ history, message, monumentId, monumentName }, {
    text: (t) => { ev.text += t; ev.pieces++; },
    reset: () => { ev.text = ""; ev.resets++; },
  }, signal);
  assert.equal(ev.text, r.text, "chữ học sinh thấy phải đúng là câu trả lời ghi lại");
  return { ...r, ev };
}

const ANSWER = "Thành cổ trải qua **81 ngày đêm** năm 1972.\n\nĐọc thêm: [Thành cổ Quảng Trị](#thanh-co)";

test("có khóa thì ưu tiên Claude: gửi kèm toàn bộ tài liệu (có đệm), chữ hiện dần", { skip }, async () => {
  assert.equal(config.aiProvider, "claude", "AI_PROVIDER=auto và có khóa");
  reply = { text: ANSWER };
  // Câu này có trong bộ soạn sẵn, vẫn để Claude trả lời.
  const r = await ask("Thành cổ Quảng Trị xây năm nào?", { monumentId: "thanh-co", monumentName: "Thành cổ Quảng Trị" });
  assert.equal(r.text, ANSWER);
  assert.equal(r.model, "claude-opus-5-5");
  assert.ok(r.ev.pieces > 3, "phát từng mẩu chữ");
  assert.equal(r.usage.cache_read_input_tokens, 12000);

  const [q] = requests;
  assert.equal(q.model, "claude-opus-5-5");
  assert.equal(q.output_config.effort, "low");
  assert.deepEqual(q.system[0].cache_control, { type: "ephemeral" });
  for (const id of ["thanh-co", "vinh-moc", "hien-luong", "hang-tam", "ben-pha-gianh", "trung-thuan", "duong-truong-son"]) {
    assert.ok(q.system[0].text.includes(`[#${id}]`), `thiếu mục ${id}`);
  }
  assert.match(q.system[0].text, /Chỉ trả lời dựa trên TÀI LIỆU/);
  assert.match(q.system[0].text, /bảo vệ trẻ em 111/);
  assert.deepEqual(q.messages, [{ role: "user", content: "(Mình đang xem mục: Thành cổ Quảng Trị)\nThành cổ Quảng Trị xây năm nào?" }]);
  assert.equal(q.fallbacks, "default");
  assert.match(q.beta, /server-side-fallback/);
});

test("Haiku dùng đường gọi thường, không gửi tham số dự phòng mà mô hình này không có", { skip }, async () => {
  config.model = "claude-haiku-5-5";
  try {
    reply = { text: ANSWER };
    assert.equal((await ask("Kể về 81 ngày đêm")).model, "claude-haiku-5-5");
    assert.equal(requests[0].fallbacks, undefined);
    assert.doesNotMatch(requests[0].beta, /fallback/);
  } finally {
    config.model = "claude-opus-5-5";
  }
});

test("câu mở đầu đã có bạn hỏi thì dùng lại, không trả tiền lần nữa; câu nối tiếp luôn hỏi Claude", { skip }, async () => {
  reply = { text: ANSWER };
  await ask("81 ngày đêm là gì?", { monumentId: "thanh-co" });
  const again = await ask("81 ngày đêm là gì", { monumentId: "thanh-co" });
  assert.equal(again.model, "dung-lai");
  assert.equal(again.text, ANSWER);
  assert.equal(requests.length, 1);

  await ask("81 ngày đêm là gì?", { monumentId: "vinh-moc" });
  assert.equal(requests.length, 2, "đang xem di tích khác thì là câu khác");
  const history = [{ role: "user", content: "Kể về Vịnh Mốc" }, { role: "assistant", content: "…" }];
  await ask("81 ngày đêm là gì?", { monumentId: "thanh-co", history });
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[2].messages.slice(0, 2), history);
});

test("khóa sai, hết tiền: học sinh vẫn có câu trả lời, người quản trị thấy lý do, một lúc sau mới gọi lại", { skip }, async () => {
  reply = { status: 401, error: "authentication_error" };
  const r = await ask("Cầu Hiền Lương bắc qua sông nào?");
  assert.equal(r.model, "trich-tai-lieu");
  assert.match(r.text, /^Tài liệu của triển lãm có đoạn liên quan:/);
  assert.match(r.text, /sông Bến Hải/);
  assert.equal(aiInfo().state, "error");
  assert.match(aiInfo().problem, /khóa API không đúng/);
  assert.match(logs.join("\n"), /khóa API không đúng/);
  assert.doesNotMatch(logs.join("\n"), /khoa-thu/, "không ghi khóa vào nhật ký");

  assert.equal((await ask("Địa đạo Vịnh Mốc có mấy tầng?")).model, "soan-san", "câu soạn sẵn vẫn dùng được");
  assert.equal(requests.length, 1, "đang tạm ngừng thì không gọi Claude nữa");

  claudeWorked();
  reply = { status: 400, error: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." };
  await ask("Cầu Hiền Lương bắc qua sông nào?");
  assert.match(aiInfo().problem, /hết tiền/);
  await ask("Cầu Hiền Lương bắc qua sông nào?");
  assert.equal(requests.length, 2);
});

test("một câu hỏi làm Claude báo lỗi thì chỉ câu đó bị, bạn khác vẫn được Claude trả lời", { skip }, async () => {
  reply = { status: 400, error: "invalid_request_error", message: "messages: lỗi gì đó" };
  assert.equal((await ask("Cầu Hiền Lương bắc qua sông nào?")).model, "trich-tai-lieu");
  reply = { text: ANSWER };
  assert.equal((await ask("81 ngày đêm là gì?")).model, "claude-opus-5-5");
});

test("Claude quá tải hoặc lỗi giữa chừng: xóa phần đã hiện, trả lời bằng tài liệu, câu sau lại hỏi Claude", { skip }, async () => {
  reply = { status: 529, error: "overloaded_error" };
  assert.match((await ask("Cầu Hiền Lương bắc qua sông nào?")).text, /^Nhiều bạn đang hỏi cùng lúc/);

  reply = { text: "Cầu Hiền Lương bắc qua", midError: true };
  const r = await ask("Cầu Hiền Lương bắc qua sông nào?");
  assert.equal(r.ev.resets, 1);
  assert.match(r.text, /^Nhiều bạn đang hỏi cùng lúc/);

  reply = { text: "Cầu bắc qua sông Bến Hải." };
  assert.equal((await ask("Cầu Hiền Lương bắc qua sông nào?")).model, "claude-opus-5-5");
  assert.equal(aiInfo().state, "ready");
  assert.equal(aiInfo().problem, "");
});

test("Claude im lặng quá lâu hoặc không viết ra chữ nào: không để học sinh chờ mãi", { skip }, async () => {
  const saved = config.claudeTimeoutMs;
  config.claudeTimeoutMs = 200;
  try {
    reply = { hang: true };
    assert.match((await ask("Cầu Hiền Lương bắc qua sông nào?")).text, /^Mình chưa soạn kịp câu trả lời/);
  } finally {
    config.claudeTimeoutMs = saved;
  }
  reply = { text: "", stop: "max_tokens" };
  assert.equal((await ask("Cầu Hiền Lương bắc qua sông nào?")).model, "trich-tai-lieu");
});

test("học sinh đóng trang: dừng hẳn, không tính là Claude lỗi", { skip }, async () => {
  reply = { hang: true };
  const ac = new AbortController();
  const waiting = ask("Cầu Hiền Lương bắc qua sông nào?", { signal: ac.signal });
  setTimeout(() => ac.abort(), 50);
  await assert.rejects(waiting);
  assert.equal(aiInfo().state, "ready");
});

test("Claude từ chối: báo cho route biết, không nhớ để dùng lại", { skip }, async () => {
  reply = { text: "", stop: "refusal" };
  assert.equal((await ask("câu không phù hợp")).refused, true);
  await ask("câu không phù hợp");
  assert.equal(requests.length, 2);
});

test("lời giải thích lỗi cho người quản trị", () => {
  const say = (status, message = "", type) => explainClaudeError(Object.assign(new Error(message), { status, type }));
  assert.match(say(402), /hết tiền/);
  assert.match(say(400, "You have reached your specified API usage limits."), /hạn mức chi tiêu/);
  assert.match(say(429, "You have reached your API usage limits: ..."), /hạn mức chi tiêu/);
  assert.match(say(429), /hỏi nhanh hơn/);
  assert.match(say(404), /CLAUDE_MODEL/);
  assert.match(say(undefined, "Overloaded", "overloaded_error"), /quá tải/);
  assert.equal(say(400, "400 lỗi lạ"), "400 lỗi lạ");
});

test("khởi động: thử kết nối bằng lệnh hỏi thông tin mô hình, không tốn tiền", { skip }, async () => {
  const realLog = console.log;
  const out = [];
  console.log = (...a) => out.push(a.join(" "));
  try {
    await checkClaude();
    assert.match(out.join("\n"), /Claude: đã kết nối, mô hình Claude Thử/);
    assert.equal(requests.length, 0);
    config.model = "khong-co";
    await checkClaude();
    assert.match(aiInfo().problem, /không có mô hình "khong-co"/);
  } finally {
    config.model = "claude-opus-5-5";
    console.log = realLog;
  }
  assert.equal(typeof preloadAi, "function");
});

test("soạn câu trắc nghiệm: nhận bản nháp từ Claude; Claude lỗi thì thầy cô thấy lý do", { skip }, async () => {
  const questions = [{ prompt: "Địa đạo Vịnh Mốc có mấy tầng?", choices: ["1", "2", "3", "4"], answer_index: 2, explanation: "Xem [Vịnh Mốc](#vinh-moc)." }];
  reply = { text: JSON.stringify({ questions }) };
  const monument = { id: "vinh-moc", name: "Địa đạo Vịnh Mốc" };
  assert.deepEqual(await draftMcqs({ monument, count: 1 }), questions);
  reply = { status: 401, error: "authentication_error" };
  await assert.rejects(draftMcqs({ monument, count: 1 }), (err) => err instanceof AiUnavailableError && /khóa API không đúng/.test(err.message));
});

test("qua API: ghi nhật ký, đếm số câu trong ngày, hết lượt thì thôi gọi Claude; trang giáo viên thấy tình trạng", { skip }, async () => {
  const server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = async (message, extra = {}) => {
    const res = await fetch(`${base}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, sessionId: "may-thu-12345", history: [], ...extra }),
    });
    const events = (await res.text()).split("\n\n").filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, "")));
    return events.filter((e) => e.t).map((e) => e.t).join("");
  };
  /** Nhật ký ghi sau khi đã trả lời xong: đợi đủ dòng. */
  const rows = async (n) => {
    for (let i = 0; i < 40; i++) {
      const r = await pool.query("SELECT model, status, input_tokens, output_tokens, cache_read_tokens FROM chat_logs ORDER BY id");
      if (r.rows.length >= n) return r.rows;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error("nhật ký không đủ dòng");
  };
  const overview = async () => (await fetch(`${base}/teacher/overview`, { headers: { Authorization: "Bearer mat-khau-thu" } })).json();
  const saved = config.claudeDailyLimit;
  try {
    // Câu của hôm qua không tính vào hôm nay.
    await pool.query("INSERT INTO chat_logs (session_id, question, model, created_at) VALUES ('may-cu-12345', 'hôm qua', 'claude-opus-5-5', now() - interval '25 hours')");
    config.claudeDailyLimit = 1;
    reply = { text: ANSWER };
    assert.equal(await post("81 ngày đêm là gì?"), ANSWER);
    const [, first] = await rows(2);
    assert.deepEqual(first, { model: "claude-opus-5-5", status: "ok", input_tokens: 30, output_tokens: 40, cache_read_tokens: 12000 });
    assert.equal(await claudeToday(), 1);

    assert.match(await post("Cầu Hiền Lương bắc qua sông nào?"), /^Tài liệu của triển lãm có đoạn liên quan:/, "hết lượt trong ngày");
    assert.equal(requests.length, 1);
    assert.equal(await post("81 ngày đêm là gì?"), ANSWER, "câu đã có thì vẫn dùng lại được");

    const o = await overview();
    assert.deepEqual([o.aiProvider, o.aiState, o.claude, o.claudeKeyUnused], ["claude", "ready", { problem: "", today: 1, dailyLimit: 1 }, false]);

    config.claudeDailyLimit = 0;
    // Lịch sử quá dài bị cắt trước khi gửi, cắt trúng giữa biểu tượng cảm xúc cũng không để lại nửa ký tự.
    await post("còn gì\0 nữa không?", { history: [{ role: "user", content: "kể đi" }, { role: "assistant", content: `${"x".repeat(1999)}😀${"y".repeat(7000)}` }] });
    assert.equal(requests.length, 2, "0 là không giới hạn");
    assert.deepEqual(requests[1].messages.map((m) => m.content), ["kể đi", `${"x".repeat(1999)}\ufffd`, "còn gì nữa không?"]);
    assert.equal((await rows(5)).at(-1).model, "claude-opus-5-5", "câu có ký tự lạ vẫn ghi được nhật ký, vẫn tính vào giới hạn ngày");

    // Không đếm được (cơ sở dữ liệu trục trặc) thì không tiêu tiền, học sinh vẫn có câu trả lời.
    config.claudeDailyLimit = 100;
    await pool.query("ALTER TABLE chat_logs RENAME TO chat_logs_tam");
    assert.match(await post("Cầu Hiền Lương bắc qua sông nào?"), /sông Bến Hải/);
    assert.equal(requests.length, 2);
    await pool.query("ALTER TABLE chat_logs_tam RENAME TO chat_logs");

    reply = { status: 401, error: "authentication_error" };
    await post("Đường 20 Quyết Thắng dài bao nhiêu?");
    assert.match((await overview()).claude.problem, /khóa API không đúng/);
    const health = await (await fetch(`${base}/health`)).json();
    assert.deepEqual([health.provider, health.aiState], ["claude", "error"]);
    assert.doesNotMatch(JSON.stringify(health), /khóa API|khoa-thu/, "lý do lỗi không lộ ra ngoài");

    config.aiProvider = "local";
    assert.equal((await overview()).claudeKeyUnused, true, "có khóa mà chọn nguồn khác thì nhắc");
  } finally {
    config.claudeDailyLimit = saved;
    config.aiProvider = "claude";
    server.close();
  }
});
