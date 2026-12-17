// Phần "Hành trình khám phá lịch sử" trên trang triển lãm: chọn di tích, tóm tắt dấu ấn và huy hiệu, trạng thái dấu ấn
// cạnh nút "Bắt đầu hành trình khám phá" ở mỗi di tích, và mở bản đồ theo địa chỉ. Cần web/journey-store.js và map.js
// (danh sách tuyến khám phá nằm trong bản đồ).
(function () {
  const J = window.DLQT_JOURNEY;
  if (!J) return;
  const { esc } = J;
  const sitesBox = document.querySelector("[data-journey-sites]");
  const mineBox = document.querySelector("[data-journey-mine]");
  const ctas = [...document.querySelectorAll(".journey-cta[data-journey]")];
  let index = null;
  let coverMap = new Map(); // ảnh nền từng ô di tích, có sau khi tải xong dữ liệu các di tích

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

  function showRoute(rid) {
    const r = index.routes.find((x) => x.id === rid);
    if (r) window.DLQT_MAP?.showRoute(r.stops, r.name);
  }

  function renderAll() {
    renderSites();
    renderMine();
    renderCtas();
  }

  J.index().then((idx) => {
    index = idx;
    renderAll();
    window.addEventListener("dlqt:progress", renderAll);
    J.covers().then((m) => { coverMap = m; renderSites(); });
  }).catch((err) => console.warn("Không tải được dữ liệu hành trình:", err)).then(() => {
    // Từ trang hành trình: ?tuyen=<mã tuyến> vẽ tuyến, ?bay=<mã di tích> bay tới ghim.
    // Làm sau khi các ô di tích đã hiện, nếu không chúng đẩy bản đồ ra khỏi màn hình.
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
      if (!touched) document.querySelector("[data-map]")?.scrollIntoView({ block: "start" });
    });
  }
})();
