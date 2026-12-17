import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query, withTransaction } from "../db.js";
import { gradeEssay, RUBRIC } from "../ai.js";

export const quizRouter = Router();

// Cả lớp thường ra mạng bằng chung một IP của trường: đề chỉ có trắc nghiệm thì nới rộng, có tự luận (tốn lượt AI) thì giữ chặt.
const submitLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: () => (config.quizEssayCount > 0 ? 30 : 600), message: { error: "Nhiều bạn đang gửi bài cùng lúc. Em chờ vài phút rồi bấm Gửi bài lại nhé." }, standardHeaders: "draft-8", legacyHeaders: false });

// Bài có câu tự luận AI vẫn đang chấm sau khi đã trả kết quả (AI ngoại tuyến chậm, hoặc nhiều bạn nộp cùng lúc).
// attemptId -> số câu còn chờ. Trang kết quả thấy cờ này thì tự tải lại để hiện điểm khi AI chấm xong.
const lateGrading = new Map();

/** Chờ promise tối đa ms mili giây; không hủy promise, chỉ thôi chờ. */
function settleWithin(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ timeout: true }), ms); });
  return Promise.race([promise.then((value) => ({ value }), (error) => ({ error })), timeout])
    .finally(() => clearTimeout(timer));
}

/** AI chấm xong sau khi học sinh đã nhận kết quả: ghi điểm (nếu thầy cô chưa chấm tay) và tính lại tổng. */
function finishLate(attemptId, questionId, job) {
  lateGrading.set(attemptId, (lateGrading.get(attemptId) || 0) + 1);
  job
    .then((g) => withTransaction(async (db) => {
      const u = await db.query(
        `UPDATE attempt_answers SET ai_scores=$3, ai_total=$4, ai_feedback=$5, grading_status='ai'
          WHERE attempt_id=$1 AND question_id=$2 AND grading_status='pending' RETURNING 1`,
        [attemptId, questionId, g.scores, g.total, g.feedback],
      );
      if (u.rowCount) await recomputeAttempt(db, attemptId);
    }))
    .catch((err) => console.error("grade error:", err.message))
    .finally(() => {
      const left = (lateGrading.get(attemptId) || 1) - 1;
      if (left > 0) lateGrading.set(attemptId, left);
      else lateGrading.delete(attemptId);
    });
}

quizRouter.get("/monuments", async (_req, res) => {
  const r = await query(
    `SELECT m.id, m.name, m.region,
            COUNT(q.*) FILTER (WHERE q.kind = 'mcq'   AND q.status = 'approved')::int AS mcq,
            COUNT(q.*) FILTER (WHERE q.kind = 'essay' AND q.status = 'approved')::int AS essay
       FROM monuments m LEFT JOIN questions q ON q.monument_id = m.id
      GROUP BY m.id ORDER BY m.sort_order`,
  );
  res.json({ monuments: r.rows, perTest: { mcq: config.quizMcqCount, essay: config.quizEssayCount }, rubric: RUBRIC });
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
  const pick = (kind, limit) => query(
    `SELECT q.id, q.monument_id, m.name AS monument_name, q.kind, q.prompt, q.choices
       FROM questions q LEFT JOIN monuments m ON m.id = q.monument_id
      WHERE q.status = 'approved' AND q.kind = $1 AND ($2::text IS NULL OR q.monument_id = $2)
      ORDER BY random() LIMIT $3`,
    [kind, monumentId, limit],
  );
  const [mcq, essay] = await Promise.all([pick("mcq", config.quizMcqCount), pick("essay", config.quizEssayCount)]);
  const questions = [...mcq.rows, ...essay.rows];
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
    questions: questions.map(({ id, monument_id, monument_name, kind, prompt, choices }) => ({ id, monumentId: monument_id, monumentName: monument_name, kind, prompt, choices })),
  });
});

const SubmitBody = z.object({
  answers: z.array(z.object({
    questionId: z.number().int(),
    choiceIndex: z.number().int().min(0).max(5).optional().nullable(),
    essayText: z.string().max(3000).optional().nullable(),
  })).max(50),
});

/** Tính lại điểm lượt làm bài (gọi trong giao dịch). Trắc nghiệm: 1 điểm/câu. Tự luận: 0–8 quy về 0–2 điểm/câu. Thang 10. */
export async function recomputeAttempt(db, attemptId) {
  // Khóa bài làm để hai câu tự luận chấm xong cùng lúc phải tính lần lượt. Không khóa thì bên nào cũng thấy
  // câu kia còn chờ, cả hai cùng ghi điểm trống và bài đó không bao giờ có điểm.
  await db.query("SELECT 1 FROM attempts WHERE id = $1 FOR NO KEY UPDATE", [attemptId]);
  const r = await db.query(
    `SELECT q.kind, aa.is_correct, aa.grading_status, COALESCE(aa.teacher_score, aa.ai_total) AS pts
       FROM attempts a
       JOIN LATERAL unnest(a.question_ids) AS qid ON true
       JOIN questions q ON q.id = qid
       LEFT JOIN attempt_answers aa ON aa.attempt_id = a.id AND aa.question_id = qid
      WHERE a.id = $1`,
    [attemptId],
  );
  let mcqCorrect = 0, mcqTotal = 0, essaySum = 0, essayCount = 0, pending = false;
  for (const row of r.rows) {
    if (row.kind === "mcq") { mcqTotal++; if (row.is_correct) mcqCorrect++; }
    else { essayCount++; if (row.grading_status === "pending") pending = true; essaySum += row.pts ?? 0; }
  }
  const maxPts = mcqTotal + essayCount * 2;
  const score10 = pending || !maxPts ? null : Math.round((1000 * (mcqCorrect + essaySum / 4)) / maxPts) / 100;
  await db.query(
    `UPDATE attempts SET mcq_correct=$2, mcq_total=$3, essay_score=$4, essay_max=$5, score10=$6 WHERE id=$1`,
    [attemptId, mcqCorrect, mcqTotal, essaySum, essayCount * 8, score10],
  );
  return { mcqCorrect, mcqTotal, essayScore: essaySum, essayMax: essayCount * 8, score10, pending };
}

