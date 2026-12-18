import crypto from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query } from "../db.js";
import { journeyLimits } from "../site.js";
import { cleanText, groupKey, isRude } from "../board-text.js";

// Bảng vàng tuổi trẻ Quảng Trị: xếp hạng điểm "Hành trình khám phá lịch sử".
// - Không cần lớp hay mã lớp do thầy cô tạo: học sinh tự ghi họ tên, lớp, trường một lần trên máy của mình.
// - Điểm, số sao, số dấu ấn, thời gian làm bài do máy học sinh tự gửi lên mỗi khi tăng; huy hiệu tính từ số sao.
// - Xếp hạng: điểm cao trước; bằng điểm thì ai làm bài nhanh hơn đứng trên (chưa đo thời gian thì đứng sau); vẫn bằng thì ai đạt trước.
// - Mỗi máy giữ một chuỗi ngẫu nhiên. Máy chủ chỉ lưu bản băm của chuỗi đó, nên chỉ máy ấy sửa hay tự gỡ được tên mình.
// - Bảng hiện công khai họ tên, lớp, trường. Thầy cô ẩn hoặc gỡ tên trong trang giáo viên.
// - Điểm tính trên máy học sinh nên chỉ để khích lệ, không dùng chấm điểm.
export const boardRouter = Router();

const TOP = 20;
const max = journeyLimits();

// Cả trường thường ra mạng bằng chung một địa chỉ IP, và máy học sinh tự gửi điểm trong lúc chơi (mỗi máy tối đa 20 giây
// một lần), nên giới hạn để rộng: mặc định 5000 lần / 10 phút, đổi bằng BOARD_POSTS_PER_10_MIN.
const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: config.boardPostsPer10Min,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Nhiều bạn đang ghi điểm cùng lúc. Em thử lại sau vài phút nhé." },
});

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const text = (min, maxLen) => z.string().transform(cleanText).pipe(z.string().min(min).max(maxLen));
const Token = z.string().regex(/^[0-9a-f]{32,64}$/);

// Tên mới: mỗi IP tối đa 300 tên mới / 10 phút (đổi bằng BOARD_NEW_NAMES_PER_10_MIN). Nhiều lớp cùng ghi tên trên mạng
// của trường vẫn đủ; ai đó tạo hàng loạt tên giả thì bị chặn. Máy đã có tên gửi điểm thì không tính; gửi sai, tên đã bị
// gỡ cũng không tính. Bị chặn thì máy học sinh nhớ họ tên và tự ghi lại sau (web/journey-store.js).
const newNameLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: config.boardNewNamesPer10Min,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipFailedRequests: true,
  skip: async (req) => {
    const token = req.body?.token;
    if (!Token.safeParse(token).success) return true; // phần kiểm tra dữ liệu báo lỗi
    try {
      return (await query("SELECT 1 FROM honor_board WHERE token_hash = $1", [hashToken(token)])).rowCount > 0;
    } catch {
      return true; // chưa tạo bảng: phần ghi tên báo rõ việc cần làm
    }
  },
  message: { error: "Nhiều bạn đang ghi tên cùng lúc. Em đợi vài phút nhé." },
});
const Entry = z.object({
  token: Token,
  name: text(2, 60).refine((s) => (s.match(/\p{L}/gu) || []).length >= 2),
  className: text(1, 30),
  school: text(2, 100).refine((s) => /\p{L}/u.test(s)),
  points: z.number().int().min(0).max(max.points),
  stars: z.number().int().min(0).max(max.stars),
  stamps: z.number().int().min(0).max(max.stamps),
  seconds: z.number().int().min(0).max(max.seconds).nullish(), // thời gian làm bài; máy chơi từ bản cũ chưa đo thì null
});
const FIELD_ERRORS = {
  name: "Em ghi họ và tên (2–60 ký tự, có chữ cái).",
  className: "Em ghi lớp, ví dụ 10A1 (tối đa 30 ký tự).",
  school: "Em ghi tên trường, ví dụ THPT Đông Hà (tối đa 100 ký tự).",
};
const BAD_REQUEST = "Dữ liệu gửi lên chưa đúng. Em tải lại trang rồi thử lại nhé.";
const REMOVED = "Thầy cô đã gỡ tên của máy này khỏi Bảng vàng. Muốn ghi lại, em kiểm tra họ tên, lớp, trường rồi bấm ghi tên.";

// Hiện trên bảng: không bị ẩn, không bị gỡ, đã có điểm.
// Xếp hạng: điểm cao trước; bằng điểm thì ai làm bài nhanh hơn (seconds nhỏ hơn) đứng trên, chưa đo thời gian thì đứng sau;
// vẫn bằng thì ai đạt trước (updated_at). Cột "Thời gian hoàn thành": seconds, kèm reachedAt là lúc đạt.
const LIVE = "NOT hidden AND NOT removed AND points > 0";
export const ORDER = "points DESC, seconds ASC NULLS LAST, updated_at, id";

