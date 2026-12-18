// Chứng nhận Nhà sử học trẻ Quảng Trị trên máy chủ: soạn câu chữ và vẽ ảnh PNG cho trang chia sẻ Facebook.
// Ảnh vẽ bằng đúng hàm draw() của web/anh-chung-nhan.js (trình duyệt cũng dùng), phông chữ để sẵn trong assets/fonts.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { ROOT } from "./site.js";

const FONT_DIR = path.join(ROOT, "assets", "fonts");
// Mỗi độ đậm một tên riêng: thư viện vẽ không tự chọn đúng tệp khi nhiều độ đậm chung một tên họ phông.
const FONTS = [
  ["BarlowCondensed-ExtraBold.ttf", "DLQT Serif 800"],
  ["BarlowCondensed-Bold.ttf", "DLQT Serif 700"],
  ["BeVietnamPro-Regular.ttf", "DLQT Sans 400"],
  ["BeVietnamPro-SemiBold.ttf", "DLQT Sans 600"],
  ["BeVietnamPro-Bold.ttf", "DLQT Sans 700"],
];
function fontFor(weight, family) {
  if (family.includes("Barlow")) return `"DLQT Serif ${Number(weight) >= 800 ? 800 : 700}"`;
  const w = Number(weight);
  return `"DLQT Sans ${w >= 700 ? 700 : w >= 600 ? 600 : 400}"`;
}

// Khớp BADGES trong web/journey-store.js: huy hiệu lên theo tổng số sao.
export const BADGE_NAMES = ["Người khám phá", "Người am hiểu", "Nhà sử học trẻ"];
export const BADGE_MIN_STARS = [1, 7, 14];
export const badgeForStars = (stars) => BADGE_NAMES[BADGE_MIN_STARS.filter((m) => stars >= m).length - 1] || "";

let painter = null;
/** Nạp phông và hàm vẽ một lần. Chạy file của trang trong vùng riêng (vm), chỉ đưa cho nó một đối tượng window rỗng. */
function loadPainter() {
  if (painter) return painter;
  for (const [file, family] of FONTS) GlobalFonts.registerFromPath(path.join(FONT_DIR, file), family);
  const sandbox = { window: {}, Math, Promise, Error, setTimeout };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web", "anh-chung-nhan.js"), "utf8"), sandbox, { filename: "anh-chung-nhan.js" });
  painter = sandbox.window.DLQT_CERT_IMAGE;
  painter.fontFor = fontFor;
  return painter;
}

let journeyIndex = null;
export function readJourneyIndex() {
  journeyIndex ??= JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "data", "hanh-trinh", "index.json"), "utf8"));
  return journeyIndex;
}

// Giống web/nha-su-hoc-tre.js: "10A1" → "Lớp 10A1", "THPT Đông Hà" → "Trường THPT Đông Hà".
const classLabel = (c) => (/^lớp(\s|$)/iu.test(c) ? c : `Lớp ${c}`);
const schoolLabel = (s) => (/^trường(\s|$)/iu.test(s) ? s : `Trường ${s}`);
const viDate = (iso) => iso.split("-").reverse().join("/");

export const CERT_KINDS = ["site", "route", "stamps", "badge", "board"];

/**
 * Có chứng nhận này không.
 * - site: mã di tích; route: mã tuyến;
 * - stamps "dau-an": Dấu ấn lịch sử; badge "1" | "2" | "3": Huy hiệu nhà sử học trẻ; board "bang-vang": Bảng vàng.
 */
export function certTargetExists(kind, id, idx = readJourneyIndex()) {
  if (kind === "site") return idx.sites.some((s) => s.id === id);
  if (kind === "route") return idx.routes.some((r) => r.id === id);
  if (kind === "stamps") return id === "dau-an";
  if (kind === "badge") return ["1", "2", "3"].includes(id);
  if (kind === "board") return id === "bang-vang";
  return false;
}

/**
 * Câu chữ của chứng nhận, khớp với certData() trong web/nha-su-hoc-tre.js.
 * Chứng nhận ghi đơn giản: họ tên, lớp, trường, "Đã đạt danh hiệu" (label) và danh hiệu hoàn thành tương ứng (title);
 * dưới cùng chỉ ghi ngày, không ghi điểm số, hạng. Bảng vàng ghi hành trình khám phá đã hoàn thành như Dấu ấn lịch sử.
 * c: { kind, id, name, className, school, badge, date: "YYYY-MM-DD", sites: [mã di tích] (stamps, badge, board) }
 * sentence: câu sau họ tên khi chia sẻ (mô tả trên Facebook). doing: phần sau họ tên trong tiêu đề Facebook ("Chứng nhận: <họ tên> <doing>").
 */
