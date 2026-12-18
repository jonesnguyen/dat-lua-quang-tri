import { Router } from "express";
import crypto from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query } from "../db.js";
import { draftMcqs, reloadKnowledge, aiInfo, AiUnavailableError } from "../ai.js";
import { claudeToday } from "../claude.js";
import { loadResult } from "./quiz.js";
import { ORDER as BOARD_ORDER } from "./board.js";
import { seed } from "../../db/seed.js";
import { forgetCertImages } from "./certificate.js";
import { certContent, certTargetExists } from "../cert-image.js";

export const teacherRouter = Router();

// Chống dò mật khẩu: 30 yêu cầu sai / 15 phút / IP.
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, skipSuccessfulRequests: true, standardHeaders: "draft-8", legacyHeaders: false });

function safeEqual(a, b) {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
}

teacherRouter.use(authLimiter, (req, res, next) => {
  if (!config.teacherPassword) return res.status(503).json({ error: "Máy chủ chưa đặt TEACHER_PASSWORD." });
  const token = (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || !safeEqual(token, config.teacherPassword)) return res.status(401).json({ error: "Sai mật khẩu giáo viên." });
  next();
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

teacherRouter.get("/overview", wrap(async (_req, res) => {
  const r = await query(`SELECT
      (SELECT COUNT(*) FROM questions WHERE kind='mcq'   AND status='approved')::int AS mcq_approved,
      (SELECT COUNT(*) FROM questions WHERE kind='mcq'   AND status='draft')::int    AS mcq_draft,
      (SELECT COUNT(*) FROM attempts WHERE submitted_at IS NOT NULL)::int AS attempts,
      (SELECT COUNT(*) FROM chat_logs)::int AS chats,
      (SELECT COUNT(DISTINCT session_id) FROM chat_logs)::int AS chat_sessions`);
  const ai = aiInfo();
  const claude = ai.provider === "claude" ? { problem: ai.problem, today: await claudeToday(), dailyLimit: config.claudeDailyLimit } : null;
  res.json({
    ...r.rows[0], model: ai.model, aiEnabled: ai.enabled, aiProvider: ai.provider, aiState: ai.state ?? null, aiDevice: ai.device ?? null,
    claude, claudeKeyUnused: config.claudeKeyUnused,
  });
}));

// ----- Kết quả làm bài -----
teacherRouter.get("/attempts", wrap(async (req, res) => {
  const monument = typeof req.query.monument === "string" && req.query.monument ? req.query.monument : null;
  const r = await query(
    `SELECT a.id, a.monument_id, m.name AS monument_name, a.submitted_at,
            a.mcq_correct, a.mcq_total, a.score10
       FROM attempts a LEFT JOIN monuments m ON m.id = a.monument_id
      WHERE a.submitted_at IS NOT NULL AND ($1::text IS NULL OR a.monument_id = $1)
      ORDER BY a.submitted_at DESC LIMIT 500`,
    [monument],
  );
  res.json({ attempts: r.rows });
}));

teacherRouter.get("/attempts/:id", wrap(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({ error: "Mã bài không hợp lệ." });
  const r = await loadResult(req.params.id);
  if (!r) return res.status(404).json({ error: "Không tìm thấy bài." });
  res.json(r);
}));

// ----- Ngân hàng câu hỏi -----
teacherRouter.get("/questions", wrap(async (req, res) => {
  const s = (v) => (typeof v === "string" && v ? v : null);
  const r = await query(
    `SELECT q.*, m.name AS monument_name FROM questions q LEFT JOIN monuments m ON m.id = q.monument_id
      WHERE ($1::text IS NULL OR q.status = $1) AND ($2::text IS NULL OR q.kind = $2) AND ($3::text IS NULL OR q.monument_id = $3)
      ORDER BY m.sort_order NULLS LAST, q.kind, q.id`,
    [s(req.query.status), s(req.query.kind), s(req.query.monument)],
  );
  res.json({ questions: r.rows });
}));

const QuestionBody = z.object({
  monumentId: z.string().max(40).nullable().optional(),
  kind: z.literal("mcq"),
  prompt: z.string().trim().min(5).max(1000),
  choices: z.array(z.string().trim().min(1).max(300)).min(2).max(6).nullable().optional(),
  answerIndex: z.number().int().min(0).max(5).nullable().optional(),
  explanation: z.string().trim().max(1500).nullable().optional(),
  status: z.enum(["draft", "approved", "archived"]).default("approved"),
}).refine((q) => q.choices && q.answerIndex != null && q.answerIndex < q.choices.length, {
  message: "Câu trắc nghiệm cần các lựa chọn và đáp án đúng.",
});

teacherRouter.post("/questions", wrap(async (req, res) => {
  const p = QuestionBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || "Câu hỏi không hợp lệ." });
  const q = p.data;
  const r = await query(
    `INSERT INTO questions (monument_id, kind, prompt, choices, answer_index, explanation, status, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'teacher') RETURNING *`,
    [q.monumentId || null, q.kind, q.prompt, JSON.stringify(q.choices), q.answerIndex, q.explanation || null, q.status],
  );
  res.status(201).json(r.rows[0]);
}));

