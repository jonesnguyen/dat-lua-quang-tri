// Đọc index.html để lấy: danh sách di tích, câu hỏi ôn tập, và văn bản làm nguồn kiến thức cho chatbot.
// Nhờ vậy khi nhóm sửa nội dung trang, chatbot và ngân hàng câu hỏi dùng đúng nội dung mới.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * File này có phải là file được chạy trực tiếp (node file.js) không.
 * So sánh đường dẫn thay cho `file://${argv[1]}`: cách cũ sai trên Windows và khi thư mục có dấu cách,
 * khiến `npm start` thoát ngay mà không mở máy chủ.
 */
export function isMainModule(metaUrl) {
  if (!process.argv[1]) return false;
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  return norm(fileURLToPath(metaUrl)) === norm(process.argv[1]);
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…" };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function readIndexHtml(file = path.join(ROOT, "index.html")) {
  return fs.readFileSync(file, "utf8");
}

/** Danh sách di tích: <article class="exhibit" id="..."> ... <h3>Tên</h3> */
export function extractMonuments(html) {
  const southStart = html.indexOf('id="quang-tri"');
  const out = [];
  const re = /<article class="exhibit[^"]*" id="([^"]+)">([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(html))) {
    const h3 = m[2].match(/<h3[^>]*>([\s\S]*?)<\/h3>/);
    out.push({
      id: m[1],
      name: h3 ? stripTags(h3[1]) : m[1],
      region: southStart !== -1 && m.index > southStart ? "nam" : "bac",
      sort_order: out.length + 1,
    });
  }
  return out;
}

/** Câu hỏi ôn tập trong <div class="quiz"> của mỗi di tích */
export function extractReviewQuestions(html) {
  const out = [];
  const re = /<article class="exhibit[^"]*" id="([^"]+)">([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(html))) {
    const quiz = m[2].match(/<div class="quiz">([\s\S]*?)<\/ol>/);
    if (!quiz) continue;
    for (const li of quiz[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
      const prompt = stripTags(li[1]);
      if (prompt) out.push({ monument_id: m[1], prompt });
    }
  }
  return out;
}

/**
 * Văn bản nguồn cho chatbot: phần <main> của trang, bỏ ảnh/script/style,
 * chèn mốc [#id] ở đầu mỗi mục để AI chỉ được học sinh tới đúng mục.
 */
export function extractKnowledge(html) {
  let body = html;
  const start = body.indexOf("<main");
  const end = body.lastIndexOf("</main>");
  if (start !== -1 && end !== -1) body = body.slice(start, end);
  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<img[^>]*>/gi, " ")
    // Phần chỉ để điều hướng (chọn hành trình, tuyến khám phá), không phải tư liệu
    .replace(/<section class="journey-band"[\s\S]*?<\/section>/gi, " ")
    .replace(/<a class="journey-cta"[^>]*>[^<]*<\/a>/gi, " ")
    .replace(/<div class="routes"[^>]*><\/div>/gi, " ")
    .replace(/<(section|article|header|div)\b[^>]*\sid="([^"]+)"[^>]*>/gi, "\n\n[#$2]\n")
    .replace(/<(h[1-6])[^>]*>/gi, "\n## ")
    .replace(/<\/(p|li|h[1-6]|tr|figcaption|dt|dd)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(body)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Dữ liệu Hành trình khám phá lịch sử: mỗi di tích một file assets/data/hanh-trinh/<id>.json, thứ tự theo index.json */
export function readJourneySites(dir = path.join(ROOT, "assets", "data", "hanh-trinh")) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
  return read("index.json").sites.map(({ id }) => read(`${id}.json`));
}

/**
 * Số dấu ấn, sao và điểm cao nhất một người có thể đạt; Bảng vàng dùng để chặn số vô lý.
 * Cách tính điểm phải khớp LEVELS và CLUE_POINTS trong web/journey-store.js (test/bang-vang.test.js kiểm tra).
 */
export function journeyLimits(sites = readJourneySites()) {
  const points = (s) => s.mystery.clues.length * 10 + 30 // manh mối, giải mã đúng ngay lần đầu
    + s.quiz.level1.length * 15 + 80 + s.quiz.level3.length * 30; // ba cấp thử thách
  return { stamps: sites.length, stars: sites.length * 3, points: sites.reduce((sum, s) => sum + points(s), 0) };
}

/** Câu trắc nghiệm trong Hành trình khám phá lịch sử (cấp 1, cấp 3 và câu bí ẩn) để đưa vào ngân hàng câu hỏi */
export function readJourneyQuestions(sites = readJourneySites()) {
  return sites.flatMap((s) => {
    const all = [...s.quiz.level1, ...s.quiz.level3, { ...s.mystery, q: s.mystery.question }];
    return all.map((q) => ({
      monument_id: s.id, prompt: q.q, choices: q.choices, answer_index: q.answer, explanation: q.explain || null,
    }));
  });
}

/**
 * Ngân hàng câu hỏi của bài kiểm tra: db/cau-hoi-kiem-tra/<id>.json, mỗi di tích 30 câu, mỗi đề rút ngẫu nhiên 10 câu.
 * Để trong db/ (không phục vụ ra ngoài) vì có đáp án.
 */
export function readTestQuestions(ids = readJourneySites().map((s) => s.id), dir = path.join(ROOT, "db", "cau-hoi-kiem-tra")) {
  return ids.flatMap((id) => {
    const file = JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), "utf8"));
    return file.questions.map((q) => ({
      seed_key: q.id, monument_id: file.monument, prompt: q.q, choices: q.choices, answer_index: q.answer, explanation: q.explain,
    }));
  });
}

/** Tài liệu bổ sung do nhóm đặt trong thư mục knowledge/ (*.md, *.txt) */
export function readExtraKnowledge(dir = path.join(ROOT, "knowledge")) {
  if (!fs.existsSync(dir)) return "";
  return fs.readdirSync(dir)
    .filter((f) => /\.(md|txt)$/i.test(f) && f.toLowerCase() !== "readme.md")
    .sort()
    .map((f) => `\n\n=== Tài liệu: ${f} ===\n${fs.readFileSync(path.join(dir, f), "utf8").trim()}`)
    .join("");
}
