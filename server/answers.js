// Bộ câu trả lời soạn sẵn (knowledge/tra-loi-san.md): nhận ra câu hỏi của học sinh trùng hoặc gần giống câu đã soạn
// để trả lời ngay, không phải chờ mô hình AI (trên máy chủ nhỏ, một câu mới có thể mất hàng chục giây).
// Nguyên tắc: thà không nhận ra (chuyển cho AI) còn hơn trả lời nhầm câu.
import fs from "node:fs";
import path from "node:path";
import { fold } from "./retrieval.js";

/** Tên gọi của từng di tích (đã bỏ dấu). Câu hỏi nhắc tên nào thì chỉ xét câu trả lời của di tích đó. */
const NAMES = {
  "trung-thuan": ["chien khu trung thuan", "thung lung trung thuan", "trung thuan", "chien khu"],
  "ben-pha-gianh": ["ben pha gianh", "pha gianh", "cang gianh", "song gianh", "ben gianh", "gianh"],
  "hang-tam": ["hang tam co", "hang tam", "tam co", "duong 20 quyet thang", "duong 20"],
  "duong-truong-son": ["he thong duong truong son duong ho chi minh", "duong truong son", "duong ho chi minh", "duong mon ho chi minh", "truong son", "doan 559", "559"],
  "thanh-co": ["thanh co quang tri", "co thanh quang tri", "thanh quang tri", "thanh co", "co thanh"],
  "hien-luong": ["doi bo hien luong ben hai", "hien luong ben hai", "cau hien luong", "hien luong", "ben hai"],
  "vinh-moc": ["dia dao vinh moc va he thong lang ham vinh linh", "dia dao vinh moc", "lang ham vinh linh", "lang ham vinh moc", "vinh moc", "vinh linh", "dia dao"],
};

// Các cách nói cùng nghĩa, đổi về một từ chung trước khi so sánh. Cụm dài đặt trước cụm ngắn.
const SAME = [
  [/\b(mat bao nhieu thoi gian|trong bao lau|mat bao lau|bao lau|ngay thang nam nao|thoi gian nao|thoi diem nao|khi nao|nam nao|ngay nao|thang nao|luc nao|bao gio|hoi nao|tu bao gio|nam may|ngay may)\b/g, " q_when "],
  [/\b(nam o dau|o dau|cho nao|noi nao|dia chi|vi tri nao|o vi tri nao|xa nao|phuong nao|huyen nao|o xa nao|dau vay)\b/g, " q_where "],
  [/\b(nham muc dich gi|de lam gi|dung lam gi|co tac dung gi|chuc nang gi|co chuc nang gi|nhiem vu gi|lam nhiem vu gi)\b/g, " q_use "],
  [/\b(vi sao|tai sao|ly do gi|ly do|vi dau|sao lai|sao ma|do dau)\b/g, " q_why "],
  [/\b(bao nhieu|may|so luong)\b/g, " q_count "],
  [/\b(nguoi nao|do ai|nhung ai|ai la nguoi|ai)\b/g, " q_who "],
  [/\b(nhu the nao|the nao|ra sao|cach nao|nhu nao)\b/g, " q_how "],
  [/\b(la gi|nghia la gi|gi)\b/g, " q_what "],
  [/\b(hy sinh|hi sinh|thiet mang|tu vong|bi chet|chet|mat mang|ngã xuong)\b/g, " hysinh "],
  [/\b(em be|tre em|dua tre|dua be|tre so sinh|be)\b/g, " embe "],
  [/\b(chao doi|duoc sinh|sinh ra|ra doi|de ra)\b/g, " sinhra "],
  [/\b(xay dung|xay cat|duoc xay|xay)\b/g, " xay "],
  [/\b(bom dan|tan bom|bom)\b/g, " bom "],
  [/\b(cong nhan|xep hang)\b/g, " xephang "],
  [/\b(chieu dai|do dai|dai)\b/g, " dai "],
  [/\b(chieu cao|do cao|cao)\b/g, " cao "],
  [/\b(do sau|sau)\b(?= (bao nhieu| q_count|may|met))/g, " dosau "],
  [/\b(dien tich|rong)\b/g, " rong "],
  [/\b(tham quan|ghe tham|di tham|vieng|du lich)\b/g, " thamquan "],
  [/\b(vai tro|y nghia|tam quan trong|quan trong)\b/g, " ynghia "],
  [/\b(loa phong thanh|gian loa|cai loa|loa)\b/g, " loa "],
  [/\b(khau hieu|cau noi|phuong cham)\b/g, " khauhieu "],
  [/\b(thanh lap|lap ra|lap nen|duoc lap)\b/g, " thanhlap "],
  [/\b(duoc dat ten la|dat ten la|dat ten|co ten la|co ten goi|co ten|duoc goi la|goi la|ten goi|mang ten)\b/g, " goiten "],
  [/\b(giong|khac nhau|khac gi|khac|so sanh|so voi)\b/g, " sosanh "],
];

