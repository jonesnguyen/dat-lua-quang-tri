import crypto from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query } from "../db.js";
import { cleanText, isRude } from "../board-text.js";
import { BADGE_NAMES, CERT_SIZE, SHARE_SIZE, certContent, certTargetExists, renderCertPng } from "../cert-image.js";

// Chứng nhận chia sẻ lên Facebook.
// - Học sinh bấm "Chia sẻ lên Facebook": máy gửi họ tên, lớp, trường, chứng nhận nào, huy hiệu, ngày hoàn thành.
//   Máy chủ tự soạn câu chữ (không nhận chữ tùy ý), lưu một dòng và trả về địa chỉ trang /chung-nhan/<mã>.
// - Trang đó có thẻ Open Graph: Facebook hiện ảnh chứng nhận, tiêu đề mang họ tên học sinh và đoạn mô tả.
// - Ảnh vẽ trên máy chủ từ dữ liệu đã lưu, nên không ai mượn được trang để đăng ảnh khác.
// - Trang công khai với người có liên kết nhưng báo máy tìm kiếm không đưa vào kết quả (noindex). Thầy cô gỡ được.
export const certApiRouter = Router();
export const certPageRouter = Router();

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 300, // cả trường thường ra mạng bằng chung một địa chỉ IP
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Nhiều bạn đang tạo chứng nhận cùng lúc. Em thử lại sau vài phút nhé." },
});

const text = (min, max) => z.string().transform(cleanText).pipe(z.string().min(min).max(max));
const today = () => new Date().toISOString().slice(0, 10);
const Cert = z.object({
  kind: z.enum(["site", "route"]),
  id: z.string().regex(/^[a-z0-9-]{2,60}$/),
  name: text(2, 60).refine((s) => (s.match(/\p{L}/gu) || []).length >= 2),
  className: text(1, 30),
  school: text(2, 100).refine((s) => /\p{L}/u.test(s)),
  badge: z.enum(BADGE_NAMES),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => !Number.isNaN(Date.parse(d)) && d >= "2024-01-01" && d <= new Date(Date.now() + 86400000).toISOString().slice(0, 10)),
});
const FIELD_ERRORS = {
  name: "Em ghi họ và tên (2–60 ký tự, có chữ cái) trước khi chia sẻ.",
  className: "Em ghi lớp (tối đa 30 ký tự) trước khi chia sẻ.",
  school: "Em ghi tên trường (tối đa 100 ký tự) trước khi chia sẻ.",
};
const BAD_REQUEST = "Dữ liệu chứng nhận chưa đúng. Em tải lại trang rồi thử lại nhé.";
const NO_TABLE = "Chứng nhận chia sẻ chưa được tạo trên máy chủ. Thầy cô chạy lệnh: npm run db:init";

/** Địa chỉ gốc của trang: PUBLIC_URL nếu có (nên đặt khi chạy thật), không thì lấy theo yêu cầu đang đến. */
export function originOf(req) {
  if (config.publicUrl) return config.publicUrl;
  return `${req.protocol}://${req.get("host")}`;
}

const newSlug = () => crypto.randomBytes(8).toString("base64url").replace(/[-_]/g, "").slice(0, 10).padEnd(10, "x");
const SLUG = /^[A-Za-z0-9]{10}$/;

