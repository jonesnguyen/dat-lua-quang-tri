// Trang "Nhà sử học trẻ Quảng Trị" (nha-su-hoc-tre.html): Dấu ấn lịch sử, Huy hiệu nhà sử học trẻ,
// Bảng vàng tuổi trẻ Quảng Trị, tuyến khám phá và chứng nhận in được.
// Tiến trình đọc từ web/journey-store.js (chỉ lưu trên máy này). Điểm chỉ gửi lên máy chủ khi người học
// tự bấm "Ghi điểm lên Bảng vàng": gồm mã lớp, số thứ tự, điểm, sao, số dấu ấn; không có tên.
(function () {
  const J = window.DLQT_JOURNEY;
  const { esc } = J;
  const app = document.getElementById("jr-app");
  const $ = (sel) => app.querySelector(sel);
  const num = (n) => Number(n).toLocaleString("vi-VN");
  let index = null;
  let certRoute = null;

  J.index().then((idx) => {
    index = idx;
    app.innerHTML = layoutHtml();
    bindBoard();
    render();
    openFromHash();
    loadBoard();
    window.addEventListener("dlqt:progress", render);
    window.addEventListener("hashchange", openFromHash);
  }).catch((err) => {
    console.error(err);
    app.innerHTML = `<div class="jr-wrap jr-error"><h1>Chưa mở được Dấu ấn lịch sử</h1><p>${esc(err.message)}</p></div>`;
  });

  const site = (sid) => index.sites.find((s) => s.id === sid);
  const totals = () => J.totals(index.sites.map((s) => s.id));

  /** #tuyen-<mã>: tuyến đã xong thì mở chứng nhận, chưa xong thì cuộn tới thẻ tuyến. Mốc khác (#bang-vang…) thì cuộn tới mục đó. */
  function openFromHash() {
    const route = index.routes.find((r) => location.hash === `#tuyen-${r.id}`);
    const done = route && J.routeProgress(route).complete;
    if (done) { certRoute = route.id; render(); }
    const target = done ? "chung-nhan" : location.hash.slice(1);
    if (target) document.getElementById(target)?.scrollIntoView();
  }

  // Khung cố định: Bảng vàng nằm riêng để không mất chữ đang gõ khi tiến trình đổi.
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
          <p>Ghi điểm của bạn lên bảng bằng mã lớp và số thứ tự, cùng cả lớp tranh hạng.</p></div>
        <form class="jr-board-form" data-board-form hidden>
          <div><label for="bv-lop">Mã lớp</label><input id="bv-lop" maxlength="20" autocomplete="off" spellcheck="false" required></div>
          <div><label for="bv-stt">Số thứ tự</label><input id="bv-stt" type="number" inputmode="numeric" min="1" max="99" required></div>
          <button type="submit" class="jr-btn jr-btn-gold" data-board-send></button>
          <p class="jr-small">Chỉ gửi mã lớp, số thứ tự, điểm, số sao và số dấu ấn; không gửi tên. Bảng hiện tên lớp và số thứ tự. Mã lớp do thầy cô cấp.</p>
        </form>
        <p class="jr-board-msg" data-board-msg role="status"></p>
        <div class="jr-board-tabs" data-board-tabs hidden>
          <button type="button" data-tab="students" aria-pressed="true">Cá nhân</button>
          <button type="button" data-tab="classes" aria-pressed="false">Tập thể lớp</button>
        </div>
        <div class="jr-board-list" data-board-list><p class="jr-small">Đang tải Bảng vàng…</p></div>
      </div></section>
      <div data-more></div>`;
  }

  function render() {
    const t = totals();
    const n = index.sites.length;
    const maxStars = n * J.LEVELS.length;
    const badge = J.badge(t.stars);
    $("[data-hero]").innerHTML = `
      <section class="jr-mine-hero"><div class="jr-wrap">
        <p class="jr-eyebrow">Nhà sử học trẻ Quảng Trị</p>
        <h1>${J.name ? esc(J.name) : "Hành trình khám phá lịch sử"}</h1>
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
      </div></section>
      <section class="jr-sec jr-sec-alt" id="huy-hieu"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Phần thưởng</p><h2>Huy hiệu nhà sử học trẻ</h2>
          <p>Mỗi cấp thử thách vượt qua ở một di tích được một sao. Gom đủ sao để lên huy hiệu.</p></div>
        <ol class="jr-badges">${J.BADGES.slice(1).map((b, i) => badgeHtml(b, i + 1, t.stars)).join("")}</ol>
      </div></section>`;

    const cert = certRoute && index.routes.find((r) => r.id === certRoute);
    $("[data-more]").innerHTML = `
      <section class="jr-sec jr-sec-alt" id="tuyen"><div class="jr-wrap">
        <div class="jr-sec-head"><p class="jr-no">Tuyến khám phá</p><h2>Hoàn thành tuyến, nhận chứng nhận</h2>
          <p>Ghi dấu ấn ở mọi điểm của một tuyến là nhận được chứng nhận tuyến đó.</p></div>
        <div class="jr-routes">${index.routes.map(routeHtml).join("")}</div>
      </div></section>
      ${cert ? `<section class="jr-sec" id="chung-nhan">${certHtml(cert, badge)}</section>` : ""}
      <section class="jr-sec"><div class="jr-wrap jr-mine-settings">
        <h2>Tên trên chứng nhận</h2>
        <form data-name-form>
          <label for="pp-name">Tên hiển thị (không bắt buộc)</label>
          <input id="pp-name" maxlength="60" autocomplete="off" value="${esc(J.name)}" placeholder="Ví dụ: Lớp 10A1, nhóm 3">
          <button type="submit" class="jr-btn jr-btn-line">Lưu tên</button>
        </form>
        <p class="jr-small">Tên chỉ lưu trên máy này để in lên chứng nhận, không gửi đi đâu. Có thể ghi tên nhóm thay cho họ tên.</p>
        <h2>Tiến trình</h2>
        <p class="jr-small">Điểm, sao và dấu ấn lưu trong trình duyệt của máy này. Đổi máy, dùng chế độ ẩn danh hoặc xóa dữ liệu trình duyệt sẽ mất tiến trình. Điểm đã ghi lên Bảng vàng không bị xóa theo; muốn gỡ thì nhờ thầy cô.</p>
        <button type="button" class="jr-btn jr-btn-line" data-reset>Xóa toàn bộ tiến trình trên máy này</button>
      </div></section>`;
    renderSend();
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
    </a></li>`;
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
  const board = { data: null, tab: "students" };

  function bindBoard() {
    const form = $("[data-board-form]");
    const known = J.board || {}; // đã ghi Bảng vàng trên máy này
    form.querySelector("#bv-lop").value = known.classCode || "";
    form.querySelector("#bv-stt").value = known.studentNo || "";
    form.addEventListener("submit", sendScore);
    $("[data-board-tabs]").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tab]");
      if (!b) return;
      board.tab = b.dataset.tab;
      renderBoard();
    });
  }

  function renderSend() {
    const { points } = totals();
    const btn = $("[data-board-send]");
    btn.disabled = !points;
    btn.textContent = points ? `Ghi ${num(points)} điểm lên Bảng vàng` : "Chưa có điểm để ghi";
  }

  async function loadBoard() {
    try {
      board.data = await window.DLQT.api("/api/bang-vang");
      $("[data-board-form]").hidden = false;
      $("[data-board-tabs]").hidden = false;
      renderBoard();
    } catch (err) {
      // 503: máy chủ báo rõ việc thầy cô cần làm. Lỗi khác: trang tĩnh không có máy chủ, hoặc mất mạng.
      const text = err.status === 503 ? err.message : "Chưa kết nối được máy chủ nên chưa hiện được Bảng vàng. Điểm của bạn vẫn lưu trên máy này.";
      $("[data-board-list]").innerHTML = `<p class="jr-board-empty">${esc(text)}</p>`;
    }
  }

  async function sendScore(e) {
    e.preventDefault();
    const btn = $("[data-board-send]");
    const msg = $("[data-board-msg]");
    const { points, stars, stamps } = totals();
    btn.disabled = true;
    msg.className = "jr-board-msg";
    msg.textContent = "Đang ghi điểm…";
    try {
      const { me, ...data } = await window.DLQT.api("/api/bang-vang", {
        method: "POST",
        body: { classCode: $("#bv-lop").value.trim(), studentNo: Number($("#bv-stt").value), points, stars, stamps },
      });
      board.data = data;
      board.tab = "students";
      J.setBoard(me);
      msg.classList.add("is-ok");
      msg.textContent = me.hidden
        ? "Máy chủ đã nhận điểm, nhưng thầy cô đang tạm ẩn mục này khỏi bảng."
        : `Đã ghi ${num(me.points)} điểm cho ${me.className} · STT ${me.studentNo}. Bạn đang ở hạng ${num(me.rank)}/${num(me.total)}.`
          + (me.points > points ? " Bảng giữ mức cao nhất bạn từng đạt." : "");
      renderBoard();
    } catch (err) {
      msg.classList.add("is-err");
      msg.textContent = err.message;
    } finally {
      renderSend();
    }
  }

  function renderBoard() {
    const solo = board.tab === "students";
    const rows = board.data[board.tab];
    const mine = J.board;
    app.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === board.tab)));
    if (!rows.length) {
      $("[data-board-list]").innerHTML = '<p class="jr-board-empty">Chưa có ai trên Bảng vàng. Hãy là người đầu tiên!</p>';
      return;
    }
    const isMine = (r) => mine && r.className === mine.className && (!solo || r.studentNo === mine.studentNo);
    $("[data-board-list]").innerHTML = `<table class="jr-board">
      <caption class="sr-only">Bảng vàng tuổi trẻ Quảng Trị, xếp theo ${solo ? "cá nhân" : "tập thể lớp"}</caption>
      <thead><tr><th scope="col">Hạng</th><th scope="col">${solo ? "Học sinh" : "Lớp"}</th><th scope="col">${solo ? "Sao" : "Số bạn"}</th><th scope="col">Dấu ấn</th><th scope="col">Điểm</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr${isMine(r) ? ' class="is-mine"' : ""}>
        <td><span class="jr-place${i < 3 ? ` is-top${i + 1}` : ""}">${i + 1}</span></td>
        <th scope="row">${esc(r.className)}${solo ? ` · STT ${r.studentNo}` : ""}${isMine(r) ? ` <em>${solo ? "Bạn" : "Lớp bạn"}</em>` : ""}</th>
        <td>${num(solo ? r.stars : r.students)}</td>
        <td>${num(r.stamps)}</td>
        <td><strong>${num(r.points)}</strong></td>
      </tr>`).join("")}</tbody></table>`;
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
          ? `<button type="button" class="jr-btn jr-btn-gold jr-btn-sm" data-cert="${esc(route.id)}">Xem và in chứng nhận</button>`
          : `<span class="jr-small">Còn ${p.total - p.done} di tích nữa</span>`}
        <a class="jr-link" href="./?tuyen=${esc(route.id)}#ban-do">Xem trên bản đồ</a>
      </div>
    </article>`;
  }

  function certHtml(route, badge) {
    const sites = route.stops.map(site).filter(Boolean);
    const doneAt = Math.max(...route.stops.map((sid) => J.peek(sid)?.stampAt || 0));
    const pts = route.stops.reduce((sum, sid) => sum + J.points(sid), 0);
    const title = route.stops.length === index.sites.length ? "Hoàn thành Hành trình khám phá lịch sử" : `Hoàn thành tuyến “${route.name}”`;
    return `<div class="jr-wrap">
      <div class="jr-cert" aria-label="Chứng nhận">
        <p class="jr-cert-top">Nhà sử học trẻ Quảng Trị</p>
        <p class="jr-cert-kicker">Chứng nhận</p>
        <h2>${esc(title)}</h2>
        <p class="jr-cert-to">Trao cho</p>
        <p class="jr-cert-name">${J.name ? esc(J.name) : "&nbsp;"}</p>
        <p>đã ghi Dấu ấn lịch sử tại ${sites.length} di tích: ${sites.map((s) => esc(s.name)).join(" · ")}.</p>
        <div class="jr-cert-seals">${sites.map((s) => `<span class="jr-seal is-sm"><span>${esc(s.short)}</span></span>`).join("")}</div>
        <p class="jr-cert-meta">Huy hiệu: ${esc(badge.name)} · ${num(pts)} điểm trên tuyến · Ngày ${J.date(doneAt)}</p>
        <p class="jr-cert-note">Chứng nhận học tập của triển lãm số Đất lửa Quảng Trị, tạo từ tiến trình trên máy của người học.</p>
      </div>
      <div class="jr-actions jr-no-print" style="justify-content:center">
        <button type="button" class="jr-btn jr-btn-solid" data-print>In chứng nhận</button>
        <button type="button" class="jr-btn jr-btn-line" data-cert-close>Đóng</button>
      </div>
    </div>`;
  }

  app.addEventListener("click", (e) => {
    const c = e.target.closest("[data-cert]");
    if (c) {
      certRoute = c.dataset.cert;
      render();
      document.getElementById("chung-nhan")?.scrollIntoView();
      return;
    }
    if (e.target.closest("[data-cert-close]")) { certRoute = null; render(); return; }
    if (e.target.closest("[data-print]")) {
      document.body.classList.add("jr-print-cert");
      window.print();
      return;
    }
    if (e.target.closest("[data-reset]") && window.confirm("Xóa toàn bộ điểm, sao và dấu ấn trên máy này? Không khôi phục được.")) {
      certRoute = null;
      J.reset();
    }
  });
  window.addEventListener("afterprint", () => document.body.classList.remove("jr-print-cert"));
  app.addEventListener("submit", (e) => {
    if (!e.target.matches("[data-name-form]")) return;
    e.preventDefault();
    J.setName(e.target.querySelector("input").value.trim());
  });
})();