const FILLER = new Set(
  ("la cua va co duoc nhung cac mot nay do nao khong em toi minh ban cho voi trong khi thi da dang se ve hay hoac cung rat ra len o tu den " +
    "sau bi boi vay nen ma nhe nha a oi voi hoi biet muon cho xin the a thay co chi dum giup vay day kia ay u uh di tich nguoi dan luc " +
    "dieu gi la su viec nhu tai theo tren duoi ben cai con chiec quan ta chung").split(" "),
);

function canon(s) {
  let t = ` ${fold(s).replace(/[^a-z0-9]+/g, " ").trim()} `;
  for (const [re, to] of SAME) t = t.replace(re, to);
  return t.replace(/\s+/g, " ");
}

/** Các di tích được nhắc tên trong câu (theo tên đã bỏ dấu). */
export function mentioned(s) {
  const t = ` ${fold(s).replace(/[^a-z0-9]+/g, " ").trim()} `;
  return new Set(Object.keys(NAMES).filter((id) => NAMES[id].some((n) => t.includes(` ${n} `))));
}

function stripNames(s, ids) {
  let t = ` ${fold(s).replace(/[^a-z0-9]+/g, " ").trim()} `;
  for (const id of ids) for (const n of NAMES[id] ?? []) t = t.replaceAll(` ${n} `, " ");
  return t;
}

const tokens = (s) => [...new Set(canon(s).split(" ").filter((w) => w && !FILLER.has(w)))];

/** Đọc file câu trả lời soạn sẵn. Báo lỗi rõ dòng nào sai để người soạn dễ sửa. */
export function parseAnswers(markdown) {
  const out = [];
  let monument = null;
  let cur = null;
  const text = markdown.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ""));
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const where = `tra-loi-san.md dòng ${i + 1}`;
    if (/^# /.test(line)) {
      const id = line.slice(2).trim();
      if (id !== "chung" && !NAMES[id]) throw new Error(`${where}: không có di tích "${id}"`);
      monument = id === "chung" ? null : id;
      cur = null;
    } else if (/^## /.test(line)) {
      if (monument === null && !out.length && !/# chung/.test(text)) throw new Error(`${where}: câu hỏi phải nằm dưới một dòng "# mã-di-tích"`);
      cur = { monument, question: line.slice(3).trim(), variants: [], links: [], lines: [] };
      out.push(cur);
    } else if (!cur) {
      if (line) throw new Error(`${where}: nội dung nằm ngoài câu hỏi`);
    } else if (/^> /.test(line) && !cur.lines.length) {
      cur.links = [...line.matchAll(/#([\w-]+)/g)].map((m) => m[1]);
    } else if (/^- /.test(line) && !cur.lines.length) {
      cur.variants.push(line.slice(2).trim());
    } else if (line || cur.lines.length) {
      cur.lines.push(line);
    }
  });
  return out.map(({ lines, ...a }) => {
    const answer = lines.join("\n").trim();
    if (!answer) throw new Error(`tra-loi-san.md: câu "${a.question}" chưa có câu trả lời`);
    return { ...a, links: a.links.length ? a.links : a.monument ? [a.monument] : [], answer };
  });
}

export function readAnswers(file) {
  return fs.existsSync(file) ? parseAnswers(fs.readFileSync(file, "utf8")) : [];
}
export const ANSWERS_FILE = "tra-loi-san.md";
export const answersPath = (root) => path.join(root, "knowledge", ANSWERS_FILE);

