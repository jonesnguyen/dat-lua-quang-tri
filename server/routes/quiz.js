import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query, withTransaction } from "../db.js";

export const quizRouter = Router();

// Cả lớp thường ra mạng bằng chung một IP của trường nên để giới hạn rộng.
const submitLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 600, message: { error: "Nhiều bạn đang gửi bài cùng lúc. Em chờ vài phút rồi bấm Gửi bài lại nhé." }, standardHeaders: "draft-8", legacyHeaders: false });

quizRouter.get("/monuments", async (_req, res) => {
  const r = await query(
    `SELECT m.id, m.name, m.region,
            COUNT(q.*) FILTER (WHERE q.kind = 'mcq' AND q.status = 'approved')::int AS mcq
       FROM monuments m LEFT JOIN questions q ON q.monument_id = m.id
      GROUP BY m.id ORDER BY m.sort_order`,
  );
  res.json({ monuments: r.rows, perTest: { mcq: config.quizMcqCount } });
});

const StartBody = z.object({ monumentId: z.string().max(40).optional().nullable() });

quizRouter.post("/quiz/start", async (req, res) => {
  const parsed = StartBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Thông tin không hợp lệ." });
  const monumentId = parsed.data.monumentId || null; // null = đề tổng hợp cả 7 di tích

  let monumentName = null;
  if (monumentId) {
    const m = await query("SELECT name FROM monuments WHERE id = $1", [monumentId]);
    if (!m.rowCount) return res.status(404).json({ error: "Không tìm thấy di tích này." });
    monumentName = m.rows[0].name;
  }
  const { rows: questions } = await query(
    `SELECT q.id, q.monument_id, m.name AS monument_name, q.prompt, q.choices
       FROM questions q LEFT JOIN monuments m ON m.id = q.monument_id
      WHERE q.status = 'approved' AND q.kind = 'mcq' AND ($1::text IS NULL OR q.monument_id = $1)
      ORDER BY random() LIMIT $2`,
    [monumentId, config.quizMcqCount],
  );
  if (!questions.length) return res.status(404).json({ error: "Chưa có câu hỏi cho mục này." });

  const a = await query(
    `INSERT INTO attempts (monument_id, question_ids) VALUES ($1,$2) RETURNING id`,
    [monumentId, questions.map((q) => q.id)],
  );
  res.json({
    attemptId: a.rows[0].id,
    monumentId,
    monumentName,
    // Không gửi answer_index xuống trình duyệt.
    questions: questions.map(({ id, monument_id, monument_name, prompt, choices }) => ({ id, monumentId: monument_id, monumentName: monument_name, prompt, choices })),
  });
});

const SubmitBody = z.object({
  answers: z.array(z.object({
    questionId: z.number().int(),
    choiceIndex: z.number().int().min(0).max(5).optional().nullable(),
  })).max(50),
});

export async function loadResult(attemptId) {
  const a = await query("SELECT a.*, m.name AS monument_name FROM attempts a LEFT JOIN monuments m ON m.id = a.monument_id WHERE a.id = $1", [attemptId]);
  if (!a.rowCount) return null;
  const att = a.rows[0];
  const qs = await query(
    `SELECT q.id, q.prompt, q.choices, q.monument_id, m.name AS monument_name,
            CASE WHEN $2 THEN q.answer_index END AS answer_index,
            CASE WHEN $2 THEN q.explanation END AS explanation,
            aa.choice_index, aa.is_correct
       FROM unnest($1::int[]) WITH ORDINALITY AS t(qid, ord)
       JOIN questions q ON q.id = t.qid
       LEFT JOIN monuments m ON m.id = q.monument_id
       LEFT JOIN attempt_answers aa ON aa.attempt_id = $3 AND aa.question_id = q.id
      ORDER BY t.ord`,
    [att.question_ids, Boolean(att.submitted_at), attemptId],
  );
  return {
    attemptId: att.id,
    submitted: Boolean(att.submitted_at),
    monumentId: att.monument_id,
    monumentName: att.monument_name,
    score: {
      mcqCorrect: att.mcq_correct, mcqTotal: att.mcq_total,
      score10: att.score10 === null ? null : Number(att.score10),
    },
    questions: qs.rows,
  };
}

quizRouter.post("/quiz/:id/submit", submitLimiter, async (req, res) => {
  const id = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: "Mã bài không hợp lệ." });
  const parsed = SubmitBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Bài làm không hợp lệ." });
  const chosen = new Map(parsed.data.answers.map((a) => [a.questionId, a.choiceIndex ?? null]));

  // Nhận bài và chấm trong cùng một giao dịch: gửi hai lần thì lần sau bị từ chối, lỗi giữa chừng thì gửi lại được.
  const graded = await withTransaction(async (db) => {
    const claim = await db.query(
      "UPDATE attempts SET submitted_at = now() WHERE id = $1 AND submitted_at IS NULL RETURNING question_ids",
      [id],
    );
    if (!claim.rowCount) return false;
    const qs = await db.query("SELECT id, answer_index FROM questions WHERE id = ANY($1)", [claim.rows[0].question_ids]);
    let correct = 0;
    for (const q of qs.rows) {
      const choice = chosen.get(q.id) ?? null;
      const isCorrect = choice !== null && choice === q.answer_index;
      if (isCorrect) correct++;
      await db.query(
        "INSERT INTO attempt_answers (attempt_id, question_id, choice_index, is_correct) VALUES ($1,$2,$3,$4)",
        [id, q.id, choice, isCorrect],
      );
    }
    // Mỗi câu một điểm, quy về thang 10.
    const total = qs.rowCount;
    await db.query(
      "UPDATE attempts SET mcq_correct = $2, mcq_total = $3, score10 = $4 WHERE id = $1",
      [id, correct, total, total ? Math.round((1000 * correct) / total) / 100 : null],
    );
    return true;
  });
  if (!graded) {
    const exists = await query("SELECT 1 FROM attempts WHERE id = $1", [id]);
    return res.status(exists.rowCount ? 409 : 404).json({ error: exists.rowCount ? "Bài này đã nộp rồi." : "Không tìm thấy bài." });
  }
  res.json(await loadResult(id));
});

quizRouter.get("/quiz/:id", async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({ error: "Mã bài không hợp lệ." });
  const r = await loadResult(req.params.id);
  if (!r) return res.status(404).json({ error: "Không tìm thấy bài." });
  res.json(r);
});
