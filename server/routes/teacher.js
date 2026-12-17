import { Router } from "express";
import crypto from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query, withTransaction } from "../db.js";
import { draftMcqs, reloadKnowledge, aiInfo, AiUnavailableError } from "../ai.js";
import { recomputeAttempt, loadResult } from "./quiz.js";
import { seed } from "../../db/seed.js";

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
      (SELECT COUNT(*) FROM questions WHERE kind='essay' AND status='approved')::int AS essay_approved,
      (SELECT COUNT(*) FROM attempts WHERE submitted_at IS NOT NULL)::int AS attempts,
      (SELECT COUNT(*) FROM attempt_answers WHERE grading_status='pending')::int AS pending_essays,
      (SELECT COUNT(*) FROM chat_logs)::int AS chats,
      (SELECT COUNT(DISTINCT session_id) FROM chat_logs)::int AS chat_sessions`);
  const ai = aiInfo();
  res.json({ ...r.rows[0], model: ai.model, aiEnabled: ai.enabled, aiProvider: ai.provider, aiState: ai.state ?? null, aiDevice: ai.device ?? null });
}));

// ----- Lớp -----
teacherRouter.get("/classes", wrap(async (_req, res) => {
  const r = await query(`SELECT c.code, c.name, c.created_at, COUNT(l.*)::int AS students
                           FROM classes c LEFT JOIN leaderboard l ON l.class_code = c.code GROUP BY c.code ORDER BY c.created_at DESC`);
  res.json({ classes: r.rows });
}));

teacherRouter.post("/classes", wrap(async (req, res) => {
  const p = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,20}$/), name: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "Mã lớp 2–20 ký tự (chữ, số, - hoặc _), tên lớp không được trống." });
  const r = await query("INSERT INTO classes (code, name) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING *", [p.data.code, p.data.name]);
  if (!r.rowCount) return res.status(409).json({ error: "Mã lớp đã tồn tại." });
  res.status(201).json(r.rows[0]);
}));

// ----- Kết quả làm bài -----
teacherRouter.get("/attempts", wrap(async (req, res) => {
  const monument = typeof req.query.monument === "string" && req.query.monument ? req.query.monument : null;
  const r = await query(
    `SELECT a.id, a.monument_id, m.name AS monument_name, a.submitted_at,
            a.mcq_correct, a.mcq_total, a.essay_score, a.essay_max, a.score10,
            (SELECT COUNT(*) FROM attempt_answers x WHERE x.attempt_id = a.id AND x.grading_status = 'pending')::int AS pending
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

teacherRouter.patch("/answers/:attemptId/:questionId", wrap(async (req, res) => {
  const p = z.object({ teacherScore: z.number().int().min(0).max(8).nullable() }).safeParse(req.body);
  if (!p.success || !/^[0-9a-f-]{36}$/i.test(req.params.attemptId)) return res.status(400).json({ error: "Điểm phải từ 0 đến 8." });
  const result = await withTransaction(async (db) => {
    const u = await db.query(
      `UPDATE attempt_answers
          SET teacher_score = $3,
              grading_status = CASE WHEN $3::int IS NULL THEN (CASE WHEN ai_total IS NULL THEN 'pending' ELSE 'ai' END) ELSE 'teacher' END
        WHERE attempt_id = $1 AND question_id = $2
          AND question_id IN (SELECT id FROM questions WHERE kind = 'essay')
        RETURNING 1`,
      [req.params.attemptId, Number(req.params.questionId), p.data.teacherScore],
    );
    if (!u.rowCount) return null;
    return recomputeAttempt(db, req.params.attemptId);
  });
  if (!result) return res.status(404).json({ error: "Không tìm thấy câu tự luận này." });
  res.json(result);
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
  kind: z.enum(["mcq", "essay"]),
  prompt: z.string().trim().min(5).max(1000),
  choices: z.array(z.string().trim().min(1).max(300)).min(2).max(6).nullable().optional(),
  answerIndex: z.number().int().min(0).max(5).nullable().optional(),
  explanation: z.string().trim().max(1500).nullable().optional(),
  referenceAnswer: z.string().trim().max(3000).nullable().optional(),
  status: z.enum(["draft", "approved", "archived"]).default("approved"),
}).refine((q) => q.kind !== "mcq" || (q.choices && q.answerIndex != null && q.answerIndex < q.choices.length), {
  message: "Câu trắc nghiệm cần các lựa chọn và đáp án đúng.",
});

teacherRouter.post("/questions", wrap(async (req, res) => {
  const p = QuestionBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || "Câu hỏi không hợp lệ." });
  const q = p.data;
  const r = await query(
    `INSERT INTO questions (monument_id, kind, prompt, choices, answer_index, explanation, reference_answer, status, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'teacher') RETURNING *`,
    [q.monumentId || null, q.kind, q.prompt, q.kind === "mcq" ? JSON.stringify(q.choices) : null,
      q.kind === "mcq" ? q.answerIndex : null, q.explanation || null, q.referenceAnswer || null, q.status],
  );
  res.status(201).json(r.rows[0]);
}));

teacherRouter.put("/questions/:id", wrap(async (req, res) => {
  const p = QuestionBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || "Câu hỏi không hợp lệ." });
  const q = p.data;
  const r = await query(
    `UPDATE questions SET monument_id=$2, kind=$3, prompt=$4, choices=$5, answer_index=$6, explanation=$7,
            reference_answer=$8, status=$9, updated_at=now() WHERE id=$1 RETURNING *`,
    [Number(req.params.id), q.monumentId || null, q.kind, q.prompt, q.kind === "mcq" ? JSON.stringify(q.choices) : null,
      q.kind === "mcq" ? q.answerIndex : null, q.explanation || null, q.referenceAnswer || null, q.status],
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
teacherRouter.get("/bang-vang", wrap(async (_req, res) => {
  const r = await query(
    `SELECT l.class_code, c.name AS class_name, l.student_no, l.points, l.stars, l.stamps, l.hidden, l.updated_at
       FROM leaderboard l JOIN classes c ON c.code = l.class_code
      ORDER BY l.points DESC, l.stars DESC, l.updated_at LIMIT 500`);
  res.json({ entries: r.rows });
}));

// Ẩn: học sinh gửi lại vẫn không hiện. Xóa: bỏ điểm đang có, học sinh gửi lại được từ đầu (vd bị bạn khác gửi nhầm số).
teacherRouter.patch("/bang-vang/:code/:no", wrap(async (req, res) => {
  const p = z.object({ hidden: z.boolean() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "Yêu cầu không hợp lệ." });
  const r = await query("UPDATE leaderboard SET hidden = $3 WHERE class_code = $1 AND student_no = $2 RETURNING hidden",
    [req.params.code, Number(req.params.no) || 0, p.data.hidden]);
  if (!r.rowCount) return res.status(404).json({ error: "Không tìm thấy mục này trên Bảng vàng." });
  res.json(r.rows[0]);
}));

teacherRouter.delete("/bang-vang/:code/:no", wrap(async (req, res) => {
  const r = await query("DELETE FROM leaderboard WHERE class_code = $1 AND student_no = $2", [req.params.code, Number(req.params.no) || 0]);
  if (!r.rowCount) return res.status(404).json({ error: "Không tìm thấy mục này trên Bảng vàng." });
  res.json({ ok: true });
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

// Sau khi sửa index.html hoặc thêm file vào knowledge/: nạp lại nguồn chatbot và câu hỏi ôn tập.
teacherRouter.post("/reload", wrap(async (_req, res) => {
  const chars = reloadKnowledge();
  const s = await seed();
  res.json({ knowledgeChars: chars, ...s });
}));
