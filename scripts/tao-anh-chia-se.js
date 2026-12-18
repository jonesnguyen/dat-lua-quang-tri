// Tạo ảnh chia sẻ 1200×630 (Facebook, Zalo hiện khi dán liên kết; Google có thể dùng làm ảnh thu nhỏ) và biểu tượng trang.
// Chạy lại khi đổi tên, khẩu hiệu hay hạng di tích, hoặc khi thêm di tích: npm run anh-chia-se
// - assets/images/chia-se/<mã di tích>.jpg cho trang di-tich.html?id=<mã> (máy chủ tự gắn, xem server/seo.js),
//   cùng ba ảnh chung: dat-lua-quang-tri.jpg (trang chủ, bài kiểm tra), hanh-trinh.jpg, nha-su-hoc-tre.jpg.
//   Ảnh chỉ có chữ và màu của trang, không dùng ảnh chụp di tích, để chia sẻ không vướng bản quyền ảnh.
// - favicon.ico (16, 32, 48 px) và apple-touch-icon.png (180 px) ở thư mục gốc, vẽ đúng hình favicon.svg:
//   nền đỏ, một vạch vàng đứng giữa. Google chỉ hiện biểu tượng trang có tệp riêng, khổ vuông bội số của 48 px.
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { ROOT, readJourneySites } from "../server/site.js";

const FONT_DIR = path.join(ROOT, "assets", "fonts");
for (const [file, family] of [
  ["BarlowCondensed-ExtraBold.ttf", "OG Title"],
  ["BeVietnamPro-Regular.ttf", "OG Text"],
  ["BeVietnamPro-SemiBold.ttf", "OG Text 600"],
  ["BeVietnamPro-Bold.ttf", "OG Text 700"],
]) GlobalFonts.registerFromPath(path.join(FONT_DIR, file), family);

const W = 1200;
const H = 630;
const C = { red: "#c8202b", gold: "#f5b800", sand: "#c6ae80", paper: "#fffaf0", soft: "#eadfce" };
const HOST = "datluaquangtri.com";

function wrap(ctx, text, maxW) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxW) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Tên lớn: vừa một dòng (chữ cao từ 76 px) thì để một dòng; dài hơn thì hai dòng, ngắt sau dấu "–" hoặc trước chữ "và"
 * nếu có, không thì ngắt cho hai dòng dài gần bằng nhau. Trả về cỡ chữ lớn nhất còn vừa khung.
 */
function titleLines(ctx, text, maxW) {
  const fits = (lines, size) => {
    ctx.font = `${size}px "OG Title"`;
    return lines.every((l) => ctx.measureText(l).width <= maxW);
  };
  for (let size = 118; size >= 76; size -= 2) if (fits([text], size)) return { size, lines: [text] };
  const words = text.split(" ");
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  const good = splits.filter(([a, b]) => a.endsWith("–") || b.startsWith("VÀ "));
  ctx.font = '100px "OG Title"';
  const widest = ([a, b]) => Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
  const lines = (good.length ? good : splits).reduce((x, y) => (widest(y) < widest(x) ? y : x));
  let size = 118;
  while (size > 56 && !fits(lines, size)) size -= 2;
  return { size, lines };
}

