import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { query } from "../db.js";
import { journeyLimits } from "../site.js";

// Bảng vàng tuổi trẻ Quảng Trị: xếp hạng điểm "Hành trình khám phá lịch sử".
// - Học sinh tự bấm gửi; chỉ nhận mã lớp + số thứ tự, không nhận họ tên.
// - Bảng công khai hiện TÊN lớp, không hiện mã lớp: mã lớp dùng để vào bài kiểm tra.
// - Điểm tính trên máy học sinh nên chỉ để khích lệ, không dùng chấm điểm.
export const boardRouter = Router();

const TOP = 20;
const max = journeyLimits();

// Cả trường thường ra mạng bằng chung một địa chỉ IP nên giới hạn để rộng.
const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 200,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Nhiều bạn đang ghi điểm cùng lúc. Em thử lại sau vài phút nhé." },
});

const Entry = z.object({
  classCode: z.string().trim().min(1).max(20),
  studentNo: z.coerce.number().int().min(1).max(99),
  points: z.number().int().min(1).max(max.points),
  stars: z.number().int().min(0).max(max.stars),
  stamps: z.number().int().min(0).max(max.stamps),
});

const ORDER = "l.points DESC, l.stars DESC, l.updated_at, l.class_code, l.student_no";

async function readBoard() {
  const [students, classes] = await Promise.all([
    query(
      `SELECT c.name AS "className", l.student_no AS "studentNo", l.points, l.stars, l.stamps
         FROM leaderboard l JOIN classes c ON c.code = l.class_code
        WHERE NOT l.hidden ORDER BY ${ORDER} LIMIT $1`, [TOP]),
    query(
      `SELECT c.name AS "className", COUNT(*)::int AS students, SUM(l.points)::int AS points, SUM(l.stamps)::int AS stamps
         FROM leaderboard l JOIN classes c ON c.code = l.class_code
        WHERE NOT l.hidden GROUP BY c.code ORDER BY points DESC, MAX(l.updated_at) LIMIT $1`, [TOP]),
  ]);
  return { students: students.rows, classes: classes.rows };
}

/** Máy chủ nâng cấp từ bản cũ mà chưa tạo bảng mới: báo rõ việc cần làm thay vì "Máy chủ gặp lỗi". */
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.code !== "42P01") throw err;
    res.status(503).json({ error: "Bảng vàng chưa được tạo trên máy chủ. Thầy cô chạy lệnh: npm run db:init" });
  }
};

boardRouter.get("/bang-vang", wrap(async (_req, res) => res.json(await readBoard())));

boardRouter.post("/bang-vang", limiter, wrap(async (req, res) => {
  const p = Entry.safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: "Em kiểm tra lại mã lớp và số thứ tự (1–99). Cần có điểm mới ghi được lên Bảng vàng." });
  const e = p.data;
  const c = await query("SELECT code, name FROM classes WHERE lower(code) = lower($1) ORDER BY code = $1 DESC LIMIT 1", [e.classCode]);
  if (!c.rowCount) return res.status(404).json({ error: "Không tìm thấy mã lớp. Em kiểm tra lại với thầy cô nhé." });
  const { code, name } = c.rows[0];

  // Giữ mức cao nhất từng đạt: chơi lại trên máy khác không làm tụt điểm.
  const saved = await query(
    `INSERT INTO leaderboard AS l (class_code, student_no, points, stars, stamps) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (class_code, student_no) DO UPDATE SET
       points = GREATEST(l.points, EXCLUDED.points),
       stars = GREATEST(l.stars, EXCLUDED.stars),
       stamps = GREATEST(l.stamps, EXCLUDED.stamps),
       updated_at = CASE WHEN EXCLUDED.points > l.points THEN now() ELSE l.updated_at END
     RETURNING points, stars, stamps, hidden`,
    [code, e.studentNo, e.points, e.stars, e.stamps],
  );
  const { hidden, ...best } = saved.rows[0];
  const place = await query(
    `SELECT rank, total FROM (
       SELECT l.class_code, l.student_no, ROW_NUMBER() OVER (ORDER BY ${ORDER})::int AS rank, COUNT(*) OVER ()::int AS total
         FROM leaderboard l WHERE NOT l.hidden) t
      WHERE class_code = $1 AND student_no = $2`, [code, e.studentNo]);
  res.json({
    me: { classCode: code, className: name, studentNo: e.studentNo, ...best, hidden, rank: place.rows[0]?.rank ?? null, total: place.rows[0]?.total ?? null },
    ...(await readBoard()),
  });
}));
