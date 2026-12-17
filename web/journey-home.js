// Phần "Hành trình khám phá lịch sử" trên trang triển lãm: chọn di tích, tóm tắt dấu ấn và huy hiệu, tuyến khám phá trên
// bản đồ, và trạng thái dấu ấn cạnh nút "Bắt đầu hành trình khám phá" ở mỗi di tích. Cần web/journey-store.js và map.js.
(function () {
  const J = window.DLQT_JOURNEY;
  if (!J) return;
  const { esc } = J;
  const sitesBox = document.querySelector("[data-journey-sites]");
  const mineBox = document.querySelector("[data-journey-mine]");
  const routesBox = document.querySelector("[data-routes]");
  const ctas = [...document.querySelectorAll(".journey-cta[data-journey]")];
  let index = null;
  let activeRoute = null;
  let coverMap = new Map(); // ảnh nền từng ô di tích, có sau khi tải xong dữ liệu các di tích

  const shortName = (sid) => index.sites.find((s) => s.id === sid)?.short || sid;

  function renderSites() {
    if (!sitesBox) return;
    sitesBox.innerHTML = index.sites.map((s, i) => `
      <li><a class="journey-site${J.hasStamp(s.id) ? " is-stamped" : ""}" href="di-tich.html?id=${esc(s.id)}">
        ${J.coverHTML(coverMap.get(s.id))}
        <span class="journey-site-no">${String(i + 1).padStart(2, "0")}</span>
        <strong>${esc(s.name)}</strong>
        <small>${esc(s.tagline)}</small>
        <span class="journey-site-stars" aria-label="${J.stars(s.id)} trên 3 sao">${J.starText(J.stars(s.id))}</span>
      </a></li>`).join("");
  }

  function renderMine() {
    if (!mineBox) return;
    const t = J.totals(index.sites.map((s) => s.id));
    const badge = J.badge(t.stars);
    const rank = J.board && !J.board.hidden ? J.board.rank : null; // đã ghi tên lên Bảng vàng
    mineBox.innerHTML = `
      <span class="journey-mine-kicker">Dấu ấn lịch sử của bạn</span>
      <strong>${t.stamps}/${index.sites.length} dấu ấn · ${t.stars} sao</strong>
      <span>${badge.index ? `Huy hiệu: ${esc(badge.name)}` : esc(badge.name)}${rank ? ` · Bảng vàng: hạng ${rank}` : ""} · xem chi tiết →</span>`;
  }

  function renderCtas() {
    for (const a of ctas) {
      const sid = a.dataset.journey;
      const st = J.stars(sid);
      let badge = a.querySelector(".journey-cta-state");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "journey-cta-state";
        a.append(badge);
      }
      badge.textContent = J.hasStamp(sid) ? `Đã ghi dấu ấn ${J.starText(st)}` : st ? J.starText(st) : "";
      badge.hidden = !badge.textContent;
    }
  }

  function renderRoutes() {
    if (!routesBox) return;
    routesBox.innerHTML = `
      <h3 class="routes-title">Tuyến khám phá</h3>
      <p class="routes-lead">Các di tích được nối thành tuyến. Chọn một tuyến để xem trên bản đồ, đi qua từng điểm và ghi dấu ấn.</p>
      <div class="routes-list">${index.routes.map((r) => {
        const p = J.routeProgress(r);
        const on = r.id === activeRoute;
        return `<article class="route-card${p.complete ? " is-complete" : ""}${on ? " is-active" : ""}">
          <h4>${esc(r.name)}</h4>
          <p>${esc(r.lead)}</p>
          <p class="route-stops">${r.stops.map((sid) => `<a href="di-tich.html?id=${esc(sid)}"${J.hasStamp(sid) ? ' class="is-done"' : ""}>${esc(shortName(sid))}</a>`).join('<span aria-hidden="true">→</span>')}</p>
          <div class="route-actions">
            <button type="button" data-route="${esc(r.id)}" aria-pressed="${on}">${on ? "Đang hiện trên bản đồ" : "Xem tuyến trên bản đồ"}</button>
            <span>${p.done}/${p.total} dấu ấn</span>
          </div>
        </article>`;
      }).join("")}</div>`;
  }

  function showRoute(rid, scroll = true) {
    const r = index.routes.find((x) => x.id === rid);
    if (!r || !window.DLQT_MAP) return;
    activeRoute = rid;
    renderRoutes();
    window.DLQT_MAP.showRoute(r.stops, r.name, { scroll });
  }

  routesBox?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-route]");
    if (!b) return;
    if (b.dataset.route === activeRoute) { window.DLQT_MAP?.clearRoute(); return; }
    showRoute(b.dataset.route);
  });
  window.addEventListener("dlqt:route-cleared", () => { activeRoute = null; if (index) renderRoutes(); });

  function renderAll() {
    renderSites();
    renderMine();
    renderCtas();
    renderRoutes();
  }

  J.index().then((idx) => {
    index = idx;
    renderAll();
    window.addEventListener("dlqt:progress", renderAll);
    J.covers().then((m) => { coverMap = m; renderSites(); });
  }).catch((err) => console.warn("Không tải được dữ liệu hành trình:", err)).then(() => {
    // Từ trang hành trình: ?tuyen=<mã tuyến> vẽ tuyến, ?bay=<mã di tích> bay tới ghim.
    // Làm sau khi các thẻ tuyến đã hiện, nếu không chúng đẩy bản đồ ra khỏi màn hình.
    const params = new URLSearchParams(location.search);
    if (params.has("tuyen") && index) showRoute(params.get("tuyen"));
    else if (params.has("bay")) window.DLQT_MAP?.flyTo(params.get("bay"));
    else return;
    keepMapInView();
  });

  // Lần mở đầu tiên, phông chữ về sau làm trang dài ra và bản đồ trôi đi: căn lại khi tải xong, trừ khi người xem đã tự cuộn.
  function keepMapInView() {
    let touched = false;
    for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
      window.addEventListener(type, () => { touched = true; }, { once: true, passive: true });
    }
    const loaded = new Promise((done) => {
      if (document.readyState === "complete") done();
      else window.addEventListener("load", done, { once: true });
    });
    loaded.then(() => document.fonts?.ready).then(() => {
      if (!touched) document.querySelector("[data-map]")?.scrollIntoView({ block: "center" });
    });
  }
})();
