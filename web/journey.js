// Trang "Hành trình khám phá lịch sử" của một di tích: di-tich.html?id=<mã di tích>
// Bốn chặng: 01 Khám phá (câu chuyện có thuyết minh) · 02 Ngược dòng thời gian · 03 Giải mã · 04 Thử thách.
// Nội dung đọc từ assets/data/hanh-trinh/<id>.json, nên thêm di tích mới chỉ cần thêm file dữ liệu.
// Thêm "&qr=1" vào địa chỉ (mã QR dán tại di tích) để ghi nhận đã đến tận nơi (viền vàng quanh dấu ấn).
(function () {
  const J = window.DLQT_JOURNEY;
  const { esc } = J;
  const app = document.getElementById("jr-app");
  const toastBox = document.getElementById("jr-toasts");
  const params = new URLSearchParams(location.search);
  const id = (params.get("id") || "").trim();
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const pad = (n) => String(n).padStart(2, "0");
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function toast(html, kind = "") {
    const el = document.createElement("div");
    el.className = `jr-toast ${kind}`;
    el.innerHTML = html;
    toastBox.append(el);
    while (toastBox.children.length > 3) toastBox.firstElementChild.remove(); // không để thông báo chồng kín màn hình
    setTimeout(() => el.classList.add("is-out"), 3800);
    setTimeout(() => el.remove(), 4400);
  }

  function burst(target) {
    if (reduceMotion || !target) return;
    const b = document.createElement("div");
    b.className = "jr-burst";
    b.setAttribute("aria-hidden", "true");
    b.innerHTML = Array.from({ length: 14 }, (_, i) => `<span style="--a:${i * (360 / 14)}deg"></span>`).join("");
    target.append(b);
    setTimeout(() => b.remove(), 1300);
  }

  function updateChip(index) {
    const chip = document.querySelector("[data-mark-chip]");
    if (!chip) return;
    const t = J.totals(index.sites.map((s) => s.id));
    chip.textContent = `Dấu ấn ${t.stamps}/${index.sites.length}`;
  }

  J.index()
    .then((index) => {
      updateChip(index);
      window.addEventListener("dlqt:progress", () => updateChip(index));
      const meta = index.sites.find((s) => s.id === id);
      if (!meta) return renderPicker(index);
      return J.site(id).then((data) => render(index, data));
    })
    .catch((err) => {
      console.error(err);
      app.innerHTML = `<div class="jr-wrap jr-error"><h1>Chưa mở được hành trình</h1><p>${esc(err.message)}</p><p><a href="./">← Về triển lãm</a></p></div>`;
    });

  // ---------- Không có mã di tích: danh sách để chọn ----------
  let coverMap = null; // ảnh nền từng ô, có sau khi tải xong dữ liệu các di tích
  function renderPicker(index) {
    if (!coverMap) J.covers().then((m) => { coverMap = m; renderPicker(index); });
    document.title = "Hành trình khám phá lịch sử — Đất lửa Quảng Trị"; // giống <title> trong di-tich.html (Google đọc tiêu đề này)
    const t = J.totals(index.sites.map((s) => s.id));
    app.innerHTML = `
      <section class="jr-pick"><div class="jr-wrap">
        <p class="jr-eyebrow">Nhà sử học trẻ Quảng Trị</p>
        <h1>Chọn một di tích để bắt đầu</h1>
        <p class="jr-lead">${id ? "Không tìm thấy di tích này. " : ""}Mỗi di tích là một hành trình bốn chặng: khám phá, ngược dòng thời gian, giải mã và thử thách. Hoàn thành để ghi một Dấu ấn lịch sử.</p>
        <p class="jr-pick-me">Bạn đã ghi <strong>${t.stamps}/${index.sites.length}</strong> dấu ấn · ${t.stars} sao · <a href="nha-su-hoc-tre.html">Xem Dấu ấn lịch sử</a></p>
        <ol class="jr-pick-grid">${index.sites.map((s, i) => `
          <li><a class="jr-pick-card${J.hasStamp(s.id) ? " is-stamped" : ""}" href="di-tich.html?id=${esc(s.id)}">
            ${J.coverHTML(coverMap?.get(s.id))}
            <span class="jr-pick-no">${pad(i + 1)}</span>
            <strong>${esc(s.name)}</strong>
            <small>${esc(s.tagline)}</small>
            <span class="jr-pick-stars" aria-label="${J.stars(s.id)} trên 3 sao">${J.starText(J.stars(s.id))}</span>
          </a></li>`).join("")}
        </ol>
      </div></section>`;
  }

  // ---------- Trang hành trình ----------
  function render(index, data) {
    document.title = `${data.name} — Hành trình khám phá lịch sử`;
    const scenes = data.story?.scenes || [];
    const storyVideo = data.story?.video; // có video thì thay cho chuỗi cảnh
    const tl = data.timeline || [];
    const mys = data.mystery;
    const quiz = data.quiz;
    const testUrl = `${window.DLQT.base() || "."}/kiem-tra.html?ditich=${encodeURIComponent(id)}`; // bài kiểm tra 10 câu, cần máy chủ
    const orderable = tl.map((t, k) => ({ ...t, k })).filter((t) => t.end == null);

    // Manh mối nằm ở cảnh câu chuyện ("story:2") hoặc mốc thời gian ("timeline:1").
    const clueAt = {};
    mys.clues.forEach((c) => c.foundIn.forEach((key) => (clueAt[key] ??= []).push(c)));
    const whereText = (key) => {
      const [kind, n] = key.split(":");
      if (kind !== "story") return `mốc “${tl[Number(n)]?.when}” ở chặng 02`;
      return storyVideo ? "hết video ở chặng 01" : `cảnh ${Number(n) + 1} của câu chuyện ở chặng 01`;
    };

    if (params.has("qr")) {
      if (J.checkin(id)) setTimeout(() => toast("<strong>Đã ghi nhận bạn có mặt tại di tích.</strong> Dấu ấn nơi này sẽ có viền vàng.", "is-gold"), 500);
      params.delete("qr");
      history.replaceState(null, "", `${location.pathname}?${params}${location.hash}`);
    }

    const hero = data.hero || {};
    app.innerHTML = `
      <header class="jr-hero${hero.image ? "" : " is-plate"}">
        ${hero.image
          ? `<img class="jr-hero-img" src="${esc(hero.image)}" alt="${esc(hero.alt)}" fetchpriority="high" decoding="async">`
          : `<div class="jr-hero-plate" aria-hidden="true"><span>${esc(hero.figure)}</span><small>${esc(hero.unit)}</small></div>`}
        <div class="jr-wrap jr-hero-in">
          <p class="jr-eyebrow">Hành trình khám phá lịch sử <span>${esc(data.rank)}</span></p>
          <h1>${esc(data.name)}</h1>
          <p class="jr-tagline">${esc(data.tagline)}</p>
          <p class="jr-place">${esc(data.place)}</p>
          <dl class="jr-stats">${data.stats.map((s) => `<div><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`).join("")}</dl>
          <div class="jr-actions">
            <a class="jr-btn jr-btn-solid" href="#kham-pha">Bắt đầu hành trình khám phá <span aria-hidden="true">↓</span></a>
            <button type="button" class="jr-btn jr-btn-ghost" data-listen>▶ ${storyVideo ? "Xem video" : "Nghe thuyết minh"}</button>
            ${data.space3d ? `<a class="jr-btn jr-btn-ghost" href="khong-gian-3d.html?id=${esc(id)}">Không gian 3D</a>` : ""}
            <a class="jr-btn jr-btn-ghost" href="${esc(testUrl)}">Làm bài kiểm tra</a>
            <a class="jr-btn jr-btn-ghost" href="./?bay=${esc(id)}#ban-do">Xem trên bản đồ</a>
          </div>
          <p class="jr-me" data-me></p>
        </div>
        ${hero.caption ? `<p class="jr-hero-cap">Ảnh: ${esc(hero.caption)}</p>` : ""}
      </header>

      <nav class="jr-steps" aria-label="Bốn chặng hành trình"><div class="jr-wrap">
        <a href="#kham-pha" data-step="1"><b>01</b><span>Khám phá</span></a>
        <a href="#nguoc-dong" data-step="2"><b>02</b><span class="jr-long">Ngược dòng thời gian</span><span class="jr-short">Thời gian</span></a>
        <a href="#giai-ma" data-step="3"><b>03</b><span>Giải mã</span></a>
        <a href="#thu-thach" data-step="4"><b>04</b><span>Thử thách</span></a>
      </div></nav>

      <section class="jr-sec" id="kham-pha"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Chặng 01</p><h2>Khám phá di tích</h2>
          <p>${storyVideo ? "Video ngắn về di tích. Xem hết để mở các manh mối giấu trong câu chuyện." : "Câu chuyện khoảng một phút. Bấm “Nghe thuyết minh” hoặc tự lật từng cảnh."}</p></div>
        <div class="jr-explore">
          ${storyHtml()}
          <aside class="jr-teaser">
            <p class="jr-no">Bí ẩn của di tích</p>
            <p class="jr-mys-q">${esc(mys.question)}</p>
            <p>${esc(mys.intro)}</p>
            <p class="jr-clue-count" data-clue-count></p>
            <a class="jr-link" href="#giai-ma">Tới bảng manh mối →</a>
            <div class="jr-ask" data-ask-box hidden>
              <button type="button" class="jr-btn jr-btn-line" data-ask>Hỏi hướng dẫn viên AI</button>
              <p class="jr-small">AI chỉ trả lời dựa trên tư liệu đã duyệt của triển lãm.</p>
            </div>
          </aside>
        </div>
        ${space3dHtml()}
        ${compareHtml()}
      </div></section>

      <section class="jr-sec jr-sec-alt" id="nguoc-dong"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Chặng 02</p><h2>Ngược dòng thời gian</h2>
          <p>Kéo thanh trượt hoặc bấm từng mốc. Mốc có dấu kính lúp đang giấu một manh mối.</p></div>
        <div class="jr-tl" data-tl>
          <div class="jr-tl-rail" role="tablist" aria-label="Các mốc thời gian">${tl.map((t, i) => `
            <button type="button" role="tab" class="jr-tl-dot${clueAt[`timeline:${i}`] ? " has-clue" : ""}" data-tl-i="${i}" aria-controls="jr-tl-card" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}"><span>${esc(t.when)}</span></button>`).join("")}
          </div>
          <input class="jr-tl-range" type="range" min="0" max="${Math.max(0, tl.length - 1)}" step="1" value="0" aria-label="Kéo để đi qua các mốc thời gian">
          <article class="jr-tl-card" id="jr-tl-card" role="tabpanel" aria-live="polite"></article>
        </div>
      </div></section>

      <section class="jr-sec jr-sec-dark" id="giai-ma"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Chặng 03</p><h2>Giải mã lịch sử</h2>
          <p>Gom đủ manh mối từ hai chặng trước rồi đưa ra lời giải.</p></div>
        <div class="jr-mys">
          <div class="jr-mys-head"><p class="jr-no">Bí ẩn</p><p class="jr-mys-q">${esc(mys.question)}</p></div>
          <div class="jr-clues" data-clues></div>
          <div class="jr-answer" data-answer></div>
        </div>
        <h3 class="jr-h3">Nhân vật, hiện vật, địa danh</h3>
        <p class="jr-small">Bấm vào thẻ để lật.</p>
        <div class="jr-cards">${(data.cards || []).map((c) => `
          <button type="button" class="jr-card" aria-expanded="false">
            <span class="jr-card-face"><span class="jr-card-kind">${esc(c.kind)}</span><strong>${esc(c.title)}</strong><span class="jr-card-hint">Lật thẻ</span></span>
            <span class="jr-card-back"><strong>${esc(c.title)}</strong><span>${esc(c.text)}</span></span>
          </button>`).join("")}
        </div>
      </div></section>

      <section class="jr-sec" id="thu-thach"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Chặng 04</p><h2>Thử thách kiến thức</h2>
          <p>Ba cấp độ, mỗi cấp một sao. Vượt Cấp 1 và giải mã bí mật ở chặng 03 để ghi dấu ấn ${esc(data.short)}.
            Máy tính thời gian làm bài (lúc trả lời, không tính lúc đọc giải thích): trên Bảng vàng, bằng điểm thì ai làm nhanh hơn đứng trên.</p></div>
        <label class="jr-switch"><input type="checkbox" data-relaxed${J.relaxed ? " checked" : ""}>
          <span>Chế độ thong thả: không đếm ngược từng câu, không có điểm thưởng tốc độ (thời gian làm bài vẫn được tính)</span></label>
        <div class="jr-levels" data-levels></div>
        <div class="jr-game" data-game hidden></div>
        <aside class="jr-test">
          <div><h3>Bài kiểm tra ${esc(data.short)}</h3>
            <p>Đề 10 câu rút ngẫu nhiên, mỗi lượt một đề khác. Gửi bài là máy chấm điểm ngay.</p></div>
          <a class="jr-btn jr-btn-solid" href="${esc(testUrl)}">Làm bài kiểm tra →</a>
        </aside>
      </div></section>

      <section class="jr-sec jr-sec-alt jr-next"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Tuyến khám phá</p><h2>Tiếp tục hành trình</h2>
          <p>Di tích này nằm trên các tuyến dưới đây. Hoàn thành mọi điểm của một tuyến để nhận chứng nhận.</p></div>
        <div class="jr-routes" data-routes></div>
        <div class="jr-actions">
          <a class="jr-btn jr-btn-solid" href="nha-su-hoc-tre.html">Xem Dấu ấn lịch sử</a>
          <a class="jr-btn jr-btn-line" href="di-tich.html">Chọn di tích khác</a>
          <a class="jr-btn jr-btn-line" href="./#${esc(id)}">Đọc bài đầy đủ trong triển lãm</a>
        </div>
      </div></section>

      <footer class="jr-foot"><div class="jr-wrap">
        <p>Nguồn nội dung: <em>${esc(data.source)}</em>, theo bài “${esc(data.name)}” trong triển lãm Đất lửa Quảng Trị. Ảnh là tư liệu đi kèm tài liệu; cảnh không có ảnh được dựng bằng chữ.</p>
        <p>Câu hỏi trò chơi do nhóm biên soạn từ tài liệu, để ôn luyện. Tiến trình, điểm và dấu ấn lưu trên trình duyệt của máy này. Nếu bạn đã ghi tên lên Bảng vàng, điểm, huy hiệu và số dấu ấn tự cập nhật lên bảng.</p>
      </div></footer>`;

    // Không gian 3D: chỉ di tích có "space3d" trong dữ liệu (kèm assets/data/khong-gian/<mã>.json) mới có thẻ này.
    function space3dHtml() {
      const s = data.space3d;
      if (!s) return "";
      return `<a class="jr-space3d" href="khong-gian-3d.html?id=${esc(id)}">
        ${s.image ? `<img src="${esc(s.image)}" alt="${esc(s.alt)}" width="960" height="600" loading="lazy" decoding="async">` : ""}
        <span class="jr-space3d-txt">
          <span class="jr-no">Không gian 3D</span>
          <strong>${esc(s.title)}</strong>
          <span>${esc(s.text)}</span>
          <span class="jr-space3d-go">Vào không gian 3D <span aria-hidden="true">→</span></span>
        </span>
      </a>`;
    }

    // "Ngày ấy – Bây giờ": chỉ hiện khi dữ liệu có đủ cặp ảnh compare.then và compare.now.
    function compareHtml() {
      const { then, now } = data.compare || {};
      if (!then?.image || !now?.image) return "";
      return `<div class="jr-cmp">
        <h3 class="jr-h3">Ngày ấy – Bây giờ</h3>
        <p class="jr-small">Kéo vạch vàng để so hai thời kỳ.</p>
        <div class="jr-cmp-frame" data-cmp style="--cut:50%">
          <img src="${esc(now.image)}" alt="${esc(now.alt)}" loading="lazy" decoding="async">
          <img class="jr-cmp-then" src="${esc(then.image)}" alt="${esc(then.alt)}" loading="lazy" decoding="async">
          <span class="jr-cmp-line" aria-hidden="true"></span>
          <span class="jr-cmp-tag is-then">${esc(then.label || "Ngày ấy")}</span><span class="jr-cmp-tag is-now">${esc(now.label || "Bây giờ")}</span>
          <input type="range" min="0" max="100" value="50" aria-label="Kéo để so ảnh xưa và ảnh nay">
        </div>
        <p class="jr-small">Ảnh xưa: ${esc(then.source)}. Ảnh nay: ${esc(now.source)}.</p>
      </div>`;
    }

    function storyHtml() {
      if (storyVideo) {
        return `<div class="jr-story is-video"><video controls playsinline preload="metadata" src="${esc(storyVideo)}"></video></div>`;
      }
      return `<div class="jr-story" data-story>
        <div class="jr-stage">${scenes.map((s, i) => `
          <figure class="jr-scene ${s.image ? "has-img" : "is-type"}${i === 0 ? " is-on" : ""}" data-scene="${i}" aria-hidden="${i !== 0}">
            ${s.image ? `<img src="${esc(s.image)}" alt="" decoding="async"${i === 0 ? "" : ' loading="lazy"'}>` : `<span class="jr-scene-big" aria-hidden="true">${esc(s.kicker)}</span>`}
            <figcaption><span class="jr-scene-kicker">${esc(s.kicker)}</span><strong>${esc(s.title)}</strong><span class="jr-scene-text">${esc(s.text)}</span></figcaption>
            ${clueAt[`story:${i}`] ? '<span class="jr-scene-clue" data-scene-clue>Manh mối</span>' : ""}
          </figure>`).join("")}
        </div>
        <div class="jr-story-bar">
          <button type="button" class="jr-icon" data-prev aria-label="Cảnh trước">‹</button>
          <button type="button" class="jr-play" data-play aria-pressed="false">▶ Nghe thuyết minh</button>
          <button type="button" class="jr-icon" data-next aria-label="Cảnh sau">›</button>
          <div class="jr-dots">${scenes.map((s, i) => `<button type="button" data-dot="${i}" aria-label="Cảnh ${i + 1}: ${esc(s.title)}" aria-current="${i === 0}"></button>`).join("")}</div>
          <span class="jr-count" data-count>1/${scenes.length}</span>
        </div>
        <p class="jr-voice-note" data-voice-note hidden></p>
      </div>`;
    }

    const $ = (sel, root = app) => root.querySelector(sel);
    const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];

    /** Người dùng đã xem một cảnh hoặc một mốc: ghi nhận và nhặt manh mối nằm ở đó. */
    function onSeen(key) {
      J.markSeen(id, key);
      for (const c of clueAt[key] || []) {
        if (J.findClue(id, c.id)) toast(`Tìm thấy manh mối <strong>${esc(c.label)}</strong> · +${J.CLUE_POINTS} điểm`);
      }
    }

    // Khi một phần tử lần đầu lọt vào màn hình (nửa khung) thì gọi fn.
    function whenVisible(el, fn) {
      if (!el) return;
      if (!("IntersectionObserver" in window)) { fn(); return; }
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn(); }
      }, { threshold: 0.5 });
      io.observe(el);
    }

    // ---------- 01. Câu chuyện có thuyết minh ----------
    const story = (() => {
      const root = $("[data-story]");
      if (!root) {
        const video = $(".jr-story video");
        video?.addEventListener("ended", () => scenes.forEach((_, i) => onSeen(`story:${i}`)));
        return { play() { video?.play().catch(() => {}); }, show() {}, el: $(".jr-story") };
      }
      const sceneEls = $$("[data-scene]", root);
      const dots = $$("[data-dot]", root);
      const playBtn = $("[data-play]", root);
      const count = $("[data-count]", root);
      const note = $("[data-voice-note]", root);
      const synth = window.speechSynthesis;
      let cur = 0, playing = false, timer = 0, token = 0, visible = false;

      // Giọng MC thu sẵn (MP3 tạo bằng scripts/tao-thuyet-minh.js, danh sách ở assets/audio/thuyet-minh/index.json).
      // Chỉ phát khi lời trong danh sách khớp đúng lời hiện tại của cảnh; chưa có file, lời đã sửa hoặc file lỗi
      // thì quay về giọng đọc của trình duyệt như trước.
      let mc = [];
      let hasAudio = false;
      let player = null;
      fetch("assets/audio/thuyet-minh/index.json", { cache: "no-cache" })
        .then((res) => (res.ok ? res.json() : {}))
        .then((all) => {
          mc = scenes.map((s, i) => {
            const e = all?.[id]?.[i];
            return e?.audio && e.text === String(s.say || s.text || "").trim() ? e.audio : null;
          });
          hasAudio = mc.some(Boolean);
          if (hasAudio && !player) { player = new Audio(); player.preload = "auto"; }
          label();
        })
        .catch(() => {});

      // Chỉ thuyết minh khi máy có giọng đọc tiếng Việt; giọng tiếng Anh đọc tiếng Việt rất khó nghe.
      const findVoice = () => synth?.getVoices?.().find((v) => /^vi([-_]|$)/i.test(v.lang)) || null;
      let voice = findVoice();
      synth?.addEventListener?.("voiceschanged", () => { voice = findVoice(); label(); });

      function label() {
        playBtn.textContent = playing ? "❚❚ Tạm dừng" : hasAudio || voice ? "▶ Nghe thuyết minh" : "▶ Tự chạy câu chuyện";
        playBtn.setAttribute("aria-pressed", String(playing));
      }
      function stopVoice() {
        token += 1;
        clearTimeout(timer);
        if (player) { player.onended = player.onerror = null; player.pause(); }
        if (synth && (synth.speaking || synth.pending)) synth.cancel();
      }
      const readMs = (text) => clamp(text.length * 70, 6000, 16000);

      function show(i, mark = true) {
        cur = clamp(i, 0, scenes.length - 1);
        sceneEls.forEach((el, k) => {
          el.classList.toggle("is-on", k === cur);
          el.setAttribute("aria-hidden", String(k !== cur));
        });
        dots.forEach((d, k) => d.setAttribute("aria-current", String(k === cur)));
        count.textContent = `${cur + 1}/${scenes.length}`;
        if (mark) onSeen(`story:${cur}`);
        if (playing) narrate();
      }
      function narrate() {
        stopVoice();
        const my = token;
        const scene = scenes[cur];
        const next = () => {
          if (my !== token || !playing) return;
          if (cur < scenes.length - 1) show(cur + 1);
          else { playing = false; label(); }
        };
        const after = (ms) => { if (my !== token) return; clearTimeout(timer); timer = setTimeout(next, ms); };
        let fellBack = false;
        const fallback = () => {
          if (my !== token || fellBack) return;
          fellBack = true;
          if (voice) {
            const spoken = scene.say || scene.text;
            const u = new SpeechSynthesisUtterance(spoken);
            u.voice = voice;
            u.lang = voice.lang;
            u.rate = 1;
            u.onend = () => after(500);
            u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") after(readMs(scene.text)); };
            synth.speak(u);
            after(Math.max(15000, spoken.length * 160)); // máy không báo đọc xong thì vẫn chuyển cảnh
          } else {
            after(readMs(scene.text));
          }
        };
        if (player && mc[cur]) {
          player.onended = () => after(700);
          player.onerror = fallback;
          player.src = mc[cur];
          player.play().catch((err) => { if (err?.name !== "AbortError") fallback(); });
          after(90000); // mạng treo giữa chừng thì vẫn chuyển cảnh
          // Tải trước cảnh sau để không bị khựng giữa hai cảnh.
          const nextSrc = mc[cur + 1];
          if (nextSrc) fetch(nextSrc).catch(() => {});
        } else {
          fallback();
        }
      }
      function play() {
        if (playing) return;
        playing = true;
        label();
        if (!hasAudio && !voice) {
          note.hidden = false;
          note.textContent = "Máy này chưa có giọng đọc tiếng Việt nên câu chuyện tự chuyển cảnh bằng chữ. Điện thoại và trình duyệt Edge thường có sẵn giọng đọc tiếng Việt.";
        }
        if (cur === scenes.length - 1) show(0); else { onSeen(`story:${cur}`); narrate(); }
      }
      function pause() { playing = false; stopVoice(); label(); }

      playBtn.addEventListener("click", () => (playing ? pause() : play()));
      $("[data-prev]", root).addEventListener("click", () => show(cur - 1));
      $("[data-next]", root).addEventListener("click", () => show(cur + 1));
      dots.forEach((d, k) => d.addEventListener("click", () => show(k)));
      let startX = null;
      const stage = $(".jr-stage", root);
      stage.addEventListener("touchstart", (e) => { startX = e.touches[0].clientX; }, { passive: true });
      stage.addEventListener("touchend", (e) => {
        if (startX == null) return;
        const dx = e.changedTouches[0].clientX - startX;
        startX = null;
        if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1));
      });
      document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
      window.addEventListener("pagehide", stopVoice);
      whenVisible(stage, () => { visible = true; onSeen(`story:${cur}`); });
      label();
      return { play, show, el: root, get visible() { return visible; } };
    })();

    $("[data-listen]").addEventListener("click", () => {
      story.el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      story.play();
    });

    $("[data-cmp] input")?.addEventListener("input", (e) => e.target.parentElement.style.setProperty("--cut", `${e.target.value}%`));

    // ---------- 02. Dòng thời gian ----------
    const timeline = (() => {
      const root = $("[data-tl]");
      const rail = $(".jr-tl-rail", root);
      const dots = $$("[data-tl-i]", root);
      const range = $(".jr-tl-range", root);
      const card = $(".jr-tl-card", root);
      let cur = 0;

      function renderCard() {
        const t = tl[cur];
        const seen = tl.filter((_, k) => J.isSeen(id, `timeline:${k}`)).length;
        const clues = clueAt[`timeline:${cur}`] || [];
        card.innerHTML = `
          <p class="jr-tl-when">${esc(t.when)}</p>
          <h3>${esc(t.title)}</h3>
          <p>${esc(t.text)}</p>
          ${clues.map((c) => `<p class="jr-found">${J.hasClue(id, c.id) ? "Bạn đã tìm thấy" : "Mốc này giấu"} manh mối “${esc(c.label)}”</p>`).join("")}
          <div class="jr-tl-nav">
            <button type="button" class="jr-btn jr-btn-line jr-btn-sm" data-tl-step="-1"${cur === 0 ? " disabled" : ""}>← Mốc trước</button>
            <span>${cur + 1}/${tl.length} · đã xem ${seen}</span>
            <button type="button" class="jr-btn jr-btn-line jr-btn-sm" data-tl-step="1"${cur === tl.length - 1 ? " disabled" : ""}>Mốc sau →</button>
          </div>`;
      }
      function show(i, mark = true) {
        cur = clamp(i, 0, tl.length - 1);
        dots.forEach((d, k) => {
          d.setAttribute("aria-selected", String(k === cur));
          d.tabIndex = k === cur ? 0 : -1;
          d.classList.toggle("is-past", k < cur);
        });
        range.value = String(cur);
        range.setAttribute("aria-valuetext", `${tl[cur].when}: ${tl[cur].title}`);
        root.style.setProperty("--tl-fill", tl.length > 1 ? cur / (tl.length - 1) : 1);
        const dot = dots[cur];
        rail.scrollTo({ left: dot.offsetLeft - rail.clientWidth / 2 + dot.clientWidth / 2, behavior: reduceMotion ? "auto" : "smooth" });
        if (mark) onSeen(`timeline:${cur}`);
        renderCard();
      }
      dots.forEach((d, k) => d.addEventListener("click", () => show(k)));
      rail.addEventListener("keydown", (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1, Home: -tl.length, End: tl.length }[e.key];
        if (step === undefined) return;
        e.preventDefault();
        show(cur + step);
        dots[cur].focus();
      });
      range.addEventListener("input", () => show(Number(range.value)));
      card.addEventListener("click", (e) => {
        const b = e.target.closest("[data-tl-step]");
        if (b) show(cur + Number(b.dataset.tlStep));
      });
      show(0, false);
      whenVisible(card, () => { onSeen(`timeline:${cur}`); renderCard(); });
      return { show, el: root, renderCard };
    })();

    // ---------- 03. Giải mã ----------
    let mysOrder = null;
    const mysWrong = new Set();
    let shownClues = -1;

    function goTo(key) {
      const [kind, n] = key.split(":");
      const target = kind === "story" ? story : timeline;
      target.el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      target.show(Number(n));
    }

    function renderClues() {
      const found = mys.clues.filter((c) => J.hasClue(id, c.id)).length;
      $$("[data-clue-count]").forEach((el) => { el.textContent = `Đã tìm ${found}/${mys.clues.length} manh mối`; });
      $$("[data-scene-clue]").forEach((el) => {
        const i = Number(el.closest("[data-scene]").dataset.scene);
        const done = (clueAt[`story:${i}`] || []).every((c) => J.hasClue(id, c.id));
        el.classList.toggle("is-found", done);
        el.textContent = done ? "Đã có manh mối" : "Manh mối";
      });
      $$(".jr-tl-dot.has-clue").forEach((el) => {
        const done = (clueAt[`timeline:${el.dataset.tlI}`] || []).every((c) => J.hasClue(id, c.id));
        el.classList.toggle("is-found", done);
      });
      if (found === shownClues) return;
      shownClues = found;
      $("[data-clues]").innerHTML = mys.clues.map((c, i) => {
        const ok = J.hasClue(id, c.id);
        return `<article class="jr-clue${ok ? " is-open" : ""}">
          <p class="jr-clue-no">Manh mối ${i + 1} · ${esc(c.label)}</p>
          ${ok
            ? `<p class="jr-clue-text">${esc(c.text)}</p><p class="jr-clue-ok">Đã tìm thấy · +${J.CLUE_POINTS} điểm</p>`
            : `<p class="jr-clue-hint">Chưa tìm thấy. Gợi ý: xem ${esc(whereText(c.foundIn[0]))}.</p>
               <button type="button" class="jr-btn jr-btn-gold jr-btn-sm" data-goto="${esc(c.foundIn[0])}">Tới chỗ tìm</button>`}
        </article>`;
      }).join("");
      renderAnswer();
    }

    function renderAnswer() {
      const box = $("[data-answer]");
      const m = J.peek(id)?.mystery;
      const ready = mys.clues.every((c) => J.hasClue(id, c.id));
      if (m?.solved) {
        box.innerHTML = `
          <p class="jr-solved">Đã giải mã${m.points ? ` · +${m.points} điểm` : ""}</p>
          <p class="jr-solved-answer">${esc(mys.choices[mys.answer])}</p>
          <p class="jr-explain">${esc(mys.explain)}</p>`;
        return;
      }
      if (!ready) {
        box.innerHTML = `<p class="jr-lock">Tìm đủ ${mys.clues.length} manh mối để mở phần trả lời.</p>`;
        return;
      }
      mysOrder ??= shuffle(mys.choices.map((_, k) => k));
      box.innerHTML = `
        <p class="jr-answer-ask">Đủ manh mối rồi. Lời giải của bạn là gì?</p>
        <div class="jr-choices">${mysOrder.map((k) => `<button type="button" class="jr-choice${mysWrong.has(k) ? " is-wrong" : ""}" data-mys="${k}"${mysWrong.has(k) ? " disabled" : ""}>${esc(mys.choices[k])}</button>`).join("")}</div>
        <p class="jr-feedback" aria-live="polite">${mysWrong.size ? "Chưa đúng. Đọc lại các manh mối rồi chọn lại." : "Lần đầu đúng: +30 điểm, lần hai: +15 điểm."}</p>`;
    }

    $("#giai-ma").addEventListener("click", (e) => {
      const go = e.target.closest("[data-goto]");
      if (go) { goTo(go.dataset.goto); return; }
      const card = e.target.closest(".jr-card");
      if (card) { card.setAttribute("aria-expanded", String(card.getAttribute("aria-expanded") !== "true")); return; }
      const pick = e.target.closest("[data-mys]");
      if (!pick) return;
      const k = Number(pick.dataset.mys);
      const correct = k === mys.answer;
      const gained = J.answerMystery(id, correct);
      if (!correct) { mysWrong.add(k); renderAnswer(); return; }
      renderAnswer();
      toast(`<strong>Giải mã thành công!</strong>${gained ? ` +${gained} điểm` : ""}`, "is-gold");
      burst($("[data-answer]"));
      if (J.checkStamp(id)) toast(`Đã ghi dấu ấn <strong>${esc(data.short)}</strong>. <a href="nha-su-hoc-tre.html">Xem Dấu ấn lịch sử</a>`, "is-red");
    });

    // ---------- 04. Thử thách ----------
    const levelsBox = $("[data-levels]");
    const gameBox = $("[data-game]");
    let game = null;

    const questionsOf = (n) => (n === 1 ? quiz.level1 : quiz.level3) || [];
    function renderLevels() {
      levelsBox.innerHTML = J.LEVELS.map((L) => {
        const st = J.levelState(id, L.n);
        const open = J.levelUnlocked(id, L.n);
        const info = L.n === 2
          ? `Xếp ${Math.min(4, orderable.length)} mốc thời gian · nối ${quiz.pairs.length} cặp thông tin`
          : `${questionsOf(L.n).length} câu · ${L.seconds} giây mỗi câu · đúng ${L.pass} câu để vượt cấp`;
        const time = st?.best > 0 && st.ms != null ? ` trong ${J.duration(st.ms / 1000)}` : "";
        const state = st?.passed ? `Đã vượt cấp · kỷ lục ${st.best} điểm${time}`
          : !open ? `Vượt Cấp ${L.n - 1} để mở`
          : st ? `Kỷ lục ${st.best} điểm${time} · chưa vượt cấp` : "Sẵn sàng";
        return `<article class="jr-level${st?.passed ? " is-passed" : ""}${open ? "" : " is-locked"}">
          <p class="jr-level-no"><span>Cấp ${L.n}</span><span class="jr-level-stars" aria-hidden="true">${"★".repeat(L.n)}</span></p>
          <h3>${esc(L.name)}</h3>
          <p>${esc(L.desc)}</p>
          <p class="jr-level-info">${info}</p>
          <p class="jr-level-state">${state}</p>
          <button type="button" class="jr-btn ${open ? "jr-btn-solid" : "jr-btn-line"}" data-level="${L.n}"${open ? "" : " disabled"}>${st ? "Chơi lại" : "Bắt đầu"}</button>
        </article>`;
      }).join("");
    }
    levelsBox.addEventListener("click", (e) => {
      const b = e.target.closest("[data-level]");
      if (b && !b.disabled) openGame(Number(b.dataset.level));
    });
    $("[data-relaxed]").addEventListener("change", (e) => J.setRelaxed(e.target.checked));

    function openGame(n) {
      game?.stop();
      levelsBox.hidden = true;
      gameBox.hidden = false;
      document.body.classList.add("jr-playing");
      game = n === 2 ? playOrderMatch() : playMcq(n);
      gameBox.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
    function closeGame() {
      game?.stop();
      game = null;
      document.body.classList.remove("jr-playing");
      gameBox.hidden = true;
      gameBox.innerHTML = "";
      gameBox.onclick = null;
      levelsBox.hidden = false;
      renderLevels();
      $("#thu-thach").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
    const gameHead = (n, L, right) => `
      <div class="jr-game-head">
        <span class="jr-game-title">Cấp ${n} · ${esc(L.name)}</span>
        <span class="jr-game-q">${right}</span>
        <button type="button" class="jr-quit" data-quit>Thoát</button>
      </div>`;

    // Trắc nghiệm có đếm ngược (Cấp 1 và Cấp 3)
    function playMcq(n) {
      const L = J.LEVELS[n - 1];
      const list = shuffle(questionsOf(n));
      const timed = !J.relaxed;
      let i = 0, score = 0, correct = 0, frame = 0, left = 1, answered = false;
      let shownAt = 0, spent = 0; // thời gian làm bài: cộng lúc trả lời từng câu, không tính lúc đọc giải thích

      function ask() {
        answered = false;
        left = 1;
        const q = list[i];
        const order = shuffle(q.choices.map((_, k) => k));
        gameBox.innerHTML = gameHead(n, L, `Câu hỏi ${pad(i + 1)}/${pad(list.length)} · <b data-score>${score}</b> điểm`)
          + (timed ? `<div class="jr-timer"><span class="jr-timer-bar" data-bar></span><b data-left aria-live="off">${L.seconds}</b><span class="sr-only">giây cho mỗi câu</span></div>` : "")
          + `<p class="jr-q" tabindex="-1">${esc(q.q)}</p>
             <div class="jr-choices">${order.map((k, j) => `<button type="button" class="jr-choice" data-k="${k}"><span class="jr-key">${"ABCD"[j]}</span>${esc(q.choices[k])}</button>`).join("")}</div>
             <div class="jr-after" data-after></div>`;
        $(".jr-q", gameBox).focus({ preventScroll: true });
        shownAt = performance.now();
        if (timed) tick();
      }
      function tick() {
        const total = L.seconds * 1000;
        const t0 = performance.now();
        const bar = $("[data-bar]", gameBox);
        const num = $("[data-left]", gameBox);
        let shown = L.seconds;
        const step = (now) => {
          const remain = Math.max(0, total - (now - t0));
          left = remain / total;
          bar.style.transform = `scaleX(${left})`;
          const s = Math.ceil(remain / 1000);
          if (s !== shown) { shown = s; num.textContent = s; bar.classList.toggle("is-low", s <= 5); }
          if (remain <= 0) { answer(null); return; }
          frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      }
      function answer(k) {
        if (answered) return;
        answered = true;
        cancelAnimationFrame(frame);
        const took = performance.now() - shownAt;
        spent += timed ? Math.min(took, L.seconds * 1000) : took; // hết giờ (kể cả lúc ẩn thẻ) thì tính đúng số giây của câu
        const q = list[i];
        const ok = k === q.answer;
        let gain = 0;
        if (ok) {
          correct += 1;
          gain = L.base + (timed ? Math.round(L.bonus * left) : 0);
          score += gain;
        }
        $$("[data-k]", gameBox).forEach((b) => {
          const v = Number(b.dataset.k);
          b.disabled = true;
          if (v === q.answer) b.classList.add("is-right");
          else if (v === k) b.classList.add("is-wrong");
        });
        $("[data-score]", gameBox).textContent = score;
        const after = $("[data-after]", gameBox);
        after.innerHTML = `
          <p class="jr-verdict ${ok ? "is-ok" : "is-no"}">${ok ? `Chính xác! +${gain} điểm` : k === null ? "Hết giờ!" : "Chưa đúng."}</p>
          <p class="jr-explain">${esc(q.explain)}</p>
          <button type="button" class="jr-btn jr-btn-solid" data-nextq>${i < list.length - 1 ? "Câu tiếp →" : "Xem kết quả"}</button>`;
        $("[data-nextq]", gameBox).focus({ preventScroll: true });
      }
      gameBox.onclick = (e) => {
        if (e.target.closest("[data-quit]")) { closeGame(); return; }
        const c = e.target.closest("[data-k]");
        if (c) { answer(Number(c.dataset.k)); return; }
        if (e.target.closest("[data-nextq]")) {
          i += 1;
          if (i < list.length) ask();
          else {
            const passed = correct >= L.pass;
            showResult(n, L, passed, score, `Đúng ${correct}/${list.length} câu`, spent);
          }
        }
      };
      ask();
      return { stop() { cancelAnimationFrame(frame); } };
    }

    // Cấp 2: phần 1 xếp mốc thời gian, phần 2 nối thông tin
    function playOrderMatch() {
      const L = J.LEVELS[1];
      const picked = shuffle(orderable).slice(0, 4).sort((a, b) => a.year - b.year);
      let shown = shuffle(picked);
      if (shown.length > 1 && shown.every((t, j) => t === picked[j])) shown.reverse();
      const rightRank = new Map(picked.map((t, r) => [t.k, r]));
      const chosen = new Map(); // mốc -> thứ tự người chơi chọn
      const locked = new Set();
      let checks = 0, orderScore = 0, orderOk = false, orderDone = false, msg = "";
      let t0 = 0, orderMs = 0, m0 = 0; // thời gian làm bài: lúc xếp mốc + lúc nối, không tính lúc xem đáp án giữa hai phần

      function renderOrder() {
        gameBox.innerHTML = gameHead(2, L, "Phần 1/2 · Xếp mốc thời gian") + `
          <p class="jr-q" tabindex="-1">Bấm lần lượt các sự kiện từ <strong>sớm nhất</strong> đến <strong>muộn nhất</strong>. Bấm lại để bỏ chọn.</p>
          <ol class="jr-order">${shown.map((t) => {
            const r = chosen.get(t.k);
            const isLocked = locked.has(t.k);
            return `<li><button type="button" class="jr-ord${isLocked ? " is-locked" : r != null ? " is-set" : ""}" data-ord="${t.k}"${isLocked || orderDone ? " disabled" : ""}
              aria-label="${esc(t.title)}${r != null ? `, đang ở vị trí ${r + 1}` : ""}">
              <span class="jr-ord-n">${r != null ? r + 1 : ""}</span><span class="jr-ord-t">${esc(t.title)}</span>
              ${isLocked || orderDone ? `<span class="jr-ord-when">${esc(t.when)}</span>` : ""}</button></li>`;
          }).join("")}</ol>
          <div class="jr-actions">${orderDone
            ? '<button type="button" class="jr-btn jr-btn-solid" data-to-match>Sang phần 2 →</button>'
            : `<button type="button" class="jr-btn jr-btn-line" data-ord-clear>Xếp lại</button>
               <button type="button" class="jr-btn jr-btn-solid" data-ord-check${chosen.size < shown.length ? " disabled" : ""}>Kiểm tra</button>`}</div>
          <p class="jr-feedback" aria-live="polite">${msg || `Được kiểm tra tối đa ${L.maxChecks} lần.`}</p>`;
      }
      function nextFreeRank() {
        const used = new Set(chosen.values());
        for (let r = 0; r < shown.length; r++) if (!used.has(r)) return r;
        return null;
      }
      function check() {
        checks += 1;
        for (const [k, r] of [...chosen]) {
          if (rightRank.get(k) === r) locked.add(k);
          else chosen.delete(k);
        }
        if (locked.size === shown.length) {
          orderOk = true;
          orderDone = true;
          orderScore = Math.max(10, 40 - 10 * (checks - 1));
          msg = `Đúng trình tự! +${orderScore} điểm.`;
        } else if (checks >= L.maxChecks) {
          orderDone = true;
          picked.forEach((t, r) => { chosen.set(t.k, r); locked.add(t.k); });
          msg = "Hết lượt kiểm tra. Đây là trình tự đúng, hãy ghi nhớ rồi sang phần 2.";
        } else {
          msg = `Đúng ${locked.size}/${shown.length} vị trí. Các mốc đúng được giữ lại, hãy xếp tiếp phần còn lại (còn ${L.maxChecks - checks} lần kiểm tra).`;
        }
        if (orderDone) { shown = picked; orderMs = performance.now() - t0; }
        renderOrder();
      }

      // Phần 2: nối
      const pairs = quiz.pairs;
      let sel = null, mistakes = 0;
      const matched = [];
      function renderMatch() {
        m0 = performance.now();
        const left = shuffle(pairs.map((_, k) => k));
        const right = shuffle(pairs.map((_, k) => k));
        gameBox.innerHTML = gameHead(2, L, "Phần 2/2 · Nối thông tin") + `
          <p class="jr-q" tabindex="-1">Chọn một ô bên trái rồi chọn ý đúng với nó bên phải.</p>
          <div class="jr-match">
            <div class="jr-match-col">${left.map((k) => `<button type="button" class="jr-m" data-side="a" data-m="${k}" aria-pressed="false">${esc(pairs[k].a)}</button>`).join("")}</div>
            <div class="jr-match-col">${right.map((k) => `<button type="button" class="jr-m jr-m-b" data-side="b" data-m="${k}" aria-pressed="false">${esc(pairs[k].b)}</button>`).join("")}</div>
          </div>
          <p class="jr-feedback" aria-live="polite" data-mfb>Được sai tối đa ${L.maxMistakes} lần để vượt cấp.</p>`;
        $(".jr-q", gameBox).focus({ preventScroll: true });
      }
      function pickMatch(btn) {
        const side = btn.dataset.side;
        const k = Number(btn.dataset.m);
        const fb = $("[data-mfb]", gameBox);
        if (!sel || sel.side === side) {
          if (sel) sel.btn.setAttribute("aria-pressed", "false");
          sel = { side, k, btn };
          btn.setAttribute("aria-pressed", "true");
          return;
        }
        const other = sel.btn;
        other.setAttribute("aria-pressed", "false");
        if (sel.k === k) {
          matched.push(k);
          const no = matched.length;
          [btn, other].forEach((b) => { b.disabled = true; b.classList.add("is-done"); b.dataset.no = no; });
          fb.textContent = `Đúng: ${pairs[k].a} — ${pairs[k].b}.`;
        } else {
          mistakes += 1;
          [btn, other].forEach((b) => { b.classList.add("is-wrong"); setTimeout(() => b.classList.remove("is-wrong"), 650); });
          fb.textContent = `Chưa khớp. Đã sai ${mistakes} lần.`;
        }
        sel = null;
        if (matched.length === pairs.length) {
          const ms = orderMs + (performance.now() - m0);
          const matchScore = Math.max(0, 40 - 5 * mistakes);
          const matchOk = mistakes <= L.maxMistakes;
          setTimeout(() => showResult(2, L, orderOk && matchOk, orderScore + matchScore,
            `Xếp mốc: ${orderOk ? `đúng sau ${checks} lần kiểm tra` : "chưa đạt"} · Nối: sai ${mistakes} lần`, ms), 500);
        }
      }

      gameBox.onclick = (e) => {
        if (e.target.closest("[data-quit]")) { closeGame(); return; }
        const o = e.target.closest("[data-ord]");
        if (o && !o.disabled) {
          const k = Number(o.dataset.ord);
          if (chosen.has(k)) chosen.delete(k);
          else { const r = nextFreeRank(); if (r != null) chosen.set(k, r); }
          msg = "";
          renderOrder();
          gameBox.querySelector(`[data-ord="${k}"]`)?.focus({ preventScroll: true });
          return;
        }
        if (e.target.closest("[data-ord-clear]")) {
          for (const k of [...chosen.keys()]) if (!locked.has(k)) chosen.delete(k);
          msg = "";
          renderOrder();
          return;
        }
        if (e.target.closest("[data-ord-check]")) { check(); return; }
        if (e.target.closest("[data-to-match]")) { renderMatch(); return; }
        const m = e.target.closest("[data-m]");
        if (m && !m.disabled) pickMatch(m);
      };
      t0 = performance.now();
      renderOrder();
      return { stop() {} };
    }

    function showResult(n, L, passed, score, line, ms) {
      document.body.classList.remove("jr-playing");
      const allStars = () => J.totals(index.sites.map((s) => s.id)).stars;
      const before = J.badge(allStars()).index;
      const res = J.recordLevel(id, n, score, passed, ms);
      const badge = J.badge(allStars());
      const stamped = passed ? J.checkStamp(id) : false;
      const st = J.levelState(id, n);
      const needMystery = passed && !J.hasStamp(id) && !J.peek(id)?.mystery?.solved;
      gameBox.innerHTML = `
        <div class="jr-result${passed ? " is-pass" : ""}">
          <p class="jr-no">Kết quả Cấp ${n}</p>
          <div class="jr-medal${passed ? "" : " is-dim"}" aria-hidden="true"><span>${"★".repeat(n)}</span></div>
          <h3>${passed ? `Vượt Cấp ${n}!${res.firstPass ? " Thêm một sao" : ""}` : "Chưa vượt cấp, thử lại nhé"}</h3>
          <p>${esc(line)} · <strong>${score} điểm</strong> trong ${J.duration(ms / 1000)}${res.isRecord ? " · kỷ lục mới!"
            : res.faster ? " · kỷ lục mới: bằng điểm mà nhanh hơn!"
            : ` · kỷ lục ${st.best} điểm${st.best > 0 && st.ms != null ? ` trong ${J.duration(st.ms / 1000)}` : ""}`}</p>
          ${badge.index > before ? `<p class="jr-badge-new"><span aria-hidden="true">${"★".repeat(badge.index)}</span> Huy hiệu mới: <strong>${esc(badge.name)}</strong></p>` : ""}
          ${stamped ? `<div class="jr-stamp-new"><div class="jr-seal"><span>${esc(data.short)}</span><small>${J.date(Date.now())}</small></div>
              <p><strong>Đã ghi dấu ấn ${esc(data.short)}!</strong></p>
              <p><a class="jr-btn jr-btn-gold jr-btn-sm" href="nha-su-hoc-tre.html#chung-nhan-${esc(id)}">Nhận chứng nhận, ảnh chia sẻ Facebook</a></p></div>` : ""}
          ${needMystery ? `<p class="jr-note">Giải mã bí mật ở <a href="#giai-ma">chặng 03</a> để ghi dấu ấn ${esc(data.short)}.</p>` : ""}
          <div class="jr-actions">
            ${passed && n < 3 ? `<button type="button" class="jr-btn jr-btn-solid" data-replay="${n + 1}">Lên Cấp ${n + 1} →</button>` : ""}
            <button type="button" class="jr-btn jr-btn-line" data-replay="${n}">Chơi lại</button>
            <button type="button" class="jr-btn jr-btn-line" data-quit>Về danh sách cấp</button>
            ${!passed ? "" : J.board ? '<a class="jr-btn jr-btn-line" href="nha-su-hoc-tre.html#bang-vang">Xem Bảng vàng</a>'
              : '<a class="jr-btn jr-btn-line" href="nha-su-hoc-tre.html#thong-tin">Ghi tên lên Bảng vàng</a>'}
          </div>
        </div>`;
      gameBox.onclick = (e) => {
        if (e.target.closest("[data-quit]")) { closeGame(); return; }
        const r = e.target.closest("[data-replay]");
        if (r) openGame(Number(r.dataset.replay));
      };
      if (passed) burst($(".jr-medal", gameBox));
      $(".jr-result h3", gameBox).setAttribute("tabindex", "-1");
      $(".jr-result h3", gameBox).focus({ preventScroll: true });
    }

    // ---------- Tuyến khám phá, trạng thái, các bước ----------
    const nameOf = (sid) => index.sites.find((s) => s.id === sid)?.short || sid;
    function renderRoutes() {
      const mine = (index.routes || []).filter((r) => r.stops.includes(id));
      $("[data-routes]").innerHTML = mine.map((r) => {
        const p = J.routeProgress(r);
        const at = r.stops.indexOf(id);
        const next = [...r.stops.slice(at + 1), ...r.stops.slice(0, at)].find((s) => !J.hasStamp(s));
        return `<article class="jr-route">
          <p class="jr-no">${p.done}/${p.total} dấu ấn</p>
          <h3>${esc(r.name)}</h3>
          <p>${esc(r.lead)}</p>
          <ol class="jr-route-stops">${r.stops.map((s) => `<li class="${J.hasStamp(s) ? "is-done" : ""}${s === id ? " is-here" : ""}"><a href="di-tich.html?id=${esc(s)}"${s === id ? ' aria-current="page"' : ""}>${esc(nameOf(s))}</a></li>`).join("")}</ol>
          <div class="jr-actions">
            ${next ? `<a class="jr-btn jr-btn-solid jr-btn-sm" href="di-tich.html?id=${esc(next)}">Điểm tiếp theo: ${esc(nameOf(next))} →</a>`
              : p.complete ? `<a class="jr-btn jr-btn-gold jr-btn-sm" href="nha-su-hoc-tre.html#tuyen-${esc(r.id)}">Nhận chứng nhận tuyến →</a>` : ""}
            <a class="jr-link" href="./?tuyen=${esc(r.id)}#ban-do">Xem tuyến trên bản đồ</a>
          </div>
        </article>`;
      }).join("") || "<p>Di tích này chưa thuộc tuyến nào.</p>";
    }

    function renderMe() {
      const r = J.peek(id);
      const s = J.stars(id);
      const parts = [`<span class="jr-me-stars" aria-label="${s} trên 3 sao">${J.starText(s)}</span>`, `${J.points(id)} điểm`];
      parts.push(J.hasStamp(id) ? `Đã ghi dấu ấn (${J.date(r.stampAt)}) · <a href="nha-su-hoc-tre.html#chung-nhan-${esc(id)}">Nhận chứng nhận</a>` : "Chưa ghi dấu ấn");
      if (r?.checkinAt) parts.push("Đã đến tận nơi");
      $("[data-me]").innerHTML = parts.join(" · ");
    }

    function renderSteps() {
      const done = {
        1: scenes.length > 0 && scenes.every((_, i) => J.isSeen(id, `story:${i}`)),
        2: tl.every((_, i) => J.isSeen(id, `timeline:${i}`)),
        3: Boolean(J.peek(id)?.mystery?.solved),
        4: Boolean(J.levelState(id, 1)?.passed),
      };
      $$("[data-step]").forEach((a) => a.classList.toggle("is-done", done[a.dataset.step]));
    }

    function refresh() {
      renderClues();
      renderSteps();
      renderMe();
      renderRoutes();
      if (!levelsBox.hidden) renderLevels();
    }
    window.addEventListener("dlqt:progress", refresh);
    refresh();
    renderLevels();

    // Máy tự gửi điểm lên Bảng vàng: báo khi lên hạng.
    window.addEventListener("dlqt:board", (e) => {
      const { me, before, removed, message } = e.detail || {};
      if (removed) { toast(esc(message), "is-red"); return; }
      if (!me?.rank || me.hidden) return;
      if (!before?.rank) toast(`Tên bạn đã lên Bảng vàng: hạng <strong>${me.rank}</strong>`, "is-gold");
      else if (me.rank < before.rank) toast(`Bảng vàng: bạn lên hạng <strong>${me.rank}</strong>`, "is-gold");
    });

    // Chặng đang xem được tô trên thanh bốn chặng
    if ("IntersectionObserver" in window) {
      const stepLinks = $$("[data-step]");
      const io = new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          for (const a of stepLinks) {
            if (a.getAttribute("href") === `#${en.target.id}`) a.setAttribute("aria-current", "step");
            else a.removeAttribute("aria-current");
          }
        }
      }, { rootMargin: "-45% 0px -50% 0px" });
      ["kham-pha", "nguoc-dong", "giai-ma", "thu-thach"].forEach((sid) => io.observe(document.getElementById(sid)));
    }

    // Hướng dẫn viên AI (web/chat.js) hỏi đúng di tích này, gợi ý câu hỏi riêng.
    const chatCtx = { id, name: data.name, suggestions: data.askAI || [] };
    window.DLQT_CHAT_CONTEXT = chatCtx;
    const askBox = $("[data-ask-box]");
    function linkChat() {
      if (!window.DLQT?.chat) return false;
      window.DLQT.chat.setContext(chatCtx);
      askBox.hidden = false;
      return true;
    }
    if (!linkChat()) window.addEventListener("dlqt:chat-ready", linkChat, { once: true });
    $("[data-ask]").addEventListener("click", () => window.DLQT?.chat?.open(chatCtx));

    if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
})();
