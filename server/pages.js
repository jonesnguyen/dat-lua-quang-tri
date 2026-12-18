// Gửi các trang HTML kèm mã phiên bản cho CSS và JS.
// Cloudflare cho trình duyệt giữ file JS/CSS 4 giờ (max-age=14400) dù máy chủ đặt max-age=0, nên sau khi đưa bản mới
// lên VPS, ai đã mở trang trước đó vẫn chạy file cũ. Máy chủ gắn ?v=<mã nội dung> vào mọi file .js/.css trong trang
// (web/journey.js → web/journey.js?v=3f9a1c2b7d): sửa file nào thì đường dẫn file đó đổi, trình duyệt và Cloudflare
// tải ngay bản mới. Mã tính từ nội dung file nên không phải tự tăng số phiên bản; còn trang HTML thì luôn hỏi lại máy chủ.
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { ROOT } from "./site.js";

/**
 * File ở thư mục gốc mà máy chủ phục vụ, ngoài web/ và assets/: mã trang, và các tệp cho máy tìm kiếm, trình duyệt
 * (robots.txt, sitemap.xml, tìm trên thanh địa chỉ, biểu tượng trang; xem README mục Tìm trên Google).
 */
export const ROOT_FILES = ["style.css", "main.js", "map.js",
  "robots.txt", "sitemap.xml", "opensearch.xml", "favicon.ico", "favicon.svg", "apple-touch-icon.png"];
/** Kiểu nội dung riêng cho file ở thư mục gốc (file khác lấy theo đuôi tên) */
export const ROOT_TYPES = { "opensearch.xml": "application/opensearchdescription+xml" };

const memo = new Map();
/** Đọc file một lần rồi nhớ; file đổi (thời điểm sửa hoặc kích thước khác) thì đọc lại, không cần khởi động lại máy chủ. */
async function remember(kind, file, make) {
  const s = await stat(file);
  const key = `${s.mtimeMs}:${s.size}`;
  const hit = memo.get(`${kind}:${file}`);
  if (hit?.key === key) return hit.value;
  const value = make(await readFile(file));
  memo.set(`${kind}:${file}`, { key, value });
  return value;
}

/** Mã phiên bản của một file: 10 ký tự đầu SHA-1 của nội dung; không đọc được thì null. */
export async function fileVersion(file) {
  try {
    return await remember("v", file, (buf) => createHash("sha1").update(buf).digest("hex").slice(0, 10));
  } catch {
    return null;
  }
}

/**
 * Đường dẫn ghi trong trang → file trên đĩa. Các trang đều mở ở gốc trang web (/di-tich, /kiem-tra...),
 * nên "web/journey.js" là /web/journey.js. Chỉ nhận file .js/.css trong web/, assets/ hoặc ROOT_FILES.
 */
export function assetFile(url, root = ROOT) {
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) return null; // https:, data:, //cdn...
  let rel;
  try {
    rel = path.posix.normalize(decodeURI(url.split(/[?#]/)[0]).replace(/^\.?\//, ""));
  } catch {
    return null;
  }
  if (!/\.(m?js|css)$/i.test(rel) || rel.startsWith("../")) return null;
  if (!rel.startsWith("web/") && !rel.startsWith("assets/") && !ROOT_FILES.includes(rel)) return null;
  return path.join(root, rel);
}

/** Gắn (hoặc thay) tham số v= trong đường dẫn, giữ nguyên tham số khác và phần #. */
export function withVersion(url, v) {
  const [, base, query = "", hash = ""] = url.match(/^([^?#]*)(?:\?([^#]*))?(#.*)?$/);
  const params = query.split("&").filter((p) => p && !p.startsWith("v="));
  return `${base}?${[...params, `v=${v}`].join("&")}${hash}`;
}

const TAG = /<(?:script|link)\b[^>]*>/gi;
const ATTR = /\s(?:src|href)\s*=\s*"([^"]*)"/i;

/** Gắn mã phiên bản vào mọi <script src> và <link href> trỏ tới file .js/.css của trang. */
export async function addVersions(html, root = ROOT) {
  const urls = new Set();
  for (const tag of html.match(TAG) || []) {
    const url = tag.match(ATTR)?.[1];
    if (url && assetFile(url, root)) urls.add(url);
  }
  const versions = new Map();
  await Promise.all([...urls].map(async (url) => {
    const v = await fileVersion(assetFile(url, root));
    if (v) versions.set(url, v);
  }));
  return html.replace(TAG, (tag) => tag.replace(ATTR, (attr, url) => (
    versions.has(url) ? attr.replace(`"${url}"`, () => `"${withVersion(url, versions.get(url))}"`) : attr
  )));
}

/**
 * Express: gửi trang HTML (đường dẫn tính từ thư mục gốc mã nguồn) đã gắn mã phiên bản; trình duyệt luôn hỏi lại máy chủ.
 * transform(html, req), nếu có, sửa trang theo từng yêu cầu, vd thẻ tìm kiếm riêng từng di tích (server/seo.js).
 */
export function sendPage(rel, root = ROOT, transform = null) {
  const file = path.join(root, rel);
  return async (req, res) => {
    const html = await remember("html", file, (buf) => buf.toString("utf8"));
    res.set("Cache-Control", "no-cache"); // trang không đổi thì trình duyệt chỉ nhận 304 (ETag)
    res.type("html").send(await addVersions(transform ? transform(html, req) : html, root));
  };
}
