// Tiến trình "Hành trình khám phá lịch sử" dùng chung cho trang triển lãm, trang di tích và trang Nhà sử học trẻ.
// Chỉ lưu trên trình duyệt (localStorage), không thu thông tin cá nhân. Điểm chỉ lên máy chủ khi người học
// tự bấm ghi lên Bảng vàng tuổi trẻ Quảng Trị (web/nha-su-hoc-tre.js).
(function () {
  const KEY = "dlqt-hanh-trinh-v1";
  const DATA_DIR = "assets/data/hanh-trinh/";

  // Ba cấp thử thách cho mỗi di tích. pass: số câu đúng tối thiểu để vượt cấp.
  // Đổi cách tính điểm thì sửa cả journeyLimits() trong server/site.js (Bảng vàng chặn điểm vượt mức tối đa).
  const LEVELS = [
    { n: 1, name: "Người khám phá", desc: "Nhận diện di tích, địa danh, nhân vật.", seconds: 20, base: 10, bonus: 5, pass: 4 },
    { n: 2, name: "Người am hiểu", desc: "Xếp các mốc thời gian, nối thông tin với ý nghĩa.", maxChecks: 3, maxMistakes: 2 },
    { n: 3, name: "Nhà sử học trẻ", desc: "Giải quyết tình huống, kết nối sự kiện và nhân vật.", seconds: 30, base: 20, bonus: 10, pass: 2 },
  ];
  // Huy hiệu nhà sử học trẻ: lên theo tổng số sao (mỗi cấp vượt qua ở một di tích = 1 sao).
  const BADGES = [
    { min: 0, name: "Chưa có huy hiệu" },
    { min: 1, name: "Người khám phá" },
    { min: 7, name: "Người am hiểu" },
    { min: 14, name: "Nhà sử học trẻ" },
  ];
  const CLUE_POINTS = 10;

  const blank = () => ({ v: 1, sites: {}, name: "", relaxed: false, board: null });
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && s.v === 1 && s.sites && typeof s.sites === "object") return s;
    } catch { /* hỏng thì làm lại từ đầu */ }
    return blank();
  }
  let state = load();

  const emit = () => window.dispatchEvent(new CustomEvent("dlqt:progress"));
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* chế độ riêng tư: vẫn chơi được, chỉ không nhớ */ }
    emit();
  }
  // Mở nhiều thẻ cùng lúc: thẻ này cập nhật khi thẻ khác ghi tiến trình.
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) { state = load(); emit(); }
  });

  const rec = (id) => (state.sites[id] ??= { seen: {}, clues: {}, mystery: null, levels: {}, stampAt: null, checkinAt: null });
  const peek = (id) => state.sites[id] || null;

  function markSeen(id, key) {
    const r = rec(id);
    if (r.seen[key]) return false;
    r.seen[key] = Date.now();
    save();
    return true;
  }
  function isSeen(id, key) { return Boolean(peek(id)?.seen?.[key]); }

  function findClue(id, clueId) {
    const r = rec(id);
    if (r.clues[clueId]) return false;
    r.clues[clueId] = Date.now();
    save();
    return true;
  }
  function hasClue(id, clueId) { return Boolean(peek(id)?.clues?.[clueId]); }

  /** Ghi một lần trả lời câu giải mã. Trả về số điểm nhận được khi đúng. */
  function answerMystery(id, correct) {
    const r = rec(id);
    const m = (r.mystery ??= { solved: false, tries: 0, points: 0 });
    if (m.solved) return 0;
    m.tries += 1;
    if (correct) {
      m.solved = true;
      m.points = m.tries === 1 ? 30 : m.tries === 2 ? 15 : 0;
    }
    save();
    return correct ? m.points : 0;
  }

  function recordLevel(id, n, score, passed) {
    const r = rec(id);
    const prev = r.levels[n] || { best: 0, passed: false, plays: 0 };
    const isRecord = score > prev.best;
    r.levels[n] = { best: Math.max(prev.best, score), passed: prev.passed || passed, plays: prev.plays + 1, last: score, at: Date.now() };
    save();
    return { isRecord, firstPass: passed && !prev.passed };
  }
  const levelState = (id, n) => peek(id)?.levels?.[n] || null;
  const levelUnlocked = (id, n) => n === 1 || Boolean(levelState(id, n - 1)?.passed);
  const stars = (id) => LEVELS.filter((l) => levelState(id, l.n)?.passed).length;

  /** Dấu ấn lịch sử: giải mã xong bí mật di tích và vượt Cấp 1. Trả về true nếu vừa ghi. */
  function checkStamp(id) {
    const r = rec(id);
    if (r.stampAt || !r.mystery?.solved || !r.levels[1]?.passed) return false;
    r.stampAt = Date.now();
    save();
    return true;
  }
  const hasStamp = (id) => Boolean(peek(id)?.stampAt);

  /** Quét mã QR tại di tích. Trả về true nếu lần đầu. */
  function checkin(id) {
    const r = rec(id);
    if (r.checkinAt) return false;
    r.checkinAt = Date.now();
    save();
    return true;
  }

  function points(id) {
    const r = peek(id);
    if (!r) return 0;
    return Object.keys(r.clues).length * CLUE_POINTS
      + (r.mystery?.points || 0)
      + Object.values(r.levels).reduce((sum, l) => sum + (l.best || 0), 0);
  }

  function totals(ids) {
    const list = ids || Object.keys(state.sites);
    return list.reduce((t, id) => ({
      stars: t.stars + stars(id),
      stamps: t.stamps + (hasStamp(id) ? 1 : 0),
      checkins: t.checkins + (peek(id)?.checkinAt ? 1 : 0),
      points: t.points + points(id),
    }), { stars: 0, stamps: 0, checkins: 0, points: 0 });
  }

  function badge(totalStars) {
    let i = 0;
    BADGES.forEach((b, k) => { if (totalStars >= b.min) i = k; });
    const next = BADGES[i + 1] || null;
    return { name: BADGES[i].name, index: i, next: next?.name || null, toNext: next ? next.min - totalStars : 0 };
  }

  function routeProgress(route) {
    const done = route.stops.filter(hasStamp).length;
    return { done, total: route.stops.length, complete: done === route.stops.length };
  }

  function setName(name) { state.name = String(name || "").slice(0, 60); save(); }
  function setRelaxed(on) { state.relaxed = Boolean(on); save(); }
  /** Nhớ mã lớp, số thứ tự đã ghi lên Bảng vàng để lần sau khỏi nhập lại và tô đúng hàng của mình. */
  function setBoard({ classCode, className, studentNo }) { state.board = { classCode, className, studentNo }; save(); }
  function reset() { state = blank(); save(); }

  // ---------- Dữ liệu ----------
  const cache = new Map();
  function getJSON(file) {
    if (!cache.has(file)) {
      cache.set(file, fetch(DATA_DIR + file).then((res) => {
        if (!res.ok) throw new Error(`Không tải được ${file} (${res.status})`);
        return res.json();
      }).catch((err) => { cache.delete(file); throw err; }));
    }
    return cache.get(file);
  }
  const index = () => getJSON("index.json");
  const site = (id) => (/^[a-z0-9-]{2,60}$/.test(id) ? getJSON(`${id}.json`) : Promise.reject(new Error("Mã di tích không hợp lệ.")));

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const date = (ts) => (ts ? new Date(ts).toLocaleDateString("vi-VN") : "");
  const starText = (n, max = 3) => "★".repeat(n) + "☆".repeat(Math.max(0, max - n));

  window.DLQT_JOURNEY = {
    LEVELS, BADGES, CLUE_POINTS,
    get name() { return state.name; },
    get board() { return state.board || null; },
    get relaxed() { return state.relaxed; },
    peek, markSeen, isSeen, findClue, hasClue, answerMystery, recordLevel, levelState, levelUnlocked,
    stars, checkStamp, hasStamp, checkin, points, totals, badge, routeProgress, setName, setRelaxed, setBoard, reset,
    index, site, esc, date, starText,
  };
})();