/** Một ảnh chia sẻ: dòng nhỏ phía trên, tên lớn, nhãn đỏ (hạng di tích), một câu giới thiệu, chân ảnh. */
function card({ kicker, title, pill, line, foot }) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#211613");
  bg.addColorStop(1, "#120c0a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.9, H * 1.1, 30, W * 0.9, H * 1.1, 760);
  glow.addColorStop(0, "rgba(200, 32, 43, 0.55)");
  glow.addColorStop(1, "rgba(200, 32, 43, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(198, 174, 128, 0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  const x = 132;
  const maxW = W - x - 100;
  ctx.textBaseline = "alphabetic";

  const { size, lines } = titleLines(ctx, title.toUpperCase(), maxW);
  ctx.font = `30px "OG Text"`;
  const said = line ? wrap(ctx, line, maxW).slice(0, 3) : [];

  // Xếp các khối từ trên xuống rồi canh giữa theo chiều dọc, phía trên chân ảnh
  const lead = Math.round(size * (lines.length > 1 ? 1.12 : 1)); // hai dòng: chừa chỗ cho dấu tiếng Việt
  const blocks = 30 + 22 + lines.length * lead + (pill ? 26 + 46 : 0) + (said.length ? 30 + said.length * 42 : 0);
  const top = Math.max(70, Math.round((H - 120 - blocks) / 2) + 20);
  let y = top;

  ctx.fillStyle = C.sand;
  ctx.fillRect(x - 44, top - 4, 10, blocks + 8); // vạch vàng như biểu tượng trang

  ctx.font = `24px "OG Text 700"`;
  ctx.letterSpacing = "5px";
  ctx.fillStyle = C.gold;
  ctx.fillText(kicker.toUpperCase(), x, (y += 24));
  ctx.letterSpacing = "0px";
  y += 6;

  ctx.font = `${size}px "OG Title"`;
  ctx.fillStyle = C.paper;
  y += 22;
  for (const l of lines) ctx.fillText(l, x, (y += lead) - Math.round(size * 0.12));

  if (pill) {
    y += 26;
    ctx.font = `20px "OG Text 700"`;
    ctx.letterSpacing = "2px";
    const text = pill.toUpperCase();
    const w = ctx.measureText(text).width + 36;
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.roundRect(x, y, w, 46, 23);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, x + 18, y + 31);
    ctx.letterSpacing = "0px";
    y += 46;
  }
  if (said.length) {
    y += 30;
    ctx.font = `30px "OG Text"`;
    ctx.fillStyle = C.soft;
    for (const l of said) ctx.fillText(l, x, (y += 42) - 10);
  }

  ctx.strokeStyle = "rgba(198, 174, 128, 0.4)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 44, H - 104);
  ctx.lineTo(W - 100, H - 104);
  ctx.stroke();
  ctx.font = `24px "OG Text 600"`;
  ctx.fillStyle = C.sand;
  ctx.fillText(foot, x - 44, H - 64);
  ctx.textAlign = "right";
  ctx.fillText(HOST, W - 100, H - 64);
  ctx.textAlign = "left";
  return canvas.toBuffer("image/jpeg", 90);
}

/** Biểu tượng trang khổ size×size: nền đỏ #8d2424, vạch vàng #c6ae80 (giống favicon.svg, khung 32×32). */
function icon(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  const k = size / 32;
  ctx.fillStyle = "#8d2424";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#c6ae80";
  ctx.fillRect(Math.round(14 * k), Math.round(4 * k), Math.round(4 * k), Math.round(24 * k));
  return canvas.toBuffer("image/png");
}

/** Tệp .ico chứa sẵn ảnh PNG (trình duyệt và Google đều đọc được). */
function ico(sizes) {
  const pngs = sizes.map(icon);
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((png, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], at);
    head.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], at + 1);
    head.writeUInt16LE(1, at + 4); // số mặt phẳng màu
    head.writeUInt16LE(32, at + 6); // số bit mỗi điểm ảnh
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs]);
}

const OUT = path.join(ROOT, "assets", "images", "chia-se");
fs.mkdirSync(OUT, { recursive: true });
const sites = readJourneySites();
const jobs = [
  {
    file: "dat-lua-quang-tri", kicker: "Triển lãm di tích lịch sử", title: "Đất lửa Quảng Trị",
    line: `Bản đồ ${sites.length} di tích, câu chuyện có thuyết minh, thử thách ba cấp, Dấu ấn lịch sử và Bảng vàng tuổi trẻ`,
    foot: "Bản đồ · Hành trình khám phá · Nhà sử học trẻ",
  },
  {
    file: "hanh-trinh", kicker: "Đất lửa Quảng Trị", title: "Hành trình khám phá lịch sử",
    line: "Câu chuyện có thuyết minh, dòng thời gian, giải mã manh mối, thử thách ba cấp và Dấu ấn lịch sử",
    foot: `${sites.length} di tích lịch sử Quảng Trị`,
  },
  {
    file: "nha-su-hoc-tre", kicker: "Đất lửa Quảng Trị", title: "Nhà sử học trẻ Quảng Trị",
    line: "Dấu ấn lịch sử, Huy hiệu nhà sử học trẻ, Bảng vàng tuổi trẻ Quảng Trị và chứng nhận",
    foot: "Hành trình khám phá lịch sử",
  },
  ...sites.map((s) => ({
    file: s.id, kicker: "Đất lửa Quảng Trị", title: s.name, pill: s.rank, line: s.tagline, foot: "Hành trình khám phá lịch sử",
  })),
];
for (const job of jobs) {
  const jpg = card(job);
  fs.writeFileSync(path.join(OUT, `${job.file}.jpg`), jpg);
  console.log(`assets/images/chia-se/${job.file}.jpg  ${Math.round(jpg.length / 1024)} KB`);
}
fs.writeFileSync(path.join(ROOT, "favicon.ico"), ico([16, 32, 48]));
fs.writeFileSync(path.join(ROOT, "apple-touch-icon.png"), icon(180));
console.log("favicon.ico (16, 32, 48 px), apple-touch-icon.png (180 px)");