async function readBoard() {
  const [students, classes, schools] = await Promise.all([
    query(
      `SELECT id, name, class_name AS "className", school, points, stars, stamps, seconds, updated_at AS "reachedAt"
         FROM honor_board WHERE ${LIVE} ORDER BY ${ORDER} LIMIT $1`, [TOP]),
    // Lớp tính trong từng trường. Tên lớp, tên trường hiện theo cách viết của bạn vừa lên điểm gần nhất.
    query(
      `SELECT school_key AS "schoolKey", class_key AS "classKey",
              (array_agg(class_name ORDER BY updated_at DESC))[1] AS "className",
              (array_agg(school ORDER BY updated_at DESC))[1] AS school,
              COUNT(*)::int AS students, SUM(points)::int AS points, SUM(stamps)::int AS stamps
         FROM honor_board WHERE ${LIVE} GROUP BY school_key, class_key
        ORDER BY points DESC, students DESC, MIN(updated_at) LIMIT $1`, [TOP]),
    query(
      `SELECT school_key AS "schoolKey", (array_agg(school ORDER BY updated_at DESC))[1] AS school,
              COUNT(DISTINCT class_key)::int AS classes, COUNT(*)::int AS students,
              SUM(points)::int AS points, SUM(stamps)::int AS stamps
         FROM honor_board WHERE ${LIVE} GROUP BY school_key
        ORDER BY points DESC, students DESC, MIN(updated_at) LIMIT $1`, [TOP]),
  ]);
  return { students: students.rows, classes: classes.rows, schools: schools.rows };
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

// Ghi tên lần đầu và mỗi lần máy học sinh tự gửi điểm mới. Họ tên, lớp, trường lấy theo lần gửi sau cùng.
boardRouter.post("/bang-vang", limiter, newNameLimiter, wrap(async (req, res) => {
  const p = Entry.safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: FIELD_ERRORS[p.error.issues[0]?.path[0]] || BAD_REQUEST });
  const e = p.data;
  const classKey = groupKey(e.className);
  const schoolKey = groupKey(e.school);
  if (!classKey) return res.status(400).json({ error: FIELD_ERRORS.className });
  if (schoolKey.length < 2) return res.status(400).json({ error: FIELD_ERRORS.school });

  // Giữ mức cao nhất từng đạt. Chữ tục thì ẩn chờ thầy cô xem; thầy cô đã cho hiện lại thì gửi lại y như cũ vẫn hiện.
  // Thời gian làm bài đi cùng số điểm: điểm tăng thì lấy thời gian mới (dù chậm hơn); bằng điểm mà nhanh hơn (hay lần đầu
  // đo được) thì lấy thời gian mới; còn lại giữ nguyên. Lúc đạt (updated_at) đổi theo mỗi khi điểm hay thời gian đổi.
  const saved = await query(
    `INSERT INTO honor_board AS b (token_hash, name, class_name, school, class_key, school_key, points, stars, stamps, hidden, seconds)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (token_hash) DO UPDATE SET
       name = EXCLUDED.name, class_name = EXCLUDED.class_name, school = EXCLUDED.school,
       class_key = EXCLUDED.class_key, school_key = EXCLUDED.school_key,
       points = GREATEST(b.points, EXCLUDED.points),
       stars = GREATEST(b.stars, EXCLUDED.stars),
       stamps = GREATEST(b.stamps, EXCLUDED.stamps),
       hidden = b.hidden OR (EXCLUDED.hidden AND (b.name, b.class_name, b.school) IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.class_name, EXCLUDED.school)),
       seconds = CASE WHEN EXCLUDED.points > b.points
                        OR (EXCLUDED.points = b.points AND EXCLUDED.seconds < COALESCE(b.seconds, 2147483647))
                      THEN EXCLUDED.seconds ELSE b.seconds END,
       updated_at = CASE WHEN EXCLUDED.points > b.points
                           OR (EXCLUDED.points = b.points AND EXCLUDED.seconds < COALESCE(b.seconds, 2147483647))
                         THEN now() ELSE b.updated_at END
     WHERE NOT b.removed
     RETURNING id, name, class_name, school, class_key, school_key, points, stars, stamps, hidden, seconds, updated_at`,
    [hashToken(e.token), e.name, e.className, e.school, classKey, schoolKey, e.points, e.stars, e.stamps, isRude(e.name, e.className, e.school), e.seconds ?? null],
  );
  if (!saved.rowCount) return res.status(410).json({ error: REMOVED });
  const row = saved.rows[0];
  const place = await query(
    `SELECT rank, total FROM (
       SELECT id, ROW_NUMBER() OVER (ORDER BY ${ORDER})::int AS rank, COUNT(*) OVER ()::int AS total
         FROM honor_board WHERE ${LIVE}) t
      WHERE id = $1`, [row.id]);
  res.json({
    me: {
      id: row.id, name: row.name, className: row.class_name, school: row.school, classKey: row.class_key, schoolKey: row.school_key,
      points: row.points, stars: row.stars, stamps: row.stamps, seconds: row.seconds, hidden: row.hidden, reachedAt: row.updated_at,
      rank: place.rows[0]?.rank ?? null, total: place.rows[0]?.total ?? null,
    },
    ...(await readBoard()),
  });
}));

// Học sinh tự gỡ tên của mình: xóa hẳn khỏi máy chủ.
boardRouter.delete("/bang-vang", limiter, wrap(async (req, res) => {
  const p = z.object({ token: Token }).safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: BAD_REQUEST });
  const r = await query("DELETE FROM honor_board WHERE token_hash = $1 AND NOT removed", [hashToken(p.data.token)]);
  if (!r.rowCount) return res.status(404).json({ error: "Không tìm thấy tên của máy này trên Bảng vàng." });
  res.json({ ok: true, ...(await readBoard()) });
}));
