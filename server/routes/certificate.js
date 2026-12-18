import crypto from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { query, withTransaction } from "../db.js";
import { cleanText, isRude } from "../board-text.js";
import { certIdentityKey } from "../cert-identity.js";
import { BADGE_NAMES, CERT_KINDS, CERT_SIZE, SHARE_SIZE, badgeForStars, certContent, certTargetExists, footerFor, isLocalUrl, readJourneyIndex, renderCertPng } from "../cert-image.js";

// Chứng nhận chia sẻ lên Facebook.
// - Học sinh bấm "Chia sẻ lên Facebook": máy gửi họ tên, lớp, trường, chứng nhận nào, huy hiệu, ngày hoàn thành.
//   Máy chủ tự soạn câu chữ (không nhận chữ tùy ý), lưu một dòng và trả về địa chỉ trang /chung-nhan/<mã>.
// - Trang đó có thẻ Open Graph: Facebook hiện ảnh chứng nhận, tiêu đề mang họ tên học sinh và đoạn mô tả.
// - Ảnh vẽ trên máy chủ từ dữ liệu đã lưu, nên không ai mượn được trang để đăng ảnh khác.
// - Trang công khai với người có liên kết nhưng báo máy tìm kiếm không đưa vào kết quả (noindex). Thầy cô gỡ được.
// - Mỗi học sinh, mỗi chứng nhận chỉ một trang đang dùng (saveCert): bấm chia sẻ lại thì dùng lại trang cũ, không sinh trang trùng.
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
const siteIds = new Set(readJourneyIndex().sites.map((s) => s.id));
const Cert = z.object({
  kind: z.enum(CERT_KINDS),
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  name: text(2, 60).refine((s) => (s.match(/\p{L}/gu) || []).length >= 2),
  className: text(1, 30),
  school: text(2, 100).refine((s) => /\p{L}/u.test(s)),
  badge: z.enum(BADGE_NAMES),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => !Number.isNaN(Date.parse(d)) && d >= "2024-01-01" && d <= new Date(Date.now() + 86400000).toISOString().slice(0, 10)),
  // Dấu ấn lịch sử, Huy hiệu, Bảng vàng: các di tích đã ghi dấu ấn (hiện thành con dấu trên ảnh)
  sites: z.array(z.string()).max(siteIds.size).optional()
    .refine((a) => !a || (new Set(a).size === a.length && a.every((s) => siteIds.has(s)))),
  // Bảng vàng: chuỗi của máy đã ghi tên, để máy chủ lấy đúng họ tên và hạng đang lưu
  token: z.string().regex(/^[0-9a-f]{32,64}$/).optional(),
});
const ORDER_SITES = [...siteIds];
const LIVE = "NOT hidden AND NOT removed AND points > 0"; // giống server/routes/board.js
const FIELD_ERRORS = {
  name: "Em ghi họ và tên (2–60 ký tự, có chữ cái) trước khi chia sẻ.",
  className: "Em ghi lớp (tối đa 30 ký tự) trước khi chia sẻ.",
  school: "Em ghi tên trường (tối đa 100 ký tự) trước khi chia sẻ.",
};
const BAD_REQUEST = "Dữ liệu chứng nhận chưa đúng. Em tải lại trang rồi thử lại nhé.";
const NO_TABLE = "Chứng nhận chia sẻ chưa được tạo trên máy chủ. Thầy cô chạy lệnh: npm run db:init";

/**
 * Người xem đang mở trang bằng https? Sau Cloudflare hay proxy, đoạn đi vào máy chủ có thể chỉ là http (Cloudflare Tunnel,
 * SSL "Flexible", nginx không giữ chứng chỉ), nên xem thêm X-Forwarded-Proto và CF-Visitor do Cloudflare gửi kèm.
 * Ghi nhầm http thì Facebook gặp vòng chuyển hướng http → https và bài chia sẻ không có ảnh.
 */
