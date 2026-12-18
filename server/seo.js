// Thẻ cho máy tìm kiếm (Google) và mạng xã hội ở trang Hành trình khám phá của từng di tích: di-tich.html?id=<mã>.
// - Trang tĩnh di-tich.html chỉ có thẻ chung. Máy chủ thay tiêu đề, mô tả, địa chỉ chuẩn (canonical), ảnh chia sẻ theo
//   di tích và thêm dữ liệu có cấu trúc (JSON-LD), để Google, Facebook, Zalo thấy đúng tên di tích ngay khi đọc trang,
//   không phải chờ chạy JavaScript.
// - Địa chỉ chuẩn luôn ở tên miền chính thức SITE_URL, không theo PUBLIC_URL (có lúc là địa chỉ tạm để thử chia sẻ).
//   Đổi tên miền: sửa SITE_URL và thay "https://datluaquangtri.com" trong các trang HTML, robots.txt, sitemap.xml,
//   opensearch.xml (test/seo.test.js kiểm tra các nơi này khớp nhau).
import fs from "node:fs";
import path from "node:path";
import { ROOT, readJourneySites } from "./site.js";

export const SITE_URL = "https://datluaquangtri.com";
export const SITE_NAME = "Đất lửa Quảng Trị";
/** Ảnh chia sẻ chung khi di tích chưa có ảnh riêng (ảnh tạo bằng npm run anh-chia-se) */
const SHARE_DIR = "assets/images/chia-se";

const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const text = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** JSON trong thẻ <script>: đổi "<" để nội dung không thể đóng thẻ sớm */
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

let cache = null;
/** Dữ liệu di tích theo mã; đọc lại sau 1 phút, nên sửa nội dung di tích xong không phải khởi động lại máy chủ. */
function sitesById() {
  if (!cache || Date.now() - cache.at > 60_000) {
    cache = { at: Date.now(), byId: new Map(readJourneySites().map((s) => [s.id, s])) };
  }
  return cache.byId;
}

/** Tiêu đề, mô tả, địa chỉ chuẩn, ảnh chia sẻ và JSON-LD của trang một di tích; mã không có thì null. */
export function journeyMeta(id) {
  const s = typeof id === "string" ? sitesById().get(id) : null;
  if (!s) return null;
  const url = `${SITE_URL}/di-tich.html?id=${encodeURIComponent(s.id)}`;
  const own = `${SHARE_DIR}/${s.id}.jpg`;
  const image = `${SITE_URL}/${fs.existsSync(path.join(ROOT, own)) ? own : `${SHARE_DIR}/hanh-trinh.jpg`}`;
  const description = `${s.name}: ${s.tagline}. Câu chuyện có thuyết minh, dòng thời gian, giải mã manh mối, thử thách ba cấp và Dấu ấn lịch sử.`;
  return {
    title: `${s.name} — Hành trình khám phá lịch sử`, // giống document.title do web/journey.js đặt khi mở di tích
    description,
    url,
    image,
    imageAlt: `${s.name}: ${s.tagline}`,
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": ["TouristAttraction", "LandmarksOrHistoricalBuildings"],
        name: s.name,
        description,
        url,
        image,
        address: { "@type": "PostalAddress", addressRegion: "Quảng Trị", addressCountry: "VN" },
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "Hành trình khám phá lịch sử", item: `${SITE_URL}/di-tich.html` },
          { "@type": "ListItem", position: 3, name: s.name, item: url },
        ],
      },
    ],
  };
}

/** Thay các thẻ chung trong <head> bằng thẻ riêng; thẻ nào không có trong trang thì bỏ qua. */
export function applyMeta(html, m) {
  const put = (re, value) => {
    html = html.replace(re, (_, before, after) => before + value + after);
  };
  put(/(<title>)[^<]*(<\/title>)/, text(m.title));
  put(/(<meta name="description" content=")[^"]*(")/, attr(m.description));
  put(/(<link rel="canonical" href=")[^"]*(")/, attr(m.url));
  put(/(<meta property="og:title" content=")[^"]*(")/, attr(m.title));
  put(/(<meta property="og:description" content=")[^"]*(")/, attr(m.description));
  put(/(<meta property="og:url" content=")[^"]*(")/, attr(m.url));
  put(/(<meta property="og:image" content=")[^"]*(")/, attr(m.image));
  put(/(<meta property="og:image:alt" content=")[^"]*(")/, attr(m.imageAlt));
  if (m.jsonLd) html = html.replace("</head>", () => `  ${m.jsonLd.map(jsonLd).join("\n  ")}\n</head>`);
  return html;
}

/** Trang di-tich.html: có ?id=<mã di tích> thì đổi thẻ theo di tích đó; không có mã, mã lạ thì giữ thẻ chung. */
export function journeyPage(html, req) {
  try {
    const meta = journeyMeta(req.query?.id);
    return meta ? applyMeta(html, meta) : html;
  } catch (err) {
    console.error(`Không đọc được dữ liệu di tích để ghi thẻ tìm kiếm: ${err.message}`);
    return html;
  }
}
