// Tiến trình "Hành trình khám phá lịch sử" dùng chung cho trang triển lãm, trang di tích và trang Nhà sử học trẻ.
// Lưu trên trình duyệt (localStorage): điểm, sao, dấu ấn, và họ tên, lớp, trường nếu người học tự ghi (để in chứng nhận).
// Chỉ gửi lên máy chủ sau khi người học tự bấm ghi tên lên Bảng vàng tuổi trẻ Quảng Trị (web/nha-su-hoc-tre.js);
// từ đó mỗi khi điểm tăng, máy tự gửi họ tên, lớp, trường, điểm, số sao, số dấu ấn và thời gian làm bài.
// Bấm ghi tên lúc mất mạng hay máy chủ bận: máy nhớ lại và tự ghi tên khi gửi được, không cần bấm lại.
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
  // Thời gian làm bài gửi lên Bảng vàng nhiều nhất là bấy nhiêu giây (khớp journeyLimits() ở server/site.js).
  const MAX_SECONDS = 7 * 24 * 3600;

  const TOKEN_RE = /^[0-9a-f]{64}$/;
  const clean = (v, max) => String(v ?? "").normalize("NFC").replace(/\s+/g, " ").trim().slice(0, max);
  const blank = () => ({ v: 1, sites: {}, profile: { name: "", className: "", school: "" }, relaxed: false, board: null, join: null });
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
    if (s.board || !s.join || !TOKEN_RE.test(s.join.token)) s.join = null; // tên đang chờ ghi lên Bảng vàng
    return s;
  }
  let state = load();

  const emit = () => window.dispatchEvent(new CustomEvent("dlqt:progress"));
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* chế độ riêng tư: vẫn chơi được, chỉ không nhớ */ }
  }
  function save() {
    persist();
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

  /**
   * Ghi một lần chơi cấp thử thách. ms: thời gian làm bài của lần chơi này (web/journey.js chỉ tính lúc trả lời,
   * không tính lúc đọc giải thích). Mỗi cấp giữ điểm cao nhất và thời gian của lần đạt điểm ấy; chơi lại bằng điểm
   * mà nhanh hơn thì lấy thời gian mới. Bản cũ chưa đo thời gian thì ms là null.
   */
  function recordLevel(id, n, score, passed, ms) {
    const r = rec(id);
    const prev = r.levels[n] || { best: 0, passed: false, plays: 0 };
    const isRecord = score > prev.best;
    const time = Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : null;
    const keepTime = isRecord || (score === prev.best && time != null && (prev.ms == null || time < prev.ms));
    r.levels[n] = { best: Math.max(prev.best, score), passed: prev.passed || passed, plays: prev.plays + 1, last: score, at: Date.now(),
      ms: keepTime ? time : prev.ms ?? null };
    save();
    return { isRecord, firstPass: passed && !prev.passed, faster: !isRecord && keepTime && prev.ms != null && score > 0 };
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

  /** Thời gian làm bài (ms) ở một di tích: cộng các cấp có điểm. null: có cấp chơi từ bản cũ, chưa đo thời gian. */
  function levelMs(id) {
    let sum = 0;
    for (const l of Object.values(peek(id)?.levels || {})) {
      if (!(l.best > 0)) continue;
      if (!Number.isFinite(l.ms)) return null;
      sum += l.ms;
    }
    return sum;
  }

  /** seconds: thời gian làm bài để đạt số điểm đang có (Bảng vàng: bằng điểm thì ai nhanh hơn đứng trên); null nếu chưa đo được. */
  function totals(ids) {
    const list = ids || Object.keys(state.sites);
    const t = list.reduce((t, id) => {
      const ms = levelMs(id);
      return {
        stars: t.stars + stars(id),
        stamps: t.stamps + (hasStamp(id) ? 1 : 0),
        checkins: t.checkins + (peek(id)?.checkinAt ? 1 : 0),
        points: t.points + points(id),
        ms: t.ms == null || ms == null ? null : t.ms + ms,
      };
    }, { stars: 0, stamps: 0, checkins: 0, points: 0, ms: 0 });
    const { ms, ...rest } = t;
    return { ...rest, seconds: ms == null ? null : Math.min(Math.round(ms / 1000), MAX_SECONDS) };
  }

  /** "45 giây", "12 phút 05 giây", "1 giờ 02 phút 05 giây"; không có số giây thì "". */
  function duration(sec) {
    if (sec == null || !Number.isFinite(Number(sec))) return "";
    const s = Math.max(0, Math.round(Number(sec)));
    const two = (n) => String(n).padStart(2, "0");
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h} giờ ${two(m)} phút ${two(r)} giây` : m ? `${m} phút ${two(r)} giây` : `${r} giây`;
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
  // Chưa gửi được (mất mạng, máy chủ bận): chuỗi ấy nằm ở state.join, máy tự gửi lại tới khi được, kể cả khi mở lại trang
  // hôm sau. Máy chủ ghi theo chuỗi nên gửi lại bao nhiêu lần cũng chỉ là một tên.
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
  /** Lỗi tạm thời, gửi lại sau: mất mạng (không có mã), máy chủ bận (429) hay gặp sự cố (5xx). Lỗi khác (400: dữ liệu sai) thì thôi. */
  const transient = (err) => !err.status || err.status === 429 || err.status >= 500;
  const sig = (p) => JSON.stringify([p.name, p.className, p.school]);

  async function sendBoard(token) {
    const t = totals();
    const before = state.board;
    const sent = { ...state.profile };
    try {
      const data = await callBoard("POST", { token, ...sent, points: t.points, stars: t.stars, stamps: t.stamps, seconds: t.seconds });
      const { me } = data;
      state.board = {
        token, id: me.id, rank: me.rank, total: me.total, points: me.points, stars: me.stars, stamps: me.stamps,
        seconds: me.seconds, reachedAt: me.reachedAt, hidden: me.hidden, classKey: me.classKey, schoolKey: me.schoolKey, sent, at: Date.now(),
      };
      if (state.join?.token === token) state.join = null;
      fails = 0;
      save();
      emitBoard({ ...data, before });
      return data;
    } catch (err) {
      if (err.status === 410 && state.board?.token === token) {
        // Thầy cô đã gỡ tên: thôi tự gửi; học sinh muốn lên bảng lại thì tự bấm ghi tên (tạo chuỗi mới).
        state.board = null;
        save();
        emitBoard({ removed: true, message: err.message, before });
      } else if (transient(err)) {
        fails++;
        autoSync(); // hẹn gửi lại, giãn dần
      } else {
        // Dữ liệu chưa hợp lệ (vd lớp chỉ ghi "Lớp"): thôi tự gửi tới khi người học sửa rồi bấm lại.
        if (state.join?.token === token) state.join = null;
        else if (state.board?.token === token) state.board.refused = sig(sent);
        persist();
        emitBoard({ error: err.message, status: err.status });
      }
      throw err;
    }
  }
  /** Ghi tên lên Bảng vàng, hoặc cập nhật họ tên, lớp, trường nếu đã ghi. Chưa gửi được thì máy tự gửi lại sau. */
  function joinBoard() {
    if (!state.board) {
      state.join ??= { token: newToken(), at: Date.now() };
      persist();
    }
    return sendBoard(state.board?.token || state.join.token);
  }
  /** Gửi điểm mới nhất, hoặc tên đang chờ ghi; chưa ghi tên thì không gửi gì. */
  const syncBoard = () => {
    const token = state.board?.token || state.join?.token;
    return token ? sendBoard(token) : Promise.resolve(null);
  };
  /** Thôi ghi tên đang chờ gửi (người học chọn "Chỉ lưu trên máy này"). Lỡ máy chủ đã nhận thì xóa luôn trên máy chủ. */
  function cancelJoin() {
    const pending = state.join;
    if (!pending) return;
    state.join = null;
    persist();
    callBoard("DELETE", { token: pending.token }).catch(() => {});
  }
  /** Tự gỡ tên khỏi Bảng vàng: máy chủ xóa hẳn; điểm trên máy này vẫn giữ. */
  async function leaveBoard() {
    const link = state.board;
    if (!link) { cancelJoin(); return null; }
    let data = null;
    try {
      data = await callBoard("DELETE", { token: link.token });
    } catch (err) {
      if (err.status !== 404) throw err; // không còn trên máy chủ thì coi như đã gỡ
    }
    state.board = null;
    state.join = null;
    save();
    emitBoard({ left: true, ...data });
    return data;
  }

  // Tự gửi khi có điểm mới, khi sửa họ tên, lớp, trường, hay khi còn tên chờ ghi: chờ vài giây để gom nhiều lần tăng điểm,
  // mỗi máy gửi cách nhau ít nhất 20 giây. Gửi không được thì thử lại, giãn dần tới 5 phút; có mạng lại thì gửi ngay.
  let timer = null;
  let lastTry = 0;
  let fails = 0;
  function needsSync() {
    if (state.join) return true;
    const b = state.board;
    if (!b) return false;
    const t = totals();
    if (t.points > (b.points || 0)) return true;
    // Bằng điểm mà làm bài nhanh hơn (chơi lại một cấp, cùng điểm nhưng nhanh hơn), hay máy chủ chưa có thời gian (null): gửi để
    // bảng xếp lại. Máy chủ bản cũ không trả seconds (undefined) thì thôi, để khỏi gửi đi gửi lại.
    if (t.points === b.points && t.seconds != null && (b.seconds === null || t.seconds < b.seconds)) return true;
    // Họ tên, lớp, trường khác lần gửi trước (máy ghi tên từ bản cũ chưa nhớ đã gửi gì: gửi một lần cho chắc).
    const now = sig(state.profile);
    return now !== b.refused && (!b.sent || now !== sig(b.sent));
  }
  function autoSync() {
    if (timer || !window.DLQT?.api || !needsSync()) return;
    const gap = Math.min(20000 * 2 ** fails, 300000);
    timer = setTimeout(() => {
      timer = null;
      if (!needsSync()) return;
      lastTry = Date.now();
      syncBoard().catch(() => {}); // lỗi tạm thời thì sendBoard đã hẹn lần sau
    }, Math.max(3000, lastTry + gap - Date.now()));
  }
  setTimeout(autoSync, 1500); // điểm, tên còn chưa gửi từ lần trước (web/common.js nạp sau tệp này)
  window.addEventListener("online", () => {
    clearTimeout(timer);
    timer = null;
    fails = 0;
    lastTry = 0;
    autoSync();
  });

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
    LEVELS, BADGES, CLUE_POINTS, MAX_SECONDS,
    get profile() { return { ...state.profile }; },
    get name() { return state.profile.name; },
    get board() { return state.board ? { ...state.board } : null; },
    get joinPending() { return Boolean(state.join); },
    get relaxed() { return state.relaxed; },
    peek, markSeen, isSeen, findClue, hasClue, answerMystery, recordLevel, levelState, levelUnlocked,
    stars, checkStamp, hasStamp, checkin, points, totals, duration, badge, routeProgress, setProfile, setRelaxed, reset,
    joinBoard, syncBoard, leaveBoard, cancelJoin,
    index, site, covers, coverHTML, esc, date, starText,
  };
})();