function schemeOf(req) {
  if (req.protocol === "https") return "https";
  const forwarded = String(req.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase();
  let visitor = "";
  try { visitor = JSON.parse(req.get("cf-visitor") || "{}").scheme; } catch { /* tiêu đề hỏng: bỏ qua */ }
  return forwarded === "https" || visitor === "https" ? "https" : "http";
}

/** Địa chỉ gốc của trang: PUBLIC_URL nếu có (nên đặt khi chạy thật), không thì lấy theo yêu cầu đang đến. */
export function originOf(req) {
  if (config.publicUrl) return config.publicUrl;
  return `${schemeOf(req)}://${req.get("host")}`;
}

const newSlug = () => crypto.randomBytes(8).toString("base64url").replace(/[-_]/g, "").slice(0, 10).padEnd(10, "x");
const SLUG = /^[A-Za-z0-9]{10}$/;

/** Địa chỉ ghi trong liên kết chứng nhận: trang biết trước Facebook có đọc được liên kết không (PUBLIC_URL hay localhost). */
certApiRouter.get("/chung-nhan/dia-chi", (req, res) => {
  const origin = originOf(req);
  res.set("Cache-Control", "no-store").json({ origin, local: isLocalUrl(origin) });
});

certApiRouter.post("/chung-nhan", limiter, async (req, res) => {
  const p = Cert.safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: FIELD_ERRORS[p.error.issues[0]?.path[0]] || BAD_REQUEST });
  const c = p.data;
  if (!certTargetExists(c.kind, c.id)) return res.status(400).json({ error: BAD_REQUEST });
  const many = ["stamps", "badge", "board"].includes(c.kind);
  c.sites = many ? ORDER_SITES.filter((s) => c.sites?.includes(s)) : [];
  if (many && !c.sites.length) return res.status(400).json({ error: "Em cần ghi ít nhất một Dấu ấn lịch sử để nhận chứng nhận này." });
  if (c.kind === "badge" && c.badge !== BADGE_NAMES[Number(c.id) - 1]) return res.status(400).json({ error: BAD_REQUEST });
  try {
    let owner = null; // chứng nhận Bảng vàng: bản băm chuỗi của máy đã ghi tên
    if (c.kind === "board") {
      // Họ tên, lớp, trường, huy hiệu, số dấu ấn lấy từ Bảng vàng trên máy chủ, không lấy theo máy gửi (chứng nhận không ghi hạng).
      if (!c.token) return res.status(400).json({ error: "Em ghi tên lên Bảng vàng trước rồi mới nhận chứng nhận Bảng vàng." });
      owner = crypto.createHash("sha256").update(c.token).digest("hex");
      const b = await query(
        `SELECT name, class_name, school, stars, stamps FROM honor_board WHERE token_hash = $1 AND ${LIVE}`, [owner]);
      const row = b.rows[0];
      if (!row) return res.status(400).json({ error: "Tên của em chưa hiện trên Bảng vàng (chưa có điểm, đang ẩn hoặc đã gỡ), nên chưa nhận được chứng nhận Bảng vàng." });
      Object.assign(c, { name: row.name, className: row.class_name, school: row.school,
        badge: badgeForStars(row.stars) || c.badge, sites: c.sites.slice(0, row.stamps) });
      if (!c.sites.length) return res.status(400).json({ error: "Bảng vàng chưa có Dấu ấn lịch sử nào của em. Em ghi ít nhất một Dấu ấn, đợi máy gửi lên Bảng vàng rồi thử lại nhé." });
    }
    if (isRude(c.name, c.className, c.school)) {
      return res.status(400).json({ error: "Họ tên, lớp hoặc trường có từ chưa phù hợp. Em sửa lại rồi chia sẻ nhé." });
    }
    const row = await saveCert(c, certIdentityKey(c, owner));
    if (row.removed) return res.status(410).json({ error: "Thầy cô đã gỡ chứng nhận chia sẻ này. Em hỏi thầy cô nhé." });
    const url = `${originOf(req)}/chung-nhan/${row.slug}`;
    res.json({ slug: row.slug, url, image: `${url}.png` });
  } catch (err) {
    if (err.code === "42P01" || err.code === "42703" || err.code === "23514") return res.status(503).json({ error: NO_TABLE });
    throw err;
  }
});

// Dấu ấn lịch sử, Huy hiệu: dấu ấn gom cả các lần chia sẻ trước (máy ở trường, máy ở nhà), nên không ai làm chứng nhận
// của bạn khác ít dấu ấn đi được. Bảng vàng: chỉ chính máy đã ghi tên thay được, dấu ấn lấy đúng như Bảng vàng.
const MERGE_SITES = new Set(["stamps", "badge"]);

