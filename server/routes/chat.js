import { Router } from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query } from "../db.js";
import { chatStream, aiInfo, AiUnavailableError, AiBusyError } from "../ai.js";

export const chatRouter = Router();

const windowMs = 10 * 60 * 1000;
const tooFast = { error: "Bạn hỏi hơi nhanh rồi. Hãy đọc lại mục liên quan và thử lại sau vài phút nhé." };
const validSession = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id);
// Cả lớp thường ra mạng bằng chung một địa chỉ IP, nên đếm theo từng học sinh (mã phiên của trình duyệt).
// Mã phiên do trình duyệt tự đặt nên vẫn cần thêm một giới hạn rộng theo IP để chặn kẻ phá.
const limiters = [
  rateLimit({ windowMs, limit: config.chatLimitPerIp, standardHeaders: "draft-8", legacyHeaders: false, message: tooFast }),
  rateLimit({
    windowMs,
    limit: config.chatLimitPer10Min,
    standardHeaders: false,
    legacyHeaders: false,
    message: tooFast,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${validSession(req.body?.sessionId) ? req.body.sessionId : ""}`,
  }),
];

// Bỏ ký tự mà PostgreSQL hoặc Claude API không nhận (ký tự rỗng, nửa biểu tượng cảm xúc): một câu như thế mà không ghi được
// nhật ký thì cũng không tính vào CLAUDE_DAILY_LIMIT.
const tidy = (s) => s.toWellFormed().replaceAll("\0", "").trim();

const ChatBody = z.object({
  message: z.string().transform(tidy).pipe(z.string().min(1).max(500)),
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  monumentId: z.string().max(40).optional().nullable(),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(16000),
  })).max(12).default([]),
});

function cleanHistory(history) {
  // Bắt đầu bằng user, xen kẽ user/assistant, tối đa 6 lượt gần nhất. Cắt bớt câu quá dài: Claude tính tiền theo độ dài gửi đi.
  const out = [];
  for (const h of history.slice(-12)) {
    const content = tidy(h.content.slice(0, h.role === "user" ? 500 : 2000));
    if (!content) continue;
    if (out.length === 0 && h.role !== "user") continue;
    if (out.length && out.at(-1).role === h.role) out.pop();
    out.push({ role: h.role, content });
  }
  if (out.length && out.at(-1).role === "user") out.pop();
  return out;
}

chatRouter.post("/chat", limiters, async (req, res) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Câu hỏi không hợp lệ (tối đa 500 ký tự)." });
  const { message, sessionId, monumentId, history } = parsed.data;
  if (!config.chatEnabled) return res.status(503).json({ error: "Chatbot chưa được bật trên máy chủ." });

  let monument = null;
  if (monumentId) {
    const r = await query("SELECT id, name FROM monuments WHERE id = $1", [monumentId]);
    monument = r.rows[0] ?? null;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const send = (obj) => {
    if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };
  // Học sinh đóng khung chat hoặc rời trang: dừng sinh câu trả lời, nhường lượt cho bạn khác.
  const abort = new AbortController();
  // Lúc chờ AI có thể im lặng lâu: gửi nhịp đều để nginx/Apache và mạng trường không ngắt kết nối.
  const beat = setInterval(() => send({ ping: 1 }), 15000);
  res.on("close", () => {
    clearInterval(beat);
    if (!res.writableEnded) abort.abort();
  });

  let status = "ok";
  let result = null;
  try {
    result = await chatStream(
      { history: cleanHistory(history), message, monumentName: monument?.name, monumentId: monument?.id },
      {
        text: (t) => t && send({ t }),
        source: (src) => send({ src }), // đoạn tài liệu liên quan, cho học sinh đọc trong lúc chờ
        reset: () => send({ reset: 1 }), // bỏ phần chữ đã hiện, câu trả lời thay thế theo sau
        wait: (ahead) => ahead > 0 && send({ wait: ahead }),
      },
      abort.signal,
    );
    if (result.refused) {
      status = "refusal";
      send({ t: "\n\nXin lỗi, câu hỏi này nằm ngoài phạm vi trợ lý có thể trả lời. Bạn thử hỏi về một di tích trong triển lãm nhé." });
    }
    send({ done: true });
  } catch (err) {
    status = "error";
    if (!abort.signal.aborted) {
      const msg = err instanceof AiUnavailableError
        ? "Chatbot chưa được bật trên máy chủ."
        : err instanceof AiBusyError
          ? err.message
          : "Chatbot đang gặp lỗi, bạn thử lại sau nhé.";
      if (err instanceof AiUnavailableError) console.error("chat:", err.message);
      else if (!(err instanceof AiBusyError)) console.error("chat error:", err.status ?? "", err.message);
      send({ error: msg });
    }
  } finally {
    res.end();
  }

  query(
    `INSERT INTO chat_logs (session_id, monument_id, question, answer, model, status, input_tokens, output_tokens, cache_read_tokens)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [sessionId, monument?.id ?? null, message, result?.text ?? null, result?.model ?? aiInfo().model ?? aiInfo().provider, status,
      result?.usage?.input_tokens ?? null, result?.usage?.output_tokens ?? null, result?.usage?.cache_read_input_tokens ?? null],
  ).catch((e) => console.error("chat log error:", e.message));
});
