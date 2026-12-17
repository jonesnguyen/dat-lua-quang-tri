// Tiến trình "Hành trình khám phá lịch sử" dùng chung cho trang triển lãm, trang di tích và trang Nhà sử học trẻ.
// Lưu trên trình duyệt (localStorage): điểm, sao, dấu ấn, và họ tên, lớp, trường nếu người học tự ghi (để in chứng nhận).
// Chỉ gửi lên máy chủ sau khi người học tự bấm ghi tên lên Bảng vàng tuổi trẻ Quảng Trị (web/nha-su-hoc-tre.js);
// từ đó mỗi khi điểm tăng, máy tự gửi họ tên, lớp, trường, điểm, số sao, số dấu ấn.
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

  const TOKEN_RE = /^[0-9a-f]{64}$/;
  const clean = (v, max) => String(v ?? "").normalize("NFC").replace(/\s+/g, " ").trim().slice(0, max);
  const blank = () => ({ v: 1, sites: {}, profile: { name: "", className: "", school: "" }, relaxed: false, board: null });
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && s.v === 1 && s.sites && typeof s.sites === "object") return upgrade(s);
    } catch { /* hỏng thì làm lại từ đầu */ }
    return blank();
  }
  // Bản cũ: "name" là tên in trên chứng nhận, "board" là mã lớp + số thứ tự (bỏ, Bảng vàng không còn dùng mã lớp).
  function upgrade(s) {
    const p = s.profile && typeof s.profile === "object" ? s.profile : {};
    s.profile = { name: clean(p.name ?? s.name, 60), className: clean(p.className, 30), school: clean(p.school, 100) };
    delete s.name;
    if (!s.board || !TOKEN_RE.test(s.board.token)) s.board = null;
    return s;
  }
  let state = load();

  const emit = () => window.dispatchEvent(new CustomEvent("dlqt:progress"));
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* chế độ riêng tư: vẫn chơi được, chỉ không nhớ */ }
    emit();
    autoSync();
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

  /** Họ tên, lớp, trường: in lên chứng nhận, điền sẵn ô ghi tên Bảng vàng. Đã ghi tên thì lần gửi sau tự cập nhật lên bảng. */
  function setProfile({ name, className, school } = {}) {
    state.profile = { name: clean(name, 60), className: clean(className, 30), school: clean(school, 100) };
    save();
    return { ...state.profile };
  }
  function setRelaxed(on) { state.relaxed = Boolean(on); save(); }
  /** Xóa hết trên máy này, cả họ tên và liên kết Bảng vàng (máy dùng chung: bạn sau không ghi đè lên tên bạn trước). */
  function reset() {
    clearTimeout(timer);
    timer = null;
    state = blank();
    save();
  }

  // ---------- Bảng vàng tuổi trẻ Quảng Trị ----------
  // Ghi tên lần đầu thì máy tạo một chuỗi ngẫu nhiên; máy chủ chỉ lưu bản băm, nhờ đó chỉ máy này sửa hay gỡ được tên mình.
  const emitBoard = (detail) => window.dispatchEvent(new CustomEvent("dlqt:board", { detail }));
  function callBoard(method, body) {
    const api = window.DLQT?.api; // web/common.js
    if (!api) return Promise.reject(new Error("Trang này không kết nối máy chủ."));
    return api("/api/bang-vang", { method, body });
  }
  function newToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes); // chạy được cả khi trang mở bằng http trong mạng trường
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  async function sendBoard(token) {
    const t = totals();
    const before = state.board;
    try {
      const data = await callBoard("POST", { token, ...state.profile, points: t.points, stars: t.stars, stamps: t.stamps });
      const { me } = data;
      state.board = {
        token, id: me.id, rank: me.rank, total: me.total, points: me.points, stars: me.stars, stamps: me.stamps,
        hidden: me.hidden, classKey: me.classKey, schoolKey: me.schoolKey, at: Date.now(),
      };
      save();
      emitBoard({ ...data, before });
      return data;
    } catch (err) {
      // Thầy cô đã gỡ tên: thôi tự gửi; học sinh muốn lên bảng lại thì tự bấm ghi tên (tạo chuỗi mới).
      if (err.status === 410 && state.board?.token === token) {
        state.board = null;
        save();
        emitBoard({ removed: true, message: err.message, before });
      }
      throw err;
    }
  }
  /** Ghi tên lên Bảng vàng, hoặc cập nhật họ tên, lớp, trường nếu đã ghi. */
  const joinBoard = () => sendBoard(state.board?.token || newToken());
  /** Gửi điểm mới nhất; chưa ghi tên thì không gửi gì. */
  const syncBoard = () => (state.board ? sendBoard(state.board.token) : Promise.resolve(null));
  /** Tự gỡ tên khỏi Bảng vàng: máy chủ xóa hẳn; điểm trên máy này vẫn giữ. */
  async function leaveBoard() {
    const link = state.board;
    if (!link) return null;
    let data = null;
    try {
      data = await callBoard("DELETE", { token: link.token });
    } catch (err) {
      if (err.status !== 404) throw err; // không còn trên máy chủ thì coi như đã gỡ
    }
    state.board = null;
    save();
    emitBoard({ left: true, ...data });
    return data;
  }

  // Đã ghi tên thì điểm tăng là tự gửi: chờ vài giây để gom nhiều lần tăng điểm, mỗi máy gửi cách nhau ít nhất 20 giây.
  // Mất mạng thì thôi; lần điểm tăng sau hoặc lần mở trang sau gửi lại.
  let timer = null;
  let lastTry = 0;
  function autoSync() {
    if (timer || !state.board || !window.DLQT?.api) return;
    if (totals().points <= (state.board.points || 0)) return;
    timer = setTimeout(() => {
      timer = null;
      lastTry = Date.now();
      syncBoard().catch(() => {});
    }, Math.max(3000, lastTry + 20000 - Date.now()));
  }
  setTimeout(autoSync, 1500); // điểm còn chưa gửi từ lần trước (web/common.js nạp sau tệp này)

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

  // Ảnh nền ô chọn di tích: lấy ảnh đầu trang (hero) trong tệp dữ liệu của từng di tích, tệp nào lỗi thì ô đó để nền tối.
  let coversPromise = null;
  function covers() {
    coversPromise ??= index()
      .then((idx) => Promise.all(idx.sites.map((s) => site(s.id).then((d) => [s.id, d.hero || {}], () => [s.id, {}]))))
      .then((list) => new Map(list), () => new Map());
    return coversPromise;
  }
  /** Nền của ô: ảnh di tích; di tích chưa có ảnh thì con số tiêu biểu (như Bến phà Gianh). Kiểu ở .site-cover. */
  function coverHTML(hero) {
    if (hero?.image) return `<span class="site-cover" aria-hidden="true"><img src="${esc(hero.image)}" alt="" loading="lazy" decoding="async"></span>`;
    if (hero?.figure) return `<span class="site-cover is-plate" aria-hidden="true"><b>${esc(hero.figure)}</b></span>`;
    return "";
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const date = (ts) => (ts ? new Date(ts).toLocaleDateString("vi-VN") : "");
  const starText = (n, max = 3) => "★".repeat(n) + "☆".repeat(Math.max(0, max - n));

  window.DLQT_JOURNEY = {
    LEVELS, BADGES, CLUE_POINTS,
    get profile() { return { ...state.profile }; },
    get name() { return state.profile.name; },
    get board() { return state.board ? { ...state.board } : null; },
    get relaxed() { return state.relaxed; },
    peek, markSeen, isSeen, findClue, hasClue, answerMystery, recordLevel, levelState, levelUnlocked,
    stars, checkStamp, hasStamp, checkin, points, totals, badge, routeProgress, setProfile, setRelaxed, reset,
    joinBoard, syncBoard, leaveBoard,
    index, site, covers, coverHTML, esc, date, starText,
  };
})();