teacherRouter.put("/questions/:id", wrap(async (req, res) => {
  const p = QuestionBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || "Câu hỏi không hợp lệ." });
  const q = p.data;
  const r = await query(
    `UPDATE questions SET monument_id=$2, kind=$3, prompt=$4, choices=$5, answer_index=$6, explanation=$7,
            status=$8, updated_at=now() WHERE id=$1 RETURNING *`,
    [Number(req.params.id), q.monumentId || null, q.kind, q.prompt, JSON.stringify(q.choices), q.answerIndex, q.explanation || null, q.status],
  );
  if (!r.rowCount) return res.status(404).json({ error: "Không tìm thấy câu hỏi." });
  res.json(r.rows[0]);
}));

teacherRouter.patch("/questions/:id/status", wrap(async (req, res) => {
  const p = z.object({ status: z.enum(["draft", "approved", "archived"]) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "Trạng thái không hợp lệ." });
  const r = await query("UPDATE questions SET status=$2, updated_at=now() WHERE id=$1 RETURNING id, status", [Number(req.params.id), p.data.status]);
  if (!r.rowCount) return res.status(404).json({ error: "Không tìm thấy câu hỏi." });
  res.json(r.rows[0]);
}));

// AI soạn nháp câu trắc nghiệm, lưu ở trạng thái "draft" để giáo viên duyệt.
teacherRouter.post("/questions/draft", wrap(async (req, res) => {
  const p = z.object({ monumentId: z.string().max(40), count: z.number().int().min(1).max(10).default(5) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "Chọn di tích và số câu (1–10)." });
  const m = await query("SELECT id, name FROM monuments WHERE id = $1", [p.data.monumentId]);
  if (!m.rowCount) return res.status(404).json({ error: "Không tìm thấy di tích." });
  const existing = await query("SELECT prompt FROM questions WHERE monument_id = $1 AND kind = 'mcq'", [p.data.monumentId]);
  let drafts;
  try {
    drafts = await draftMcqs({ monument: m.rows[0], count: p.data.count, avoid: existing.rows.map((r) => r.prompt) });
  } catch (err) {
    if (err instanceof AiUnavailableError) return res.status(503).json({ error: err.message });
    console.error("draft error:", err.message);
    return res.status(502).json({ error: "AI chưa soạn được câu hỏi, thử lại sau." });
  }
  const saved = [];
  for (const d of drafts) {
    const r = await query(
      `INSERT INTO questions (monument_id, kind, prompt, choices, answer_index, explanation, status, source)
       VALUES ($1,'mcq',$2,$3,$4,$5,'draft','ai') ON CONFLICT DO NOTHING RETURNING *`,
      [p.data.monumentId, d.prompt, JSON.stringify(d.choices), d.answer_index, d.explanation],
    );
    if (r.rowCount) saved.push(r.rows[0]);
  }
  res.status(201).json({ questions: saved });
}));

// ----- Bảng vàng tuổi trẻ Quảng Trị -----
// Học sinh tự ghi họ tên, lớp, trường; máy học sinh tự gửi điểm. Mục đã gỡ không hiện ở đây nữa.
teacherRouter.get("/bang-vang", wrap(async (_req, res) => {
  const r = await query(
    `SELECT id, name, class_name, school, points, stars, stamps, seconds, hidden, created_at, updated_at
       FROM honor_board WHERE NOT removed
      ORDER BY ${BOARD_ORDER} LIMIT 2000`);
  res.json({ entries: r.rows });
}));