certApiRouter.post("/chung-nhan", limiter, async (req, res) => {
  const p = Cert.safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: FIELD_ERRORS[p.error.issues[0]?.path[0]] || BAD_REQUEST });
  const c = p.data;
  if (!certTargetExists(c.kind, c.id)) return res.status(400).json({ error: BAD_REQUEST });
  if (isRude(c.name, c.className, c.school)) {
    return res.status(400).json({ error: "Họ tên, lớp hoặc trường có từ chưa phù hợp. Em sửa lại rồi chia sẻ nhé." });
  }
  // Cùng một chứng nhận (cùng người, cùng ngày) bấm chia sẻ nhiều lần thì dùng lại một trang.
  const hash = crypto.createHash("sha256")
    .update(JSON.stringify([c.kind, c.id, c.name, c.className, c.school, c.badge, c.date])).digest("hex");
  try {
    const r = await query(
      `INSERT INTO shared_certificates (slug, content_hash, kind, target, name, class_name, school, badge, done_on)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (content_hash) DO UPDATE SET content_hash = EXCLUDED.content_hash
       RETURNING slug, removed`,
      [newSlug(), hash, c.kind, c.id, c.name, c.className, c.school, c.badge, c.date]);
    const row = r.rows[0];
    if (row.removed) return res.status(410).json({ error: "Thầy cô đã gỡ chứng nhận chia sẻ này. Em hỏi thầy cô nhé." });
    const url = `${originOf(req)}/chung-nhan/${row.slug}`;
    res.json({ slug: row.slug, url, image: `${url}.png` });
  } catch (err) {
    if (err.code === "42P01") return res.status(503).json({ error: NO_TABLE });
    throw err;
  }
});

// ---------- Trang chứng nhận và ảnh ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

async function findCert(slug) {
  if (!SLUG.test(slug)) return null;
  const r = await query(
    `SELECT slug, kind, target AS id, name, class_name AS "className", school, badge,
            to_char(done_on, 'YYYY-MM-DD') AS date, removed
       FROM shared_certificates WHERE slug = $1`, [slug]);
  const row = r.rows[0];
  if (!row || (!row.removed && !certTargetExists(row.kind, row.id))) return null;
  return row;
}

// Ảnh vẽ mất chừng 0,3 giây: giữ sẵn vài chục ảnh vừa vẽ trong bộ nhớ.
const cache = new Map();
const CACHE_MAX = 40;
function cachedPng(key, make) {
  if (cache.has(key)) {
    const v = cache.get(key);
    cache.delete(key);
    cache.set(key, v);
    return v;
  }
  const png = make();
  cache.set(key, png);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return png;
}
export function forgetCertImages(slug) {
  for (const key of cache.keys()) if (key.startsWith(`${slug}:`)) cache.delete(key);
}

function page(res, status, { title, body, head = "" }) {
  res.status(status).type("html").set("Cache-Control", "no-cache").send(`<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${head}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect fill='%238d2424' width='32' height='32'/%3E%3Crect fill='%23c6ae80' x='14' y='4' width='4' height='24'/%3E%3C/svg%3E">
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Be Vietnam Pro", "Segoe UI", system-ui, sans-serif; background: #f6efe4; color: #1b1512; line-height: 1.6; }
  main { max-width: 980px; margin: 0 auto; padding: 28px 18px 48px; }
  .top { font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #c8202b; font-size: .82rem; margin: 0 0 6px; }
  h1 { font-family: "Barlow Condensed", "Arial Narrow", sans-serif; font-size: clamp(1.8rem, 5vw, 2.8rem); line-height: 1.1; margin: 0 0 10px; }
  .lead { margin: 0 0 18px; color: #3d332e; }
  img { display: block; width: 100%; height: auto; border-radius: 6px; box-shadow: 0 10px 30px rgba(60, 20, 10, .18); background: #fffaf0; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 20px 0 8px; }
  .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 46px; padding: 10px 18px; border-radius: 8px;
         font-weight: 700; text-decoration: none; border: 2px solid #c8202b; color: #c8202b; background: #fff; }
  .btn-fb { background: #1877f2; border-color: #1877f2; color: #fff; }
  .btn-gold { background: #f5b800; border-color: #f5b800; color: #1b1512; }
  .btn:focus-visible { outline: 3px solid #1b1512; outline-offset: 2px; }
  .note { color: #6b5d55; font-size: .9rem; }
</style>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Be+Vietnam+Pro:wght@400;700&display=swap">
</head>
<body><main>${body}</main></body>
</html>`);
}