export async function loadResult(attemptId) {
  // Xem cờ trước khi đọc điểm: AI chấm xong giữa chừng thì trang kết quả chỉ tải lại thêm một lần,
  // chứ không báo "đã chấm xong" kèm điểm còn trống rồi thôi cập nhật.
  const aiGrading = lateGrading.has(attemptId);
  const a = await query("SELECT a.*, m.name AS monument_name FROM attempts a LEFT JOIN monuments m ON m.id = a.monument_id WHERE a.id = $1", [attemptId]);
  if (!a.rowCount) return null;
  const att = a.rows[0];
  const qs = await query(
    `SELECT q.id, q.kind, q.prompt, q.choices, q.monument_id, m.name AS monument_name,
            CASE WHEN $2 THEN q.answer_index END AS answer_index,
            CASE WHEN $2 THEN q.explanation END AS explanation,
            aa.choice_index, aa.essay_text, aa.is_correct, aa.ai_scores, aa.ai_total, aa.ai_feedback,
            aa.grading_status, aa.teacher_score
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
    aiGrading,
    monumentId: att.monument_id,
    monumentName: att.monument_name,
    score: {
      mcqCorrect: att.mcq_correct, mcqTotal: att.mcq_total,
      essayScore: att.essay_score, essayMax: att.essay_max,
      score10: att.score10 === null ? null : Number(att.score10),
    },
    rubric: RUBRIC,
    questions: qs.rows,
  };
}

quizRouter.post("/quiz/:id/submit", submitLimiter, async (req, res) => {
  const id = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: "Mã bài không hợp lệ." });
  const parsed = SubmitBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Bài làm không hợp lệ." });

  // Khóa lượt làm bài để không nộp hai lần.
  const claim = await query(
    "UPDATE attempts SET submitted_at = now() WHERE id = $1 AND submitted_at IS NULL RETURNING question_ids",
    [id],
  );
  if (!claim.rowCount) {
    const exists = await query("SELECT 1 FROM attempts WHERE id = $1", [id]);
    return res.status(exists.rowCount ? 409 : 404).json({ error: exists.rowCount ? "Bài này đã nộp rồi." : "Không tìm thấy bài." });
  }
  const allowed = new Set(claim.rows[0].question_ids);
  const answers = new Map(parsed.data.answers.filter((a) => allowed.has(a.questionId)).map((a) => [a.questionId, a]));
  const qs = await query("SELECT id, kind, prompt, answer_index, reference_answer FROM questions WHERE id = ANY($1)", [[...allowed]]);

  // Chấm tự luận song song; lỗi AI thì để "chờ giáo viên chấm".
  // Quá GRADE_WAIT_SECONDS mà AI chưa chấm xong: trả kết quả trước, câu đó chờ chấm, AI chấm xong tự ghi điểm.
  const essays = qs.rows.filter((q) => q.kind === "essay");
  const late = [];
  const pendingGrade = { scores: null, total: null, feedback: null, status: "pending" };
  const graded = new Map(await Promise.all(essays.map(async (q) => {
    const text = answers.get(q.id)?.essayText?.trim() ?? "";
    if (!text) return [q.id, { scores: null, total: 0, feedback: "Em chưa làm câu này.", status: "ai" }];
    if (!config.aiEnabled) return [q.id, pendingGrade];
    const job = gradeEssay({ prompt: q.prompt, referenceAnswer: q.reference_answer, essay: text });
    const r = await settleWithin(job, config.gradeWaitMs);
    if (r.timeout) {
      late.push({ questionId: q.id, job });
      return [q.id, pendingGrade];
    }
    if (r.error) {
      console.error("grade error:", r.error.message);
      return [q.id, pendingGrade];
    }
    return [q.id, { ...r.value, status: "ai" }];
  })));

  await withTransaction(async (db) => {
    for (const q of qs.rows) {
      const a = answers.get(q.id);
      if (q.kind === "mcq") {
        const choice = a?.choiceIndex ?? null;
        await db.query(
          `INSERT INTO attempt_answers (attempt_id, question_id, choice_index, is_correct) VALUES ($1,$2,$3,$4)`,
          [id, q.id, choice, choice !== null && choice === q.answer_index],
        );
      } else {
        const g = graded.get(q.id);
        await db.query(
          `INSERT INTO attempt_answers (attempt_id, question_id, essay_text, ai_scores, ai_total, ai_feedback, grading_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, q.id, a?.essayText?.trim() || null, g.scores, g.total, g.feedback, g.status],
        );
      }
    }
    await recomputeAttempt(db, id);
  });
  for (const { questionId, job } of late) finishLate(id, questionId, job);
  res.json(await loadResult(id));
});

quizRouter.get("/quiz/:id", async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({ error: "Mã bài không hợp lệ." });
  const r = await loadResult(req.params.id);
  if (!r) return res.status(404).json({ error: "Không tìm thấy bài." });
  res.json(r);
});