const boardId = (req) => (/^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : 0);
const NOT_FOUND = "Không tìm thấy mục này trên Bảng vàng.";

// Ẩn: không hiện trên bảng, máy học sinh vẫn gửi điểm; bấm "Hiện lại" là hiện.
teacherRouter.patch("/bang-vang/:id", wrap(async (req, res) => {
  const p = z.object({ hidden: z.boolean() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "Yêu cầu không hợp lệ." });
  const r = await query("UPDATE honor_board SET hidden = $2 WHERE id = $1 AND NOT removed RETURNING hidden", [boardId(req), p.data.hidden]);
  if (!r.rowCount) return res.status(404).json({ error: NOT_FOUND });
  res.json(r.rows[0]);
}));

// Gỡ: xóa họ tên, lớp, trường và điểm. Giữ lại một dòng trống để máy đó không tự gửi điểm lên lại;
// học sinh muốn lên bảng lần nữa thì phải tự bấm ghi tên.
teacherRouter.delete("/bang-vang/:id", wrap(async (req, res) => {
  const r = await query(
    `UPDATE honor_board SET removed = true, hidden = true, name = '', class_name = '', school = '', class_key = '', school_key = '',
            points = 0, stars = 0, stamps = 0, seconds = NULL
      WHERE id = $1 AND NOT removed`, [boardId(req)]);
  if (!r.rowCount) return res.status(404).json({ error: NOT_FOUND });
  res.json({ ok: true });
}));

// ----- Chứng nhận học sinh đã chia sẻ lên Facebook -----
// Mỗi học sinh, mỗi chứng nhận một dòng: bản đang dùng (bản cũ đã có bản mới thay thì không hiện).
teacherRouter.get("/chung-nhan", wrap(async (_req, res) => {
  const r = await query(
    `SELECT id, slug, kind, target, name, class_name, school, badge, to_char(done_on, 'YYYY-MM-DD') AS done_on, created_at, sites, rank, total
       FROM shared_certificates WHERE NOT removed AND replaced_by IS NULL ORDER BY created_at DESC, id DESC LIMIT 2000`);
  const title = (c) => (certTargetExists(c.kind, c.target) ? certContent({ ...c, id: c.target, date: c.done_on, sites: c.sites ? c.sites.split(",") : [] }).title : c.target);
  res.json({ certificates: r.rows.map((c) => ({ ...c, title: title(c) })) });
}));

// Gỡ: trang chứng nhận báo "đã được gỡ", ảnh không tải được nữa; xóa họ tên, lớp, trường ở mọi bản của chứng nhận ấy
// (cả các bản cũ đã có bản mới thay). Học sinh đó bấm chia sẻ lại chứng nhận ấy thì bị từ chối.
teacherRouter.delete("/chung-nhan/:id", wrap(async (req, res) => {
  const r = await query(
    `UPDATE shared_certificates s SET removed = true, name = '', class_name = '', school = ''
       FROM (SELECT id, identity_key FROM shared_certificates WHERE id = $1 AND NOT removed) t
      WHERE (s.id = t.id OR s.identity_key = t.identity_key) AND NOT s.removed
      RETURNING s.slug`, [boardId(req)]);
  if (!r.rowCount) return res.status(404).json({ error: "Không tìm thấy chứng nhận này." });
  forgetCertImages(r.rows.map((row) => row.slug));
  res.json({ ok: true, pages: r.rowCount });
}));

// ----- Chatbot -----
teacherRouter.get("/chat-logs", wrap(async (req, res) => {
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  const r = await query(
    `SELECT c.id, c.created_at, c.monument_id, c.question, c.answer, c.status, c.model,
            c.input_tokens, c.output_tokens, c.cache_read_tokens
       FROM chat_logs c ORDER BY c.created_at DESC LIMIT $1`, [limit]);
  res.json({ logs: r.rows });
}));

// Sau khi sửa index.html, thêm file vào knowledge/ hoặc thêm câu vào db/cau-hoi-kiem-tra/: nạp lại nguồn chatbot và câu hỏi.
teacherRouter.post("/reload", wrap(async (_req, res) => {
  const chars = reloadKnowledge();
  const s = await seed();
  res.json({ knowledgeChars: chars, ...s });
}));