certPageRouter.get("/chung-nhan/:file", async (req, res, next) => {
  const m = /^([A-Za-z0-9]{10})(?:(-facebook)?\.png)?$/.exec(req.params.file);
  if (!m) return next();
  const [, slug, fb] = m;
  const isPng = req.params.file.endsWith(".png");
  let row;
  try {
    row = await findCert(slug);
  } catch (err) {
    if (err.code === "42P01") return res.status(503).type("text").send(NO_TABLE);
    throw err;
  }
  if (!row || row.removed) {
    if (isPng) return res.sendStatus(row ? 410 : 404);
    return page(res, row ? 410 : 404, {
      title: "Không tìm thấy chứng nhận · Nhà sử học trẻ Quảng Trị",
      head: '<meta name="robots" content="noindex">',
      body: `<p class="top">Nhà sử học trẻ Quảng Trị</p><h1>${row ? "Chứng nhận này đã được gỡ" : "Không tìm thấy chứng nhận"}</h1>
        <p class="lead">Em có thể tự khám phá 7 di tích Đất lửa Quảng Trị và nhận chứng nhận của riêng mình.</p>
        <p class="actions"><a class="btn btn-gold" href="/nha-su-hoc-tre.html">Bắt đầu Hành trình khám phá lịch sử</a></p>`,
    });
  }
  const origin = originOf(req);
  if (isPng) {
    const variant = fb ? "share" : "cert";
    const png = cachedPng(`${slug}:${variant}:${origin}`, () => renderCertPng(row, { origin, variant }));
    return res.type("png").set("Cache-Control", "public, max-age=86400").send(png);
  }

  const c = certContent(row);
  const url = `${origin}/chung-nhan/${slug}`;
  const ogTitle = `Chứng nhận: ${row.name} hoàn thành ${c.what}`;
  const desc = `Em ${row.name}${c.who ? ` (${c.who})` : ""} ${c.sentence} Nhà sử học trẻ Quảng Trị – Triển lãm số Đất lửa Quảng Trị.`;
  const alt = `Chứng nhận Nhà sử học trẻ Quảng Trị trao cho em ${row.name}: ${c.title}`;
  const share = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  const fileName = `chung-nhan-${row.id}.png`;
  page(res, 200, {
    title: `${ogTitle} · Nhà sử học trẻ Quảng Trị`,
    head: `<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Đất lửa Quảng Trị – Nhà sử học trẻ">
<meta property="og:locale" content="vi_VN">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(url)}-facebook.png">
<meta property="og:image:secure_url" content="${esc(url)}-facebook.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="${SHARE_SIZE.width}">
<meta property="og:image:height" content="${SHARE_SIZE.height}">
<meta property="og:image:alt" content="${esc(alt)}">${config.facebookAppId ? `
<meta property="fb:app_id" content="${esc(config.facebookAppId)}">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(ogTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(url)}-facebook.png">`,
    body: `<p class="top">Nhà sử học trẻ Quảng Trị</p>
      <h1>Chứng nhận: ${esc(row.name)}</h1>
      <p class="lead">Em <strong>${esc(row.name)}</strong>${c.who ? ` (${esc(c.who)})` : ""} ${esc(c.sentence)}</p>
      <img src="/chung-nhan/${slug}.png" width="${CERT_SIZE.width}" height="${CERT_SIZE.height}" alt="${esc(alt)}">
      <p class="actions">
        <a class="btn btn-fb" href="${esc(share)}" target="_blank" rel="noopener">Chia sẻ lên Facebook</a>
        <a class="btn" href="/chung-nhan/${slug}.png" download="${esc(fileName)}">Tải ảnh chứng nhận</a>
        <a class="btn btn-gold" href="/nha-su-hoc-tre.html">Em cũng muốn nhận chứng nhận</a>
      </p>
      <p class="note">Chứng nhận học tập của triển lãm số Đất lửa Quảng Trị, tạo từ tiến trình Hành trình khám phá lịch sử trên máy của người học.</p>`,
  });
});