/**
 * Lưu chứng nhận: mỗi học sinh, mỗi chứng nhận một bản đang dùng (khóa nhận diện ở server/cert-identity.js).
 * - Chưa có: tạo trang mới.
 * - Đã có và câu chữ như cũ (chỉ khác ngày bấm, khác huy hiệu không in trên chứng nhận, hay ít dấu ấn hơn): dùng lại trang cũ, giữ ngày cũ.
 * - Có thêm dấu ấn, hay sửa cách viết họ tên, lớp, trường: tạo trang mới; các bản cũ ghi replaced_by = bản mới
 *   (liên kết cũ tự chuyển sang trang mới, ảnh cũ vẫn giữ cho bài đã đăng).
 * - Thầy cô đã gỡ: trả về dòng đã gỡ (báo 410).
 */
async function saveCert(c, key, retry = true) {
  try {
    return await withTransaction(async (db) => {
      const head = (await db.query(
        `SELECT id, slug, removed, name, class_name, school, sites FROM shared_certificates
          WHERE identity_key = $1 AND replaced_by IS NULL FOR UPDATE`, [key])).rows[0];
      if (head?.removed) return head;
      let sites = c.sites;
      if (head && MERGE_SITES.has(c.kind)) {
        const had = head.sites ? head.sites.split(",") : [];
        sites = ORDER_SITES.filter((s) => had.includes(s) || c.sites.includes(s));
      }
      if (head && head.name === c.name && head.class_name === c.className && head.school === c.school
        && head.sites === sites.join(",")) return head;
      // Bản mới: lấy mã dòng trước để các bản cũ chỉ sang được, rồi mới thêm (luôn chỉ một bản đang dùng).
      const { id } = (await db.query("SELECT nextval(pg_get_serial_sequence('shared_certificates', 'id'))::int AS id")).rows[0];
      if (head) await db.query("UPDATE shared_certificates SET replaced_by = $2 WHERE identity_key = $1", [key, id]);
      return (await db.query(
        `INSERT INTO shared_certificates (id, slug, identity_key, kind, target, name, class_name, school, badge, done_on, sites)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING slug, removed`,
        [id, newSlug(), key, c.kind, c.id, c.name, c.className, c.school, c.badge, c.date, sites.join(",")])).rows[0];
    });
  } catch (err) {
    // Hai lần bấm cùng lúc cùng tạo bản đầu tiên: lần sau thấy bản lần trước vừa tạo thì dùng lại.
    if (err.code === "23505" && retry) return saveCert(c, key, false);
    throw err;
  }
}

// ---------- Trang chứng nhận và ảnh ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

async function findCert(slug) {
  if (!SLUG.test(slug)) return null;
  // nextSlug: bản đã có bản mới thay (thêm dấu ấn, sửa họ tên…) thì trang chuyển sang bản mới
  const r = await query(
    `SELECT s.slug, s.kind, s.target AS id, s.name, s.class_name AS "className", s.school, s.badge,
            to_char(s.done_on, 'YYYY-MM-DD') AS date, s.removed, s.sites, s.rank, s.total,
            (SELECT h.slug FROM shared_certificates h WHERE h.id = s.replaced_by AND NOT h.removed) AS "nextSlug"
       FROM shared_certificates s WHERE s.slug = $1`, [slug]);
  const row = r.rows[0];
  if (row) row.sites = row.sites ? row.sites.split(",") : [];
  if (!row || (!row.removed && !certTargetExists(row.kind, row.id))) return null;
  return row;
}

// Ảnh: vẽ mất chừng 0,2–0,3 giây CPU (phần lớn là nén PNG, chạy ngoài luồng chính nên trang vẫn trả lời người khác).
// - Giữ sẵn vài chục ảnh vừa vẽ trong bộ nhớ; nhiều người cùng xin một ảnh chưa vẽ thì chỉ vẽ một lần.
// - Vẽ tối đa 2 ảnh cùng lúc, hàng chờ đầy thì báo bận (503) thay vì để máy chủ yếu quá tải.
// - Mỗi IP vẽ tối đa 120 ảnh mới / 10 phút (ảnh đã vẽ sẵn không tính): chặn kiểu xin hàng loạt ảnh để làm máy chủ treo.
const cache = new Map();
const CACHE_MAX = 40;
function cacheGet(key) {
  const png = cache.get(key);
  if (png) { cache.delete(key); cache.set(key, png); } // dùng gần đây thì giữ lâu hơn
  return png;
}
function cacheSet(key, png) {
  cache.set(key, png);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}