export function certContent(c, idx = readJourneyIndex()) {
  const site = (sid) => idx.sites.find((s) => s.id === sid);
  let sites;
  let title;
  const label = "Đã đạt danh hiệu";
  let list = ""; // di tích đã ghi dấu ấn, chỉ thêm vào câu mô tả khi chưa đủ cả bảy
  let doing;
  if (c.kind === "site") {
    const s = site(c.id);
    sites = [s];
    title = `Hoàn thành hành trình khám phá ${s.name}`;
    doing = `hoàn thành hành trình khám phá di tích ${s.name}`;
  } else if (c.kind === "route") {
    const route = idx.routes.find((r) => r.id === c.id);
    sites = route.stops.map(site).filter(Boolean);
    const all = sites.length === idx.sites.length;
    title = all ? "Hoàn thành Hành trình khám phá lịch sử" : `Hoàn thành tuyến “${route.name}”`;
    doing = all ? `hoàn thành trọn Hành trình khám phá lịch sử ${sites.length} di tích Đất lửa Quảng Trị` : `hoàn thành tuyến khám phá “${route.name}”`;
  } else {
    sites = (c.sites || []).map(site).filter(Boolean);
    const n = sites.length;
    const all = n === idx.sites.length;
    if (c.kind === "badge") {
      title = c.badge;
      doing = `đạt Huy hiệu nhà sử học trẻ “${c.badge}”`;
    } else {
      // Dấu ấn lịch sử và Bảng vàng: hành trình khám phá đã hoàn thành, khớp các Dấu ấn trên chứng nhận;
      // mới có một di tích thì ghi thẳng tên di tích. Bảng vàng không ghi hạng.
      title = n === 1 ? `Hoàn thành hành trình khám phá ${sites[0].name}` : `Hoàn thành hành trình khám phá ${all ? `cả ${n}` : n} di tích`;
      if (n > 1 && !all) list = sites.map((s) => s.name).join(", ");
      const where = n === 1 ? sites[0].name : all ? `cả ${n} di tích của Đất lửa Quảng Trị` : `${n} di tích`;
      doing = c.kind === "stamps" ? `ghi Dấu ấn lịch sử tại ${where}` : `hoàn thành hành trình khám phá ${where}`;
    }
  }
  const who = [c.className && classLabel(c.className), c.school && schoolLabel(c.school)].filter(Boolean).join(" · ");
  return {
    label, title, who, doing, sites,
    sentence: certSentence(c.kind, label, title, list),
    meta: `Ngày ${viDate(c.date)}`,
  };
}

/** Câu sau họ tên, giống certSentence() trong web/nha-su-hoc-tre.js: "đã đạt danh hiệu hoàn thành hành trình khám phá …". */
function certSentence(kind, label, title, list) {
  const named = kind === "badge" ? `“${title}” trong Hành trình khám phá lịch sử` : title.replace(/^Hoàn thành /, "hoàn thành ");
  return `${label.charAt(0).toLowerCase()}${label.slice(1)} ${named}${list ? `: ${list}` : ""}.`;
}

/**
 * Địa chỉ chỉ máy này hoặc mạng nội bộ mở được (localhost, 127.0.0.1, 192.168…, 10…, tên máy không có dấu chấm).
 * Facebook không vào được những địa chỉ này nên không lấy được ảnh, tiêu đề của trang chứng nhận.
 * Giống isLocalHost() trong web/nha-su-hoc-tre.js.
 */
export function isLocalUrl(origin) {
  let host = "";
  try {
    host = new URL(origin).hostname;
  } catch { /* không có địa chỉ */ }
  return !host || /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.endsWith(".local") || !host.includes(".");
}

/** Dòng nhỏ cuối ảnh: địa chỉ trang khi chạy trên mạng thật; ở máy này, mạng trường thì để trống. */
export function footerFor(origin) {
  return isLocalUrl(origin) ? "" : new URL(origin).host;
}

export const CERT_SIZE = { width: 1600, height: 1000 };
// Ảnh Facebook hiện khi đăng liên kết: khung ngang 1,91 : 1 (1910×1000) để Facebook không cắt mất đầu, chân chứng nhận.
export const SHARE_SIZE = { width: 1910, height: 1000 };

/**
 * Vẽ ảnh PNG (trả về Promise<Buffer>). variant "cert": đúng ảnh chứng nhận 1600×1000 (như ảnh tải về trên trang);
 * "share": chứng nhận đặt giữa nền đỏ 1910×1000 cho bản xem trước của Facebook.
 */
export async function renderCertPng(c, { origin = "", variant = "cert" } = {}) {
  const p = loadPainter();
  const content = certContent(c);
  const d = {
    kicker: "Nhà sử học trẻ Quảng Trị", name: c.name, who: content.who, label: content.label, title: content.title,
    seals: content.sites.map((s) => s.short), meta: content.meta, footer: footerFor(origin),
  };
  if (variant !== "share") {
    const canvas = createCanvas(p.width, p.height);
    p.draw(canvas.getContext("2d"), d);
    return canvas.encode("png"); // nén PNG ngoài luồng chính, máy chủ vẫn trả lời yêu cầu khác trong lúc chờ
  }
  const { width: W, height: H } = SHARE_SIZE;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#a3161f");
  bg.addColorStop(1, "#6e0d13");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const scale = 0.94;
  ctx.save();
  ctx.translate((W - p.width * scale) / 2, (H - p.height * scale) / 2);
  ctx.scale(scale, scale);
  ctx.shadowColor = "rgba(0, 0, 0, .35)";
  ctx.shadowBlur = 30;
  ctx.fillStyle = "#fffaf0";
  ctx.fillRect(0, 0, p.width, p.height);
  ctx.shadowColor = "transparent";
  p.draw(ctx, d);
  ctx.restore();
  return canvas.encode("png");
}