/** Lập chỉ mục: mỗi câu hỏi (và cách hỏi khác) là một "mẫu"; câu hỏi ghép "A? B?" tách thành từng vế. */
export function buildAnswerIndex(answers, corpus = "") {
  const forms = [];
  for (const a of answers) {
    for (const q of [a.question, ...a.variants]) {
      const parts = q.split(/(?<=\?)\s+/).filter((p) => p.length > 8);
      for (const text of new Set([q, ...parts])) forms.push({ a, text, exact: canon(text).trim() });
    }
  }
  // Từ càng hiếm càng nặng ký. Từ chưa từng gặp trong tài liệu (vd "ma", "wifi") nặng nhất: câu hỏi chắc là chuyện khác.
  const docs = [...forms.map((f) => f.text), ...corpus.split("\n")];
  const df = new Map();
  for (const d of docs) for (const t of tokens(d)) df.set(t, (df.get(t) || 0) + 1);
  const idf = (t) => Math.log(1 + docs.length / (1 + (df.get(t) || 0)));
  for (const f of forms) {
    const own = f.a.monument ? [f.a.monument] : [];
    f.full = tokens(f.text);
    f.bare = tokens(stripNames(f.text, own));
  }
  return { forms, idf };
}

const overlap = (xs, ys, idf) => {
  const set = new Set(ys);
  let hit = 0;
  let all = 0;
  for (const t of xs) {
    const w = idf(t);
    all += w;
    if (set.has(t)) hit += w;
  }
  return all ? hit / all : 0;
};

/**
 * Tìm câu trả lời soạn sẵn cho câu hỏi. monumentId: di tích học sinh đang xem.
 * Trả về { answer, score } hoặc null nếu không đủ chắc chắn.
 */
export function matchAnswer(index, question, { monumentId = null, threshold = 0.72 } = {}) {
  const exact = canon(question).trim();
  const names = mentioned(question);
  // Di tích mà câu hỏi nói tới: tên được nhắc; không nhắc tên thì là di tích đang xem.
  const focus = names.size ? names : monumentId ? new Set([monumentId]) : new Set();

  let best = null;
  let second = null;
  for (const f of index.forms) {
    const m = f.a.monument;
    if (f.exact === exact && (!m || focus.has(m) || mentioned(f.text).has(m) || !focus.size)) {
      // Trùng nguyên văn. Câu không nhắc tên ("nằm ở đâu") chỉ tính khi đúng di tích đang xem.
      if (!m || focus.has(m) || names.size) return { answer: f.a, score: 1, form: f.text };
    }
    if (names.size && m && !names.has(m)) continue;
    const inFocus = m && focus.has(m);
    const q = inFocus ? tokens(stripNames(question, [m])) : tokens(question);
    const form = inFocus ? f.bare : f.full;
    if (!q.length || !form.length) {
      // Chỉ gõ mỗi tên di tích ("Vịnh Mốc"): lấy câu giới thiệu đầu tiên của di tích đó.
      if (inFocus && names.size === 1 && !q.length && (!best || best.score < 0.9)) best = { answer: f.a, score: 0.9, form: f.text };
      continue;
    }
    // Phần lớn ý của câu hỏi phải có trong mẫu (quan trọng nhất), và mẫu không thừa quá nhiều ý khác.
    const covered = overlap(q, form, index.idf);
    const used = overlap(form, q, index.idf);
    let score = 0.72 * covered + 0.28 * used;
    // Hỏi "ở đâu" mà mẫu là "khi nào" thì không phải cùng một câu.
    const kinds = (xs) => xs.filter((t) => /^q_(when|where|who|why|count)$/.test(t));
    const qk = kinds(q);
    const fk = kinds(form);
    if (qk.length && fk.length && !qk.some((k) => fk.includes(k))) score *= 0.6;
    else if (qk.length && !fk.length) score *= 0.85;
    // Đang xem di tích khác mà câu hỏi không nhắc tên: phải giống hẳn mới nhận.
    if (!names.size && monumentId && m && m !== monumentId) score *= 0.9;
    if (!best || score > best.score) {
      if (best && best.answer !== f.a) second = best;
      best = { answer: f.a, score, form: f.text };
    } else if (best.answer !== f.a && (!second || score > second.score)) {
      second = { answer: f.a, score, form: f.text };
    }
  }
  if (!best || best.score < threshold) return null;
  // Hai câu trả lời khác nhau ngang điểm: không chắc, để AI trả lời.
  if (second && best.score < 0.95 && best.score - second.score < 0.04) return null;
  return best;
}
