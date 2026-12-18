// Trang "Nhà sử học trẻ Quảng Trị" (nha-su-hoc-tre.html): Dấu ấn lịch sử, Huy hiệu nhà sử học trẻ,
// Bảng vàng tuổi trẻ Quảng Trị, tuyến khám phá, chứng nhận in được và ảnh chứng nhận để chia sẻ (web/anh-chung-nhan.js).
// Tiến trình, họ tên, lớp, trường đọc từ web/journey-store.js (lưu trên máy này). Bảng vàng không cần mã lớp:
// học sinh ghi họ tên, lớp, trường một lần; từ đó điểm, huy hiệu, số dấu ấn tự gửi lên mỗi khi tăng.
(function () {
  const J = window.DLQT_JOURNEY;
  const { esc } = J;
  const app = document.getElementById("jr-app");
  const $ = (sel) => app.querySelector(sel);
  const num = (n) => Number(n).toLocaleString("vi-VN");
  // Lúc đạt mức điểm và thời gian làm bài đang có (dòng nhỏ dưới thời gian hoàn thành trên Bảng vàng), theo giờ Việt Nam,
  // máy đặt múi giờ nào cũng vậy:
  // "13:05, 18/12/2026" (có dấu phẩy: chỉ cách một khoảng trắng thì giờ và ngày dính vào nhau).
  const two = (n) => String(n).padStart(2, "0");
  const when = (iso) => {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return "";
    const v = new Date(t + 7 * 3600e3); // UTC+7, Việt Nam không đổi giờ theo mùa
    return `<time datetime="${new Date(t).toISOString()}">${two(v.getUTCHours())}:${two(v.getUTCMinutes())}, ${two(v.getUTCDate())}/${two(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}</time>`;
  };
  let index = null;
  let cert = null; // chứng nhận đang mở: { kind: "route" | "site" | "stamps" | "badge" | "board", id }

  J.index().then((idx) => {
    index = idx;
    app.innerHTML = layoutHtml();
    bindBoard();
    render();
    openFromHash();
    loadBoard();
    loadShareOrigin();
    window.addEventListener("dlqt:progress", render);
    window.addEventListener("dlqt:board", onBoard);
    window.addEventListener("hashchange", openFromHash);
  }).catch((err) => {
    console.error(err);
    app.innerHTML = `<div class="jr-wrap jr-error"><h1>Chưa mở được Dấu ấn lịch sử</h1><p>${esc(err.message)}</p></div>`;
  });

  const site = (sid) => index.sites.find((s) => s.id === sid);
  const totals = () => J.totals(index.sites.map((s) => s.id));
  // "10A1" → "Lớp 10A1"; ai đã gõ "Lớp 10A1" thì giữ nguyên. Tương tự với "Trường".
  const classLabel = (c) => (/^lớp(\s|$)/iu.test(c) ? c : `Lớp ${c}`);
  const schoolLabel = (s) => (/^trường(\s|$)/iu.test(s) ? s : `Trường ${s}`);
  const whoLine = (p, full) => [p.className && classLabel(p.className), p.school && (full ? schoolLabel(p.school) : p.school)].filter(Boolean).join(" · ");
  // Cách ghi một Dấu ấn lịch sử (checkStamp() ở web/journey-store.js), nhắc ở các ô chứng nhận còn khóa.
  const STAMP_HOW = "ở một di tích, giải mã bí mật (chặng 03) và vượt Cấp 1";

  /**
   * #tuyen-<mã tuyến>: tuyến đã xong thì mở chứng nhận, chưa xong thì cuộn tới thẻ tuyến.
   * #chung-nhan-<mã di tích>: di tích đã ghi dấu ấn thì mở chứng nhận di tích đó, chưa thì cuộn tới mục Dấu ấn.
   * Mốc khác (#bang-vang, #thong-tin…) thì cuộn tới mục đó.
   */
  function openFromHash() {
    const h = location.hash;
    const route = index.routes.find((r) => h === `#tuyen-${r.id}`);
    const sid = h.startsWith("#chung-nhan-") ? h.slice("#chung-nhan-".length) : null;
    let open = null;
    if (route && J.routeProgress(route).complete) open = { kind: "route", id: route.id };
    if (sid && site(sid) && J.hasStamp(sid)) open = { kind: "site", id: sid };
    if (open) { cert = open; render(); }
    const target = open ? "chung-nhan" : sid ? "dau-an" : h.slice(1);
    if (target) document.getElementById(target)?.scrollIntoView();
  }

  // Khung cố định: ô ghi tên Bảng vàng nằm riêng để không mất chữ đang gõ khi tiến trình đổi.
  function layoutHtml() {
    const link = (href, long, short) => `<a href="#${href}"><span class="jr-long">${long}</span><span class="jr-short">${short}</span></a>`;
    return `
      <div data-hero></div>
      <nav class="jr-steps" aria-label="Các mục trong trang"><div class="jr-wrap">
        ${link("dau-an", "Dấu ấn lịch sử", "Dấu ấn")}
        ${link("huy-hieu", "Huy hiệu nhà sử học trẻ", "Huy hiệu")}
        ${link("bang-vang", "Bảng vàng tuổi trẻ Quảng Trị", "Bảng vàng")}
        ${link("tuyen", "Tuyến và chứng nhận", "Tuyến")}
      </div></nav>
      <div data-marks></div>
      <section class="jr-sec jr-sec-dark" id="bang-vang"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Xếp hạng</p><h2>Bảng vàng tuổi trẻ Quảng Trị</h2>
          <p>Ghi họ tên, lớp, trường một lần. Từ đó điểm, huy hiệu, dấu ấn và thời gian làm bài của bạn tự cập nhật lên bảng mỗi khi chơi trên máy này.</p></div>
        <div class="jr-board-me" id="thong-tin">
          <div class="jr-board-joined" data-board-joined hidden></div>
          <form class="jr-board-form" data-board-form>
            <div class="jr-field-name"><label for="bv-ten">Họ và tên</label><input id="bv-ten" maxlength="60" minlength="2" autocomplete="name" required></div>
            <div class="jr-field-class"><label for="bv-lop">Lớp</label><input id="bv-lop" maxlength="30" autocomplete="off" placeholder="Ví dụ: 10A1" required></div>
            <div class="jr-field-school"><label for="bv-truong">Trường</label><input id="bv-truong" maxlength="100" minlength="2" autocomplete="organization" placeholder="Ví dụ: THPT Đông Hà" required></div>
            <div class="jr-board-autobox">
              <p class="jr-board-cap">Tự điền từ tiến trình trên máy này</p>
              <dl class="jr-board-auto" data-board-auto></dl>
            </div>
            <div class="jr-actions">
              <button type="submit" class="jr-btn jr-btn-gold" data-board-send>Ghi tên lên Bảng vàng</button>
              <button type="button" class="jr-btn jr-btn-line" data-profile-save>Chỉ lưu trên máy này</button>
              <button type="button" class="jr-btn jr-btn-line" data-edit-cancel hidden>Hủy</button>
            </div>
            <p class="jr-small">Ghi tên lên Bảng vàng thì họ tên, lớp, trường cùng điểm, huy hiệu, số dấu ấn và thời gian hoàn thành hiện công khai trên bảng; điểm do máy này tự gửi mỗi khi tăng.
              Bạn tự gỡ tên được bất cứ lúc nào; thầy cô có thể ẩn hoặc gỡ tên không phù hợp. "Chỉ lưu trên máy này" thì không gửi đi đâu, chỉ dùng để in chứng nhận.</p>
          </form>
        </div>
        <p class="jr-board-msg" data-board-msg role="status"></p>
        <div class="jr-board-list" data-board-list><p class="jr-small">Đang tải Bảng vàng…</p></div>
        <div data-board-share></div>
      </div></section>
      <div data-more></div>`;
  }

  function render() {
    const t = totals();
    const n = index.sites.length;
    const maxStars = n * J.LEVELS.length;
    const badge = J.badge(t.stars);
    const p = J.profile;
    const who = whoLine(p);
    $("[data-hero]").innerHTML = `
      <section class="jr-mine-hero"><div class="jr-wrap">
        <p class="jr-eyebrow">Nhà sử học trẻ Quảng Trị</p>
        <h1>${p.name ? esc(p.name) : "Hành trình khám phá lịch sử"}</h1>
        ${who ? `<p class="jr-mine-who">${esc(who)}</p>` : ""}
        <div class="jr-rank">
          <div class="jr-rank-badge${badge.index ? "" : " is-empty"}" aria-hidden="true">${badge.index ? "★".repeat(badge.index) : "☆"}</div>
          <div>
            <p class="jr-rank-label">Huy hiệu nhà sử học trẻ</p>
            <p class="jr-rank-name">${esc(badge.name)}</p>
            <p>${badge.next ? `Còn ${badge.toNext} sao để nhận huy hiệu “${esc(badge.next)}”.` : "Bạn đã nhận huy hiệu cao nhất."}</p>
            <div class="jr-meter" role="progressbar" aria-label="Số sao đã có" aria-valuemin="0" aria-valuemax="${maxStars}" aria-valuenow="${t.stars}"><span style="width:${((100 * t.stars) / maxStars).toFixed(1)}%"></span></div>
          </div>
        </div>
        <dl class="jr-stats">
          <div><dt>Dấu ấn</dt><dd>${t.stamps}/${n}</dd></div>
          <div><dt>Sao</dt><dd>${t.stars}/${maxStars}</dd></div>
          <div><dt>Điểm</dt><dd>${num(t.points)}</dd></div>
          <div><dt>Đã đến</dt><dd>${t.checkins}/${n}</dd></div>
        </dl>
      </div></section>`;

    $("[data-marks]").innerHTML = `
      <section class="jr-sec" id="dau-an"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Phần ghi nhận</p><h2>Dấu ấn lịch sử</h2>
          <p>Giải mã bí mật và vượt Cấp 1 ở một di tích để ghi một dấu ấn. Viền vàng là bạn đã quét mã QR tại di tích.</p></div>
        <ol class="jr-stamps">${index.sites.map(stampHtml).join("")}</ol>
        ${shareBoxHtml("stamps", "dau-an", {
          title: t.stamps ? `Chứng nhận Dấu ấn lịch sử: ${t.stamps}/${n} di tích` : "Chứng nhận Dấu ấn lịch sử",
          ready: t.stamps > 0, why: "Ghi ít nhất một Dấu ấn lịch sử để nhận chứng nhận này." })}
      </div></section>
      <section class="jr-sec jr-sec-alt" id="huy-hieu"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Phần thưởng</p><h2>Huy hiệu nhà sử học trẻ</h2>
          <p>Mỗi cấp thử thách vượt qua ở một di tích được một sao. Gom đủ sao để lên huy hiệu.</p></div>
        <ol class="jr-badges">${J.BADGES.slice(1).map((b, i) => badgeHtml(b, i + 1, t.stars)).join("")}</ol>
        ${shareBoxHtml("badge", String(badge.index), {
          title: badge.index ? `Chứng nhận Huy hiệu “${badge.name}”` : "Chứng nhận Huy hiệu nhà sử học trẻ",
          ready: badge.index > 0 && t.stamps > 0,
          why: badge.index ? `Cần ít nhất một Dấu ấn lịch sử để nhận chứng nhận huy hiệu: ${STAMP_HOW}.` : "Ghi Dấu ấn lịch sử đầu tiên để nhận huy hiệu và chứng nhận." })}
      </div></section>`;

    const c = cert && certData(cert, badge);
    $("[data-more]").innerHTML = `
      <section class="jr-sec jr-sec-alt" id="tuyen"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Tuyến khám phá</p><h2>Hoàn thành tuyến, nhận chứng nhận</h2>
          <p>Ghi dấu ấn ở mọi điểm của một tuyến là nhận được chứng nhận tuyến đó.</p></div>
        <div class="jr-routes">${index.routes.map(routeHtml).join("")}</div>
      </div></section>
      ${c ? `<section class="jr-sec" id="chung-nhan">${certHtml(c)}</section>` : ""}
      <section class="jr-sec"><div class="jr-wrap jr-mine-settings">
        <h2>Tiến trình trên máy này</h2>
        <p class="jr-small">Điểm, sao, dấu ấn và họ tên, lớp, trường lưu trong trình duyệt của máy này. Đổi máy, dùng chế độ ẩn danh hoặc xóa dữ liệu trình duyệt sẽ mất tiến trình.
          Xóa tiến trình không gỡ tên trên Bảng vàng: muốn gỡ thì bấm “Gỡ tên khỏi Bảng vàng” trước.</p>
        <button type="button" class="jr-btn jr-btn-line" data-reset>Xóa toàn bộ tiến trình trên máy này</button>
      </div></section>`;
    renderMe();
    if (c) prepareImage(c);
  }

  // ---------- Dấu ấn, huy hiệu ----------
  function stampHtml(s) {
    const r = J.peek(s.id);
    const on = J.hasStamp(s.id);
    const status = on ? `${num(J.points(s.id))} điểm` : r ? "Đang khám phá →" : "Bắt đầu hành trình →";
    return `<li><a class="jr-stamp${on ? " is-on" : ""}${r?.checkinAt ? " is-checkin" : ""}" href="di-tich.html?id=${esc(s.id)}">
      <span class="jr-seal"><span>${esc(s.short)}</span><small>${on ? J.date(r.stampAt) : "Chưa ghi"}</small></span>
      <strong>${esc(s.name)}</strong>
      <span class="jr-stamp-stars" aria-label="${J.stars(s.id)} trên 3 sao">${J.starText(J.stars(s.id))}</span>
      <span class="jr-small">${status}${r?.checkinAt ? " · Đã đến tận nơi" : ""}</span>
    </a>${on ? `<button type="button" class="jr-stamp-cert" data-cert-site="${esc(s.id)}">Nhận chứng nhận</button>` : ""}</li>`;
  }

  function badgeHtml(b, level, stars) {
    const on = stars >= b.min;
    return `<li class="jr-badge${on ? " is-on" : ""}">
      <div class="jr-medal${on ? "" : " is-dim"}" aria-hidden="true"><span>${"★".repeat(level)}</span></div>
      <strong>${esc(b.name)}</strong>
      <span class="jr-small">${on ? `Đã nhận · từ ${b.min} sao` : `Cần ${b.min} sao, còn ${b.min - stars} sao nữa`}</span>
    </li>`;
  }

  // ---------- Bảng vàng tuổi trẻ Quảng Trị ----------
  const board = { data: null };
  let editing = false; // đã ghi tên và đang sửa họ tên, lớp, trường

  function bindBoard() {
    fillForm();
    $("[data-board-form]").addEventListener("submit", submitBoard);
    if (J.joinPending) say(`Tên của bạn chưa tới được máy chủ. ${WAIT}`);
  }

  // Bấm ghi tên mà chưa gửi được (mất mạng, máy chủ bận): web/journey-store.js nhớ lại và tự gửi, không phải bấm lại.
  const transient = (err) => !err.status || err.status === 429 || err.status >= 500;
  const WAIT = "Máy đã nhớ họ tên, lớp, trường và sẽ tự ghi lên Bảng vàng khi gửi được (cứ để trang mở, hoặc lần sau mở lại trang).";
  const waitText = (err) => `${err.status === 429 ? "Nhiều bạn đang ghi tên cùng lúc." : err.status ? "Máy chủ đang bận." : "Chưa kết nối được máy chủ."} ${WAIT}`;
  function joinedText(me, updating) {
    const done = updating ? "Đã cập nhật." : "Đã ghi tên lên Bảng vàng.";
    return me.hidden ? `${done} Tên của bạn đang tạm ẩn, chờ thầy cô xem lại.`
      : me.rank ? `${done} Bạn đang ở hạng ${num(me.rank)}/${num(me.total)}.`
        : `${done} Có điểm là tên bạn tự hiện trên bảng.`;
  }

  /** Điền sẵn họ tên, lớp, trường đã lưu trên máy này. */
  function fillForm() {
    const p = J.profile;
    $("#bv-ten").value = p.name;
    $("#bv-lop").value = p.className;
    $("#bv-truong").value = p.school;
  }
  const readForm = () => ({ name: $("#bv-ten").value, className: $("#bv-lop").value, school: $("#bv-truong").value });

  function say(text, kind = "") {
    const msg = $("[data-board-msg]");
    msg.className = `jr-board-msg${kind ? ` is-${kind}` : ""}`;
    msg.textContent = text || "";
  }

  // Điểm, huy hiệu, dấu ấn, sao, thời gian làm bài: tự điền từ tiến trình, người học không phải gõ.
  function autoHtml() {
    const t = totals();
    const n = index.sites.length;
    const badge = J.badge(t.stars);
    return `<div><dt>Điểm</dt><dd>${num(t.points)}</dd></div>
      <div><dt>Huy hiệu</dt><dd>${badge.index ? esc(badge.name) : "Chưa có"}</dd></div>
      <div><dt>Dấu ấn</dt><dd>${t.stamps}/${n}</dd></div>
      <div><dt>Sao</dt><dd>${t.stars}/${n * J.LEVELS.length}</dd></div>
      <div><dt>Thời gian làm bài</dt><dd>${t.seconds > 0 ? J.duration(t.seconds) : "—"}</dd></div>`;
  }

  function joinedHtml(me) {
    const p = J.profile;
    const status = me.hidden ? "Tên của bạn đang tạm ẩn trên bảng, chờ thầy cô xem lại."
      : me.rank ? `Bạn đang ở hạng <strong>${num(me.rank)}</strong>/${num(me.total)} trên Bảng vàng.`
        : "Có điểm là tên bạn tự hiện trên bảng.";
    return `<p class="jr-board-who"><strong>${esc(p.name)}</strong><span>${esc(whoLine(p))}</span></p>
      <p class="jr-board-rank">${status}</p>
      <dl class="jr-board-auto">${autoHtml()}</dl>
      <p class="jr-small">Điểm, huy hiệu, dấu ấn và thời gian làm bài tự cập nhật lên bảng mỗi khi bạn chơi trên máy này.</p>
      <div class="jr-actions">
        <button type="button" class="jr-btn jr-btn-line jr-btn-sm" data-board-edit>Sửa họ tên, lớp, trường</button>
        <button type="button" class="jr-btn jr-btn-line jr-btn-sm" data-board-leave>Gỡ tên khỏi Bảng vàng</button>
      </div>`;
  }

  /** Chưa ghi tên (hoặc đang sửa): hiện ô nhập. Đã ghi tên: hiện tên, hạng và nút sửa, gỡ. */
  function renderMe() {
    const me = J.board;
    const showForm = !me || editing;
    $("[data-board-form]").hidden = !showForm;
    $("[data-board-joined]").hidden = showForm;
    if (!showForm) $("[data-board-joined]").innerHTML = joinedHtml(me);
    $("[data-board-auto]").innerHTML = autoHtml();
    $("[data-board-send]").textContent = me ? "Cập nhật Bảng vàng" : "Ghi tên lên Bảng vàng";
    $("[data-profile-save]").hidden = Boolean(me);
    $("[data-edit-cancel]").hidden = !me;
    // Chứng nhận Bảng vàng: chỉ vẽ lại khi có thay đổi, để không mất chữ đang gõ khi máy tự gửi điểm.
    // Như hai ô Dấu ấn, Huy hiệu: phải có ít nhất một Dấu ấn, vì chứng nhận ghi hành trình khám phá đã hoàn thành
    // (certData() trả null nếu chưa có). Có điểm, có sao mà chưa giải mã bí mật thì vẫn chưa có Dấu ấn.
    const stamps = totals().stamps;
    const ready = Boolean(me?.rank) && !me.hidden && stamps > 0;
    const why = !me ? `Ghi tên lên Bảng vàng ở trên${stamps ? "" : " và có ít nhất một Dấu ấn lịch sử"} để nhận chứng nhận Bảng vàng.`
      : me.hidden ? "Tên của bạn đang tạm ẩn trên bảng, chờ thầy cô xem lại."
        : !me.rank ? "Có điểm là tên bạn hiện trên bảng. Có thêm ít nhất một Dấu ấn lịch sử là nhận được chứng nhận."
          : `Tên bạn đã có trên Bảng vàng. Để nhận chứng nhận, cần ít nhất một Dấu ấn lịch sử: ${STAMP_HOW}.`;
    const html = shareBoxHtml("board", "bang-vang", {
      title: "Chứng nhận Bảng vàng tuổi trẻ Quảng Trị", ready, why }); // chứng nhận không ghi hạng
    const box = $("[data-board-share]");
    if (box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; }
  }

  // ---------- Ô chia sẻ chứng nhận ở mục Dấu ấn, Huy hiệu, Bảng vàng ----------
  // Ghi họ tên, lớp, trường ngay tại chỗ (không cần mã lớp, số thứ tự), rồi chia sẻ lên Facebook, tải ảnh hoặc xem chứng nhận.
  function shareBoxHtml(kind, id, { title, ready, why }) {
    const p = J.profile;
    const field = (key, label, max, ph, auto) => `<label class="jr-share-f jr-share-${key}"><span>${label}</span>
      <input data-sf="${key}" maxlength="${max}" value="${esc(p[key])}" placeholder="${ph}" autocomplete="${auto}"></label>`;
    // Nút luôn bấm được: chưa đủ điều kiện thì bấm vào sẽ báo rõ lý do ngay dưới nút (nút mờ dễ tưởng trang bị lỗi).
    const off = ready ? "" : ' aria-disabled="true"';
    return `<div class="jr-share${ready ? "" : " is-locked"}" data-share-kind="${kind}" data-share-id="${esc(id)}" data-share-why="${ready ? "" : esc(why)}">
      <p class="jr-share-cap">Chia sẻ chứng nhận</p>
      <h3>${esc(title)}</h3>
      <div class="jr-share-fields">
        ${field("name", "Họ và tên", 60, "Ví dụ: Nguyễn Văn An", "name")}
        ${field("className", "Lớp", 30, "Ví dụ: 10A1", "off")}
        ${field("school", "Trường", 100, "Ví dụ: THPT Đông Hà", "organization")}
      </div>
      <div class="jr-actions">
        <button type="button" class="jr-btn jr-btn-fb" data-share-go="fb"${off}>Chia sẻ lên Facebook</button>
        <button type="button" class="jr-btn jr-btn-gold" data-share-go="img"${off}>Tải ảnh chứng nhận</button>
        <button type="button" class="jr-btn jr-btn-line" data-share-go="view"${off}>Xem chứng nhận</button>
      </div>
      <p class="jr-small" data-share-msg role="status">${ready ? "Họ tên, lớp, trường lưu trên máy này và in lên chứng nhận." : esc(why)}</p>
    </div>`;
  }

  function shareFromBox(box, how) {
    const msg = box.querySelector("[data-share-msg]");
    const next = { kind: box.dataset.shareKind, id: box.dataset.shareId };
    // Ô chưa khóa mà tiến trình chưa đủ (ô vẽ từ trước khi tiến trình đổi): báo lý do, đừng để bấm mà không thấy gì.
    const why = box.dataset.shareWhy || (certData(next, J.badge(totals().stars)) ? ""
      : `Chưa nhận được chứng nhận này: cần ít nhất một Dấu ấn lịch sử (${STAMP_HOW}).`);
    if (why) {
      msg.textContent = why;
      msg.classList.add("is-err");
      return;
    }
    const val = (k) => box.querySelector(`[data-sf="${k}"]`).value.trim().replace(/\s+/g, " ");
    const prof = { name: val("name"), className: val("className"), school: val("school") };
    const bad = (prof.name.match(/\p{L}/gu) || []).length < 2 ? ["name", "Em ghi họ và tên (ít nhất 2 chữ cái)."]
      : !prof.className ? ["className", "Em ghi lớp, ví dụ 10A1."]
        : !/\p{L}/u.test(prof.school) || prof.school.length < 2 ? ["school", "Em ghi tên trường, ví dụ THPT Đông Hà."] : null;
    if (bad) {
      msg.textContent = bad[1];
      msg.classList.add("is-err");
      box.querySelector(`[data-sf="${bad[0]}"]`).focus();
      return;
    }
    const before = J.profile;
    const changed = ["name", "className", "school"].some((k) => before[k] !== prof[k]);
    if (changed) J.setProfile(prof);
    if (!editing) fillForm();
    // Đã ghi tên lên Bảng vàng mà sửa họ tên, lớp, trường: cập nhật luôn trên bảng.
    const update = changed && J.board ? () => J.joinBoard() : null;
    cert = next;
    render();
    if (how === "fb") shareFacebook(update);
    else {
      update?.().catch(() => {});
      if (how === "img") useImage("download");
    }
    document.getElementById("chung-nhan")?.scrollIntoView();
  }

  function showBoard(data) {
    board.data = data;
    renderBoard();
  }

  // Máy đã ghi tên: gửi điểm mới nhất (máy chủ trả về cả bảng). Chưa ghi tên: chỉ xem bảng.
  async function loadBoard() {
    if (J.board || J.joinPending) {
      try {
        if (await J.syncBoard()) return; // bảng đã vẽ qua sự kiện dlqt:board
      } catch (err) {
        if (err.status === 400 || err.status === 429) say(err.message, "err");
      }
    }
    try {
      showBoard(await window.DLQT.api("/api/bang-vang"));
    } catch (err) {
      // 503: máy chủ báo rõ việc thầy cô cần làm. Lỗi khác: trang tĩnh không có máy chủ, hoặc mất mạng.
      const text = err.status === 503 ? err.message : "Chưa kết nối được máy chủ nên chưa hiện được Bảng vàng. Điểm của bạn vẫn lưu trên máy này.";
      $("[data-board-list]").innerHTML = `<p class="jr-board-empty">${esc(text)}</p>`;
    }
  }

  // Máy tự gửi điểm (ở trang này hay thẻ khác), tự gỡ tên, hoặc thầy cô đã gỡ tên.
  function onBoard(e) {
    const d = e.detail || {};
    if (d.students) showBoard(d);
    if (d.me && !d.before) say(joinedText(d.me), "ok"); // ghi tên xong, kể cả lần máy tự gửi lại
    if (d.error) say(d.error, "err"); // máy tự gửi nhưng máy chủ không nhận (dữ liệu chưa hợp lệ)
    if (d.removed) { editing = false; fillForm(); say(d.message, "err"); }
    if (d.left && !d.students) loadBoard();
    renderMe();
  }

  async function submitBoard(e) {
    e.preventDefault();
    if (!e.target.reportValidity()) return;
    J.setProfile(readForm());
    fillForm(); // hiện lại đúng như đã lưu (bỏ khoảng trắng thừa)
    const btn = $("[data-board-send]");
    const updating = Boolean(J.board);
    btn.disabled = true;
    say(updating ? "Đang cập nhật Bảng vàng…" : "Đang ghi tên lên Bảng vàng…");
    try {
      const { me } = await J.joinBoard();
      editing = false;
      say(joinedText(me, updating), "ok");
    } catch (err) {
      if (transient(err)) {
        editing = false;
        say(waitText(err));
      } else say(err.message, "err");
    } finally {
      btn.disabled = false;
      renderMe();
    }
  }

  function renderBoard() {
    const rows = board.data.students || [];
    const me = J.board;
    if (!rows.length) {
      $("[data-board-list]").innerHTML = '<p class="jr-board-empty">Chưa có ai trên Bảng vàng. Hãy là người đầu tiên!</p>';
      return;
    }
    const place = (rank) => `<td><span class="jr-place${rank <= 3 ? ` is-top${rank}` : ""}">${num(rank)}</span></td>`;
    const mine = (on, label) => (on ? ` <em>${label}</em>` : "");
    const sub = (text) => `<span class="jr-board-sub">${esc(text)}</span>`;
    // Thời gian hoàn thành: thời gian làm bài (bằng điểm thì ai nhanh hơn đứng trên), dòng nhỏ bên dưới là lúc đạt.
    // Cột riêng ở cuối; màn hình hẹp thì thành dòng nhỏ dưới tên (CSS chọn một trong hai).
    const studentRow = (r, rank, isMe) => {
      const badge = J.badge(r.stars);
      const took = r.seconds > 0 ? J.duration(r.seconds) : ""; // 0: chưa làm cấp thử thách nào; null: máy chơi từ bản cũ, chưa đo
      const at = when(r.reachedAt);
      return `<tr${isMe ? ' class="is-mine"' : ""}>${place(rank)}
        <th scope="row">${esc(r.name)}${mine(isMe, "Bạn")}${sub(`${classLabel(r.className)} · ${r.school}`)}${took ? `<span class="jr-board-sub jr-board-when-sub">Hoàn thành trong ${took}</span>` : ""}</th>
        <td>${badge.index ? esc(badge.name) : "—"}${sub(`${num(r.stars)} sao`)}</td>
        <td class="jr-hide-s">${num(r.stamps)}</td>
        <td><strong>${num(r.points)}</strong></td>
        <td class="jr-board-when">${took || "—"}${at ? `<span class="jr-board-sub">lúc ${at}</span>` : ""}</td></tr>`;
    };
    let body = rows.map((r, i) => studentRow(r, i + 1, me?.id === r.id)).join("");
    // Ngoài top: thêm hàng của mình ở cuối, đúng hạng.
    if (me?.rank > rows.length && !rows.some((r) => r.id === me.id)) {
      const p = J.profile;
      body += '<tr class="jr-board-gap" aria-hidden="true"><td colspan="6">⋯</td></tr>'
        + studentRow({ name: p.name, className: p.className, school: p.school, points: me.points, stars: me.stars, stamps: me.stamps, seconds: me.seconds, reachedAt: me.reachedAt }, me.rank, true);
    }
    $("[data-board-list]").innerHTML = `<p class="jr-small jr-board-rule">Xếp theo điểm. Bằng điểm thì ai làm bài nhanh hơn đứng trên
      (thời gian làm bài: cộng các cấp thử thách, mỗi cấp lấy lần điểm cao nhất, không tính lúc đọc giải thích).</p>
      <table class="jr-board jr-board-students">
      <caption class="sr-only">Bảng vàng tuổi trẻ Quảng Trị</caption>
      <thead><tr><th scope="col">Hạng</th><th scope="col">Học sinh</th><th scope="col">Huy hiệu</th><th scope="col" class="jr-hide-s">Dấu ấn</th><th scope="col">Điểm</th><th scope="col" class="jr-board-when">Thời gian hoàn thành</th></tr></thead>
      <tbody>${body}</tbody></table>`;
  }

  // ---------- Tuyến khám phá và chứng nhận ----------
  function routeHtml(route) {
    const p = J.routeProgress(route);
    return `<article class="jr-route${p.complete ? " is-complete" : ""}" id="tuyen-${esc(route.id)}">
      <p class="jr-no">${p.done}/${p.total} dấu ấn</p>
      <h3>${esc(route.name)}</h3>
      <p>${esc(route.lead)}</p>
      <ol class="jr-route-stops">${route.stops.map((sid) => `<li class="${J.hasStamp(sid) ? "is-done" : ""}"><a href="di-tich.html?id=${esc(sid)}">${esc(site(sid)?.short || sid)}</a></li>`).join("")}</ol>
      <div class="jr-actions">
        ${p.complete
          ? `<button type="button" class="jr-btn jr-btn-gold jr-btn-sm" data-cert="${esc(route.id)}">Chứng nhận, ảnh chia sẻ</button>`
          : `<span class="jr-small">Còn ${p.total - p.done} di tích nữa</span>`}
        <a class="jr-link" href="./?tuyen=${esc(route.id)}#ban-do">Xem trên bản đồ</a>
      </div>
    </article>`;
  }

  /**
   * Nội dung chứng nhận, dùng chung cho bản in và ảnh chia sẻ; khớp certContent() ở server/cert-image.js.
   * Ghi đơn giản: họ tên, lớp, trường, "Đã đạt danh hiệu" (label) và danh hiệu hoàn thành tương ứng (title); dưới cùng là ngày.
   * c: { kind: "route" | "site" | "stamps" | "badge" | "board", id }
   */
  function certData(c, badge) {
    let sites;
    let title;
    const label = "Đã đạt danh hiệu";
    let list = ""; // di tích đã ghi dấu ấn, chỉ thêm vào câu chia sẻ khi chưa đủ cả bảy
    let badgeName = badge.index > 0 ? badge.name : "";
    const many = ["stamps", "badge", "board"].includes(c.kind);
    if (many) {
      sites = index.sites.filter((s) => J.hasStamp(s.id));
      if (!sites.length) return null;
      const n = sites.length;
      const all = n === index.sites.length;
      if (c.kind === "badge") {
        const b = J.BADGES[Number(c.id)];
        if (!b || Number(c.id) < 1 || totals().stars < b.min) return null;
        badgeName = b.name;
        title = b.name;
      } else {
        // Dấu ấn lịch sử và Bảng vàng: hành trình khám phá đã hoàn thành, khớp các Dấu ấn trên chứng nhận;
        // mới có một di tích thì ghi thẳng tên di tích.
        // Chứng nhận Bảng vàng không ghi chữ Bảng vàng và hạng, nhưng vẫn phải có tên trên bảng mới nhận được.
        if (c.kind === "board" && (!J.board?.rank || J.board.hidden)) return null;
        title = n === 1 ? `Hoàn thành hành trình khám phá ${sites[0].name}` : `Hoàn thành hành trình khám phá ${all ? `cả ${n}` : n} di tích`;
        if (n > 1 && !all) list = sites.map((s) => s.name).join(", ");
      }
    } else if (c.kind === "site") {
      const s = site(c.id);
      if (!s) return null;
      sites = [s];
      title = `Hoàn thành hành trình khám phá ${s.name}`;
    } else {
      const route = index.routes.find((r) => r.id === c.id);
      if (!route) return null;
      sites = route.stops.map(site).filter(Boolean);
      title = sites.length === index.sites.length ? "Hoàn thành Hành trình khám phá lịch sử" : `Hoàn thành tuyến “${route.name}”`;
    }
    const p = J.profile;
    // Dấu ấn, Huy hiệu, Bảng vàng: ghi ngày nhận chứng nhận (hôm nay); di tích, tuyến: ngày ghi dấu ấn cuối.
    const doneAt = many ? Date.now() : Math.max(...sites.map((s) => J.peek(s.id)?.stampAt || 0));
    const day = new Date(doneAt || Date.now());
    return {
      ...c, sites, label, title, sentence: certSentence(c.kind, label, title, list),
      name: p.name, className: p.className, school: p.school, who: whoLine(p, true),
      badge: badgeName,
      date: `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`,
      // Chứng nhận (trên trang, bản in, ảnh chia sẻ) chỉ ghi ngày, không ghi điểm số, hạng.
      meta: `Ngày ${J.date(doneAt)}`,
    };
  }

  /** Câu sau họ tên khi chia sẻ, giống certSentence() ở server/cert-image.js: "đã đạt danh hiệu hoàn thành hành trình khám phá …". */
  function certSentence(kind, label, title, list) {
    const named = kind === "badge" ? `“${title}” trong Hành trình khám phá lịch sử` : title.replace(/^Hoàn thành /, "hoàn thành ");
    return `${label.charAt(0).toLowerCase()}${label.slice(1)} ${named}${list ? `: ${list}` : ""}.`;
  }

  /**
   * Danh hiệu trên trang: tên di tích, tên tuyến nằm trong khối riêng (giống splitTitle() khi vẽ ảnh), từ ghép và dấu gạch ngang đi liền nhau,
   * để trên điện thoại xuống dòng không cắt đôi chữ.
   */
  function titleHtml(title) {
    const keep = (s) => esc(s).replace(/hoàn thành|hành trình|khám phá|lịch sử|di tích| –/gi, (m) => m.replace(" ", "&nbsp;"));
    const [head, name] = window.DLQT_CERT_IMAGE?.splitTitle?.(title) || [title];
    return name ? `${keep(head)} <span>${keep(name)}</span>` : keep(head);
  }

  function certHtml(d) {
    return `<div class="jr-wrap">
      <div class="jr-cert" aria-label="Chứng nhận">
        <p class="jr-cert-top">Nhà sử học trẻ Quảng Trị</p>
        <p class="jr-cert-kicker">Chứng nhận</p>
        <p class="jr-cert-name">${d.name ? esc(d.name) : "&nbsp;"}</p>
        ${d.who ? `<p class="jr-cert-school">${esc(d.who)}</p>` : ""}
        <p class="jr-cert-to">${esc(d.label)}</p>
        <h2>${titleHtml(d.title)}</h2>
        <div class="jr-cert-seals">${d.sites.map((s) => `<span class="jr-seal is-sm"><span>${esc(s.short)}</span></span>`).join("")}</div>
        <p class="jr-cert-meta">${esc(d.meta)}</p>
      </div>
      <div class="jr-actions jr-no-print" style="justify-content:center">
        <button type="button" class="jr-btn jr-btn-fb" data-cert-fb${d.name && d.className && d.school ? "" : " disabled"}>Chia sẻ lên Facebook</button>
        <button type="button" class="jr-btn jr-btn-gold" data-cert-img="download"${d.name ? "" : " disabled"}>Tải ảnh chứng nhận</button>
        ${canShareFiles ? `<button type="button" class="jr-btn jr-btn-solid" data-cert-img="share"${d.name ? "" : " disabled"}>Chia sẻ ảnh</button>` : ""}
        <button type="button" class="jr-btn jr-btn-line" data-print>In chứng nhận</button>
        <button type="button" class="jr-btn jr-btn-line" data-edit-profile>${d.name ? "Sửa họ tên, lớp, trường" : "Ghi họ tên, lớp, trường"}</button>
        <button type="button" class="jr-btn jr-btn-line" data-cert-close>Đóng</button>
      </div>
      <p class="jr-cert-imgnote jr-no-print" data-cert-img-msg role="status">${d.name && d.className && d.school
        ? serverIsLocal()
          ? `Trang đang chạy ở địa chỉ “${esc(serverHost())}”, chỉ máy này hoặc mạng trường mở được, nên Facebook chưa đọc được liên kết chứng nhận. Bấm “Chia sẻ lên Facebook” lúc này sẽ tải ảnh chứng nhận về để em đăng ảnh lên Facebook.`
          : "“Chia sẻ lên Facebook” tạo một trang chứng nhận công khai mang họ tên, lớp, trường của em: bài đăng hiện ảnh chứng nhận và tiêu đề có tên em. “Tải ảnh” thì ảnh tạo ngay trên máy này, không gửi đi đâu."
        : d.name ? "Ghi thêm lớp, trường để chia sẻ chứng nhận lên Facebook. Ảnh chứng nhận vẫn tải về được."
          : "Ghi họ tên, lớp, trường để có ảnh chứng nhận chia sẻ lên Facebook."}</p>
      <p class="jr-cert-link jr-no-print" data-cert-link hidden></p>
      <figure class="jr-cert-img jr-no-print" data-cert-img-box hidden>
        <img alt="Ảnh chứng nhận: em ${esc(d.name)} ${esc(d.sentence)}" width="1600" height="1000">
        <figcaption>Ảnh chứng nhận để chia sẻ (1600 × 1000)</figcaption>
      </figure>
    </div>`;
  }

  // ---------- Ảnh chứng nhận để chia sẻ lên Facebook ----------
  // Điện thoại có nút "Chia sẻ ảnh" (mở bảng chia sẻ: Facebook, Zalo, Messenger…); máy tính thì tải ảnh về rồi đăng.
  const canShareFiles = (() => {
    try { return Boolean(navigator.canShare?.({ files: [new File([new Uint8Array(1)], "thu.png", { type: "image/png" })] })); } catch { return false; }
  })();
  const img = { key: "", blob: null, url: "", job: null };

  // Địa chỉ chỉ máy này hoặc mạng trường mở được (localhost, 127.0.0.1, 192.168…, 10…, tên máy không có dấu chấm):
  // Facebook không vào được nên không lấy được ảnh, tiêu đề của trang chứng nhận.
  const isLocalHost = (h) => /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.endsWith(".local") || !h.includes(".");
  const isPublicLink = (url) => {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) && !isLocalHost(u.hostname);
    } catch {
      return false;
    }
  };
  // Địa chỉ máy chủ ghi trong liên kết chứng nhận (PUBLIC_URL nếu thầy cô đặt). Hỏi trước để biết Facebook có đọc được
  // liên kết không, kể cả khi trang đang mở bằng localhost hay địa chỉ mạng trường mà máy chủ đã có địa chỉ trên mạng.
  let shareOrigin = null; // { origin, local }
  async function loadShareOrigin() {
    if (!window.DLQT?.api) return;
    try {
      const before = serverIsLocal();
      shareOrigin = await window.DLQT.api("/api/chung-nhan/dia-chi");
      if (cert && serverIsLocal() !== before) render(); // cập nhật dòng hướng dẫn dưới chứng nhận đang mở
    } catch {
      // máy chủ chưa có đường này: đoán theo địa chỉ trang
    }
  }
  /** Máy chủ tạo trang chứng nhận (cùng địa chỉ trang, hoặc DLQT_API_BASE khi trang tĩnh để nơi khác). */
  const serverUrl = () => {
    try {
      return new URL(shareOrigin?.origin || window.DLQT?.base?.() || location.href, location.href);
    } catch {
      return null;
    }
  };
  const serverHost = () => serverUrl()?.host || location.host;
  const serverIsLocal = () => {
    if (typeof shareOrigin?.local === "boolean") return shareOrigin.local;
    const u = serverUrl();
    return !u || isLocalHost(u.hostname);
  };

  /** Dòng nhỏ cuối ảnh: địa chỉ trang khi chạy trên mạng thật; ở máy này, mạng trường thì để trống (giống footerFor() ở máy chủ). */
  function footerText() {
    if (location.protocol === "file:" || isLocalHost(location.hostname)) return "";
    return `${location.host}${location.pathname.replace(/[^/]*$/, "")}`.replace(/\/$/, "");
  }

  /** Vẽ sẵn ảnh ngay khi mở chứng nhận, để bấm "Chia sẻ ảnh" là mở được ngay (điện thoại chỉ cho chia sẻ liền sau cú bấm). */
  function prepareImage(d) {
    if (!d.name || !window.DLQT_CERT_IMAGE) return;
    const data = { kicker: "Nhà sử học trẻ Quảng Trị", name: d.name, who: d.who, label: d.label, title: d.title,
      seals: d.sites.map((s) => s.short), meta: d.meta, footer: footerText() };
    const key = JSON.stringify(data);
    if (img.key !== key) {
      img.key = key;
      img.blob = null;
      img.job = window.DLQT_CERT_IMAGE.make(data).then((blob) => {
        if (img.key !== key) return null;
        if (img.url) URL.revokeObjectURL(img.url);
        img.blob = blob;
        img.url = URL.createObjectURL(blob);
        return blob;
      });
    }
    img.job.then(() => {
      const box = $("[data-cert-img-box]");
      if (!box || !img.url) return;
      box.querySelector("img").src = img.url;
      box.hidden = false;
    }).catch((err) => { const msg = $("[data-cert-img-msg]"); if (msg) msg.textContent = err.message; });
  }

  const slug = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  async function useImage(how) {
    const d = cert && certData(cert, J.badge(totals().stars));
    if (!d?.name) return;
    const msg = () => $("[data-cert-img-msg]");
    prepareImage(d);
    let blob;
    try {
      blob = img.blob || (await img.job);
    } catch (err) {
      msg().textContent = err.message;
      return;
    }
    const what = { badge: `huy-hieu-${slug(d.badge)}`, board: "bang-vang", stamps: "dau-an" }[d.kind] || d.id;
    const name = `chung-nhan-${what}-${slug(d.name) || "nha-su-hoc-tre"}.png`;
    if (how === "share") {
      try {
        await navigator.share({
          files: [new File([blob], name, { type: "image/png" })],
          title: "Chứng nhận Nhà sử học trẻ Quảng Trị",
          text: `Em ${d.name}${d.who ? ` (${d.who})` : ""} ${d.sentence}`,
        });
        msg().textContent = "Đã mở bảng chia sẻ. Chọn Facebook (hoặc Zalo, Messenger) để đăng ảnh.";
        return;
      } catch (err) {
        if (err.name === "AbortError") return; // người học tự đóng bảng chia sẻ
        // trình duyệt không cho chia sẻ: tải ảnh về thay thế
      }
    }
    const a = document.createElement("a");
    a.href = img.url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    msg().textContent = `Đã tải ảnh “${name}”. Mở Facebook, tạo bài viết, bấm “Ảnh/video” rồi chọn ảnh này.`;
    return name;
  }
  // ---------- Chia sẻ lên Facebook bằng liên kết ----------
  // Máy chủ tạo trang /chung-nhan/<mã> có thẻ Open Graph (ảnh, tiêu đề mang họ tên), rồi mở hộp chia sẻ của Facebook.
  const shared = new Map(); // khóa chứng nhận → địa chỉ trang đã tạo
  async function shareFacebook(before = null) {
    const d = cert && certData(cert, J.badge(totals().stars));
    const msg = $("[data-cert-img-msg]");
    if (!d?.name || !d.className || !d.school) return;
    // Đã ghi dấu ấn thì ít nhất có 1 sao, tức có huy hiệu.
    const body = { kind: d.kind, id: d.id, name: d.name, className: d.className, school: d.school, badge: d.badge || "Người khám phá", date: d.date };
    if (["stamps", "badge", "board"].includes(d.kind)) body.sites = d.sites.map((s) => s.id);
    if (d.kind === "board") body.token = J.board.token;
    const key = JSON.stringify(body);
    // Trang ở địa chỉ trên mạng: mở sẵn cửa sổ ngay trong cú bấm, kẻo trình duyệt chặn cửa sổ bật lên khi chờ máy chủ.
    // Trang ở máy này hoặc mạng trường: không mở Facebook (bài viết sẽ trống vì Facebook không đọc được liên kết).
    const win = serverIsLocal() ? null : window.open("", "_blank");
    if (win) {
      win.opener = null;
      win.document.write('<p style="font:16px system-ui;padding:24px">Đang tạo chứng nhận để chia sẻ…</p>');
    }
    msg.textContent = "Đang tạo trang chứng nhận để chia sẻ…";
    try {
      if (before) await before(); // cập nhật họ tên trên Bảng vàng trước khi tạo chứng nhận
      let url = shared.get(key);
      if (!url) {
        if (!window.DLQT?.api) throw new Error("Trang này chưa kết nối máy chủ.");
        url = (await window.DLQT.api("/api/chung-nhan", { method: "POST", body })).url;
        shared.set(key, url);
      }
      const fb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
      const pub = isPublicLink(url);
      const box = $("[data-cert-link]");
      box.innerHTML = `Liên kết chứng nhận: <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>
        <button type="button" class="jr-btn jr-btn-line jr-btn-sm" data-cert-copy="${esc(url)}">Sao chép liên kết</button>
        ${pub && !win ? `<a class="jr-btn jr-btn-fb jr-btn-sm" href="${esc(fb)}" target="_blank" rel="noopener">Mở Facebook để đăng</a>` : ""}`;
      box.hidden = false;
      if (!pub) {
        if (win) win.close();
        const file = await useImage("download");
        const why = `Trang đang chạy ở địa chỉ “${new URL(url).host}”, chỉ máy này hoặc mạng trường mở được, nên Facebook không đọc được liên kết (bài viết sẽ trống, không có ảnh và tiêu đề). `;
        msg.textContent = file
          ? `${why}Ảnh chứng nhận “${file}” đã tải về máy: mở Facebook, tạo bài viết, bấm “Ảnh/video” rồi chọn ảnh này. `
            + "Khi trang có địa chỉ trên mạng (https), nút này sẽ đăng kèm ảnh và tiêu đề mang họ tên em."
          : why + msg.textContent; // chưa tạo được ảnh: giữ lời báo lỗi của phần tạo ảnh
        return;
      }
      if (win) {
        win.location.href = fb;
        msg.textContent = "Đã mở Facebook trong thẻ mới: bài viết kèm ảnh chứng nhận và tiêu đề có tên em. Viết vài dòng rồi bấm Đăng.";
      } else {
        msg.textContent = "Liên kết chứng nhận đã sẵn sàng. Bấm “Mở Facebook để đăng”.";
      }
    } catch (err) {
      if (win) win.close();
      msg.textContent = err.status
        ? err.message
        : "Chưa kết nối được máy chủ nên chưa tạo được trang chia sẻ. Em bấm “Tải ảnh chứng nhận” rồi đăng ảnh lên Facebook nhé.";
    }
  }

  app.addEventListener("click", (e) => {
    if (e.target.closest("[data-cert-fb]")) { shareFacebook(); return; }
    const sg = e.target.closest("[data-share-go]");
    if (sg) { shareFromBox(sg.closest("[data-share-kind]"), sg.dataset.shareGo); return; }
    const cp = e.target.closest("[data-cert-copy]");
    if (cp) {
      navigator.clipboard?.writeText(cp.dataset.certCopy).then(() => { cp.textContent = "Đã sao chép"; }, () => {});
      return;
    }
    const c = e.target.closest("[data-cert], [data-cert-site]");
    if (c) {
      cert = c.dataset.cert ? { kind: "route", id: c.dataset.cert } : { kind: "site", id: c.dataset.certSite };
      render();
      document.getElementById("chung-nhan")?.scrollIntoView();
      return;
    }
    const im = e.target.closest("[data-cert-img]");
    if (im) { useImage(im.dataset.certImg); return; }
    if (e.target.closest("[data-cert-close]")) { cert = null; render(); return; }
    if (e.target.closest("[data-print]")) {
      document.body.classList.add("jr-print-cert");
      window.print();
      return;
    }
    if (e.target.closest("[data-board-edit], [data-edit-profile]")) {
      editing = Boolean(J.board);
      fillForm();
      renderMe();
      say("");
      document.getElementById("thong-tin").scrollIntoView();
      $("#bv-ten").focus({ preventScroll: true });
      return;
    }
    if (e.target.closest("[data-edit-cancel]")) {
      editing = false;
      fillForm();
      renderMe();
      say("");
      return;
    }
    if (e.target.closest("[data-profile-save]")) {
      J.cancelJoin(); // đang chờ ghi tên lên Bảng vàng thì thôi
      J.setProfile(readForm());
      fillForm();
      say("Đã lưu họ tên, lớp, trường trên máy này để in lên chứng nhận. Chưa gửi lên Bảng vàng.", "ok");
      return;
    }
    if (e.target.closest("[data-board-leave]")) {
      if (!window.confirm("Gỡ tên của bạn khỏi Bảng vàng? Điểm, sao, dấu ấn trên máy này vẫn giữ.")) return;
      J.leaveBoard()
        .then(() => say("Đã gỡ tên khỏi Bảng vàng. Điểm trên máy này vẫn giữ; muốn lên bảng lại thì bấm ghi tên.", "ok"))
        .catch((err) => say(err.status ? err.message : "Chưa kết nối được máy chủ nên chưa gỡ được tên. Thử lại khi có mạng.", "err"))
        .finally(renderMe);
      return;
    }
    if (e.target.closest("[data-reset]")) {
      const keep = J.board ? "\nTên đã ghi trên Bảng vàng vẫn giữ; muốn gỡ thì bấm “Gỡ tên khỏi Bảng vàng” trước." : "";
      if (!window.confirm(`Xóa toàn bộ điểm, sao, dấu ấn và họ tên, lớp, trường trên máy này? Không khôi phục được.${keep}`)) return;
      cert = null;
      editing = false;
      J.reset();
      fillForm();
      say("");
      if (board.data) renderBoard(); // bỏ tô hàng "Bạn"
    }
  });
  window.addEventListener("afterprint", () => document.body.classList.remove("jr-print-cert"));
})();