/** Quên ảnh đã vẽ của các trang này (thầy cô vừa gỡ). */
export function forgetCertImages(...slugs) {
  const prefixes = slugs.flat().map((slug) => `${slug}:`);
  for (const key of cache.keys()) if (prefixes.some((p) => key.startsWith(p))) cache.delete(key);
}

const DRAW_MAX = 2;
const DRAW_QUEUE = 20;
let drawingNow = 0;
const drawQueue = [];
async function inDrawSlot(fn) {
  while (drawingNow >= DRAW_MAX) {
    if (drawQueue.length >= DRAW_QUEUE) throw Object.assign(new Error("Máy chủ đang bận vẽ ảnh."), { busy: true });
    await new Promise((resolve) => drawQueue.push(resolve));
  }
  drawingNow++;
  try {
    return await fn();
  } finally {
    drawingNow--;
    drawQueue.shift()?.();
  }
}
const drawing = new Map(); // ảnh đang vẽ dở: các yêu cầu cùng lúc chờ chung
function drawPng(key, row, origin, variant) {
  if (!drawing.has(key)) {
    drawing.set(key, inDrawSlot(() => renderCertPng(row, { origin, variant }))
      .then((png) => { cacheSet(key, png); return png; })
      .finally(() => drawing.delete(key)));
  }
  return drawing.get(key);
}
const drawLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Em mở nhiều ảnh chứng nhận quá, thử lại sau vài phút nhé." },
});
const sendPng = (res, png) => res.type("png").set("Cache-Control", "public, max-age=86400").send(png);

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
  .note.warn { color: #8f1219; background: #fff3e6; border-left: 4px solid #c8202b; padding: 10px 14px; border-radius: 4px; }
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
    if (err.code === "42P01" || err.code === "42703") return res.status(503).type("text").send(NO_TABLE);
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
    // Ảnh của bản cũ vẫn là ảnh của bản ấy (bài đã đăng trên Facebook giữ đúng ảnh lúc đăng).
    const variant = fb ? "share" : "cert";
    const key = `${slug}:${variant}:${footerFor(origin)}`; // ảnh chỉ ghi tên miền, http hay https vẽ như nhau
    const ready = cacheGet(key);
    if (ready) return sendPng(res, ready);
    return drawLimiter(req, res, (err) => {
      if (err) return next(err);
      drawPng(key, row, origin, variant).then((png) => sendPng(res, png), (e) => {
        if (!e.busy) return next(e);
        res.status(503).set("Retry-After", "5").json({ error: "Máy chủ đang bận vẽ ảnh, thử lại sau ít giây." });
      });
    });
  }
  // Đã có bản mới thay (thêm dấu ấn, sửa họ tên…): liên kết cũ chuyển sang trang mới nhất.
  if (row.nextSlug) return res.set("Cache-Control", "no-cache").redirect(302, `/chung-nhan/${row.nextSlug}`);

  const c = certContent(row);
  const url = `${origin}/chung-nhan/${slug}`;
  const ogTitle = `Chứng nhận: ${row.name} ${c.doing}`;
  const desc = `Em ${row.name}${c.who ? ` (${c.who})` : ""} ${c.sentence} Nhà sử học trẻ Quảng Trị.`;
  const alt = `Chứng nhận Nhà sử học trẻ Quảng Trị: em ${row.name} ${c.sentence}`;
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
      ${isLocalUrl(origin) ? `<p class="note warn">Trang đang chạy ở địa chỉ “${esc(new URL(origin).host)}”, chỉ máy này hoặc mạng nội bộ mở được, nên Facebook chưa đọc được liên kết này.
        Tải ảnh chứng nhận rồi đăng ảnh lên Facebook; khi trang có địa chỉ trên mạng (https, đặt PUBLIC_URL), bài chia sẻ sẽ kèm ảnh và tiêu đề.</p>` : ""}
      <p class="actions">
        ${isLocalUrl(origin) ? "" : `<a class="btn btn-fb" href="${esc(share)}" target="_blank" rel="noopener">Chia sẻ lên Facebook</a>`}
        <a class="btn" href="/chung-nhan/${slug}.png" download="${esc(fileName)}">Tải ảnh chứng nhận</a>
        <a class="btn btn-gold" href="/nha-su-hoc-tre.html">Em cũng muốn nhận chứng nhận</a>
      </p>
      <p class="note">Chứng nhận của Nhà sử học trẻ Quảng Trị, tạo từ tiến trình Hành trình khám phá lịch sử trên máy của người học.</p>`,
  });
});
