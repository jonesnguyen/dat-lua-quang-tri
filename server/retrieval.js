// Tìm các đoạn tài liệu liên quan tới câu hỏi, dùng cho AI ngoại tuyến: mô hình nhỏ chạy trên máy chậm hơn Claude
// nên mỗi lần chỉ đưa vài đoạn liên quan nhất thay cho cả trang.
// Cách làm: chia tài liệu theo mục [#id] thành đoạn ~800 ký tự, chấm điểm BM25 trên từ đã bỏ dấu và cặp từ liền nhau
// (tiếng Việt có nhiều từ hai âm tiết: "thanh co", "vinh moc", "vi tuyen"), ưu tiên di tích học sinh đang xem.
// Bỏ dấu để học sinh gõ không dấu vẫn tìm được.

const STOP = new Set(
  ("la cua va co duoc nhung cac mot nay do gi nao khong em toi ban cho voi trong khi thi da dang se ve nhu the hay hoac " +
    "cung rat nhieu ra len o tu den sau bi boi vay nen ma ai").split(" "),
);

// Cách gõ tắt hay gặp khi học sinh chat → chữ đầy đủ (đã bỏ dấu).
const SHORT = {
  dc: "duoc", dk: "duoc", ko: "khong", k: "khong", kh: "khong", hok: "khong", hong: "khong", j: "gi", z: "vay",
  bn: "bao nhieu", ntn: "nhu the nao", vs: "voi", mn: "moi nguoi", mk: "minh", ng: "nguoi", nc: "nuoc", tl: "tra loi",
  bh: "bao gio", r: "roi", ak: "a", uk: "u", dt: "duong", hcm: "ho chi minh", tq: "tham quan", ls: "lich su",
};

/** Chữ thường, bỏ dấu tiếng Việt (đ → d), viết tắt kiểu chat đổi thành chữ đầy đủ. */
export function fold(s) {
  return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u0111\u0110]/g, "d").toLowerCase()
    .replace(/[a-z0-9]+/g, (w) => SHORT[w] ?? w);
}

/** Các "từ khóa" của một đoạn: âm tiết (trừ từ phổ biến) và cặp âm tiết liền nhau. */
export function terms(s) {
  const w = fold(s).match(/[a-z0-9]+/g) ?? [];
  const out = [];
  for (let i = 0; i < w.length; i++) {
    if (!STOP.has(w[i]) && (w[i].length > 1 || /\d/.test(w[i]))) out.push(w[i]);
    if (i + 1 < w.length) out.push(`${w[i]} ${w[i + 1]}`);
  }
  return out;
}

function splitLong(line, max) {
  if (line.length <= max) return [line];
  const parts = [];
  let cur = "";
  for (const sentence of line.split(/(?<=[.!?…])\s+/)) {
    if (cur && cur.length + sentence.length + 1 > max) {
      parts.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${sentence}` : sentence;
  }
  if (cur) parts.push(cur);
  return parts;
}

/**
 * Lập chỉ mục từ văn bản nguồn của chatbot (xem extractKnowledge trong site.js):
 * dòng "[#id]" mở một mục của trang, dòng "## ..." là tiêu đề, "=== Tài liệu: tên ===" là tài liệu bổ sung.
 */
export function buildIndex(knowledge, { chunkChars = 800 } = {}) {
  const sections = [];
  let cur = null;
  const open = (id, title) => {
    cur = { id, title, lines: [] };
    sections.push(cur);
  };
  open(null, "");
  for (const line of knowledge.split("\n")) {
    const mark = line.match(/^\[#([\w-]+)\]$/);
    if (mark) { open(mark[1], ""); continue; }
    const doc = line.match(/^=== Tài liệu: (.+) ===$/);
    if (doc) { open(null, doc[1]); continue; }
    const heading = line.startsWith("## ") ? line.slice(3).trim() : null;
    if (heading && !cur.title) cur.title = heading.replace(/\.$/, "");
    if (line.trim()) cur.lines.push(heading ?? line);
  }

  const chunks = [];
  for (const s of sections) {
    const title = s.title || s.id || "";
    // Câu hỏi ôn tập (dòng kết thúc bằng "?") để thành đoạn riêng: chúng giống câu hỏi của học sinh về câu chữ
    // nhưng không chứa đáp án, nên khi tìm kiếm được tính nhẹ hơn đoạn nội dung.
    const isQuestion = (l) => /\?\s*$/.test(l) || /^(Nêu|Phân tích|Mô tả|Trình bày|So sánh|Giải thích) /.test(l) || l === "Câu hỏi ôn tập";
    const content = s.lines.filter((l) => !isQuestion(l));
    const questions = s.lines.filter(isQuestion);
    for (const [lines, quiz] of [[content, false], [questions, true]]) {
      let buf = [];
      let len = 0;
      const flush = () => {
        if (!buf.length) return;
        const text = buf.join("\n");
        const ts = terms(`${title}\n${text}`);
        const tf = new Map();
        for (const t of ts) tf.set(t, (tf.get(t) || 0) + 1);
        chunks.push({ id: s.id, title, text, order: chunks.length, quiz, tf, len: ts.length });
        buf = [];
        len = 0;
      };
      for (const line of lines.flatMap((l) => splitLong(l, chunkChars))) {
        if (len && len + line.length > chunkChars) flush();
        buf.push(line);
        len += line.length + 1;
      }
      flush();
    }
  }

  const df = new Map();
  let total = 0;
  for (const c of chunks) {
    for (const t of c.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
    total += c.len;
  }
  return {
    chunks,
    df,
    avgLen: total / Math.max(1, chunks.length),
    sections: sections.filter((s) => s.id).map((s) => ({ id: s.id, title: s.title || s.id })),
  };
}

/**
 * Các đoạn liên quan nhất tới câu hỏi, trả về theo thứ tự trong trang (dễ đọc hơn cho mô hình) kèm đoạn điểm cao nhất.
 * context: văn bản phụ (vd câu hỏi trước của học sinh), tính nhẹ hơn câu hỏi chính.
 */
export function search(index, query, { context = "", monumentId = null, budget = 4000, maxChunks = 6, perSection = 3 } = {}) {
  const q = new Map();
  for (const t of terms(query)) q.set(t, (q.get(t) || 0) + 1);
  for (const t of terms(context)) q.set(t, (q.get(t) || 0) + 0.4);
  const N = index.chunks.length;
  const k1 = 1.2;
  const b = 0.75;
  const scored = [];
  for (const c of index.chunks) {
    let s = 0;
    for (const [t, w] of q) {
      const f = c.tf.get(t);
      if (!f) continue;
      const n = index.df.get(t) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += (w * idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * c.len) / index.avgLen));
    }
    if (c.quiz) s *= 0.35;
    // Di tích đang xem: câu hỏi chung chung ("di tích này gắn với sự kiện nào?") vẫn lấy đúng mục.
    if (monumentId && c.id === monumentId) s = s * 2 + (c.quiz ? 0.5 : 3);
    if (s > 0) scored.push({ c, s });
  }
  scored.sort((x, y) => y.s - x.s);

  // Mỗi mục lấy tối đa perSection đoạn để câu hỏi so sánh hai di tích có đủ tài liệu của cả hai.
  const picked = [];
  const perId = new Map();
  let used = 0;
  for (const { c } of scored) {
    if (picked.length >= maxChunks) break;
    if ((perId.get(c.id) || 0) >= perSection) continue;
    if (picked.length && used + c.text.length > budget) continue;
    picked.push(c);
    perId.set(c.id, (perId.get(c.id) || 0) + 1);
    used += c.text.length;
  }
  return { chunks: picked.sort((x, y) => x.order - y.order), best: scored[0]?.c ?? null, bestScore: scored[0]?.s ?? 0 };
}

/** Ghép các đoạn thành văn bản đưa cho mô hình; mỗi mục ghi mốc [#id] để AI dẫn liên kết "Đọc thêm". */
export function formatPassages(chunks) {
  const groups = [];
  for (const c of chunks) {
    const last = groups.at(-1);
    if (last && last.id === c.id && last.title === c.title && last.order === c.order - 1) {
      last.text += `\n${c.text}`;
      last.order = c.order;
    } else {
      groups.push({ id: c.id, title: c.title, text: c.text, order: c.order });
    }
  }
  return groups.map((g) => `${g.id ? `[#${g.id}] ` : ""}${g.title}\n${g.text}`).join("\n\n---\n\n");
}

/** Tách một dòng thành câu; nhãn ngắn đầu đoạn ("Cuộc chiến màu cờ.") tách riêng để gắn cho mọi câu trong đoạn. */
export function splitSentences(line) {
  const parts = [];
  for (const s of line.split(/(?<=[.!?…”])\s+(?=[\p{Lu}“0-9])/u).map((x) => x.trim()).filter(Boolean)) {
    // Không cắt giữa một câu trích dẫn: “Thần tốc, thần tốc hơn nữa. Táo bạo, táo bạo hơn nữa”
    const open = parts.length && parts.at(-1).split("“").length > parts.at(-1).split("”").length;
    if (open) parts[parts.length - 1] += ` ${s}`;
    else parts.push(s);
  }
  const label = parts.length > 1 && parts[0].length <= 70 && !/\d/.test(parts[0]) ? parts.shift().replace(/[.:]$/, "") : "";
  return { label, parts };
}

/**
 * Chọn vài câu văn liên quan nhất tới câu hỏi (thay vì cả đoạn): lời nhắc ngắn thì mô hình nhỏ trên CPU trả lời nhanh hơn
 * nhiều, và đây cũng là phần trích cho học sinh đọc trong lúc chờ. Trả về các nhóm theo mục, giữ thứ tự trong trang.
 */
export function pickSentences(index, query, { context = "", monumentId = null, budget = 900, max = 6 } = {}) {
  const found = search(index, query, { context, monumentId, budget: 9000, maxChunks: 10, perSection: 8 });
  // Hỏi "khi nào/bao lâu" thì ưu tiên câu có mốc thời gian; hỏi "bao nhiêu/mấy" thì ưu tiên câu có con số.
  const fq = fold(query);
  const asksWhen = /\b(khi nao|nam nao|ngay nao|thang nao|bao lau|bao gio|luc nao|thoi gian|thoi diem|tu nam|den nam)\b/.test(fq);
  const asksCount = /\b(bao nhieu|may|so luong|bao xa|bao cao|bao sau|bao rong|bao dai)\b/.test(fq);
  const hasDate = (t) => /\b(1[5-9]\d\d|20\d\d)\b|\b\d{1,2}\/\d{1,2}\b/.test(t);
  const q = new Map();
  for (const t of terms(query)) q.set(t, 1);
  for (const t of terms(context)) if (!q.has(t)) q.set(t, 0.3);
  const N = index.chunks.length;
  const idf = (t) => Math.log(1 + (N - (index.df.get(t) || 0) + 0.5) / ((index.df.get(t) || 0) + 0.5));
  const list = [];
  for (const c of found.chunks) {
    if (c.quiz) continue;
    c.text.split("\n").forEach((line, li) => {
      const { label, parts } = splitSentences(line);
      const labelTerms = new Set(terms(label));
      parts.forEach((text, pi) => {
        // Bỏ tiêu đề, chú thích và ô bảng ngắn (vd chỉ có tên di tích): không trả lời được gì.
        if (text === c.title || (text.split(/\s+/).length < 7 && !/\d/.test(text))) return;
        const ts = new Set(terms(text));
        let s = 0;
        for (const [t, w] of q) {
          if (ts.has(t)) s += w * idf(t);
          else if (labelTerms.has(t)) s += 0.6 * w * idf(t);
        }
        if (c.id === monumentId) s = s * 1.3 + 0.5;
        if (asksWhen && hasDate(text)) s *= 1.6;
        else if (asksCount && /\d/.test(text)) s *= 1.4;
        list.push({ id: c.id, title: c.title, label, text, order: c.order * 1e4 + li * 100 + pi, score: s / Math.sqrt(6 + ts.size / 4) });
      });
    });
  }
  list.sort((a, b) => b.score - a.score);
  const top = list[0]?.score ?? 0;
  const picked = [];
  const seen = new Set();
  let used = 0;
  for (const s of list) {
    if (picked.length >= max || (picked.length >= 2 && s.score < top * 0.25)) break;
    if (s.score <= 0 || seen.has(s.text)) continue;
    if (picked.length && used + s.text.length > budget) continue;
    picked.push(s);
    seen.add(s.text);
    used += s.text.length;
  }
  const groups = [];
  for (const s of [...picked].sort((a, b) => a.order - b.order)) {
    const g = groups.at(-1);
    if (g && g.id === s.id) g.sentences.push(s);
    else groups.push({ id: s.id, title: s.title, sentences: [s] });
  }
  return { groups, best: picked[0] ?? null, bestScore: found.bestScore };
}

/** Văn bản đưa cho mô hình: tên mục rồi từng câu, kèm nhãn của đoạn để mô hình biết câu nói về chuyện gì. */
export function formatSentences(groups) {
  return groups.map((g) => `[${g.title}]\n${g.sentences.map((s) => `- ${s.label ? `${s.label}: ` : ""}${s.text}`).join("\n")}`).join("\n");
}
