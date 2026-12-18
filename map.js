// Bản đồ lịch sử ở mục #ban-do: di tích và tuyến khám phá bên trái, bản đồ ở giữa, thẻ di tích bên phải,
// dòng thời gian phía dưới.
// - Leaflet và Leaflet.markercluster lưu sẵn trong assets/vendor/, chỉ tải khi cuộn gần tới bản đồ hoặc khi bấm
//   "Xem trên bản đồ" ở một di tích. Mã trang (main.js) không phải chờ Leaflet. Đường dẫn các file ấy ghi trong
//   <template id="thu-vien-ban-do"> ở index.html để máy chủ gắn ?v=<mã nội dung> như mọi CSS/JS khác (server/pages.js).
// - Ảnh, số liệu, mốc lịch sử và tuyến lấy từ assets/data/hanh-trinh/ (qua web/journey-store.js, phải nạp trước file này);
//   tải lỗi thì bản đồ vẫn hiện ghim và chỉ đường.
// - Ranh giới tỉnh đã rút gọn (assets/data/quang-tri.geojson, khoảng 12 KB) tải cùng lúc với bản đồ.
// - Chỉ đường mặc định mở Google Maps; vẽ lộ trình trên trang (máy chủ OSRM dùng thử) là tùy chọn.
// - window.DLQT_MAP cho web/journey-home.js bay tới ghim (?bay=<id>) và vẽ tuyến khám phá (?tuyen=<mã tuyến>).
(function () {
  const BOUNDARY_URL = "assets/data/quang-tri.geojson";

  // Một ghim cho mỗi di tích; khóa trùng id mục trên trang. side: phía đặt nhãn để các ghim gần nhau không đè chữ.
  const places = {
    "trung-thuan": {
      name: "Bia di tích Chiến khu Trung Thuần", label: "Trung Thuần", side: "l",
      lat: 17.82146, lon: 106.33822, note: "Xã Trung Thuần, tỉnh Quảng Trị",
    },
    "ben-pha-gianh": {
      name: "Di tích Bến phà Gianh", label: "Bến phà Gianh", side: "r",
      lat: 17.7166718, lon: 106.4446872, note: "Phường Bắc Gianh, tỉnh Quảng Trị",
    },
    "hang-tam": {
      name: "Hang Tám Cô", label: "Hang Tám Cô", side: "l",
      lat: 17.5026045, lon: 106.2603225, note: "Km 16+500 trên Đường 20 Quyết Thắng, xã Thượng Trạch, tỉnh Quảng Trị",
    },
    "duong-truong-son": {
      name: "Hệ thống Đường Trường Sơn – Đường Hồ Chí Minh", label: "Đường Trường Sơn", side: "l down",
      lat: 16.9574954, lon: 106.9547331,
      note: "Ghim đặt tại Bến Tắt, một điểm của hệ thống trải trên nhiều địa bàn tỉnh Quảng Trị (gồm vùng Quảng Bình cũ: Khe Gát, Xuân Sơn, đường 20, Cà Roòng…)",
    },
    "thanh-co": {
      name: "Thành cổ Quảng Trị", label: "Thành cổ", side: "r edge",
      lat: 16.7539122, lon: 107.1895187, note: "Phường Quảng Trị, tỉnh Quảng Trị",
    },
    "hien-luong": {
      name: "Cầu Hiền Lương – sông Bến Hải", label: "Hiền Lương", side: "r down",
      lat: 17.003899, lon: 107.0514844, note: "Khu vực trung tâm cầu Hiền Lương, xã Bến Hải, tỉnh Quảng Trị",
    },
    "vinh-moc": {
      name: "Địa đạo Vịnh Mốc", label: "Vịnh Mốc", side: "r up",
      lat: 17.07467, lon: 107.1127984, note: "Xã Cửa Tùng, tỉnh Quảng Trị",
    },
  };

  // Giai đoạn chia theo mật độ sự kiện đang có: 1954–1975 tách ba để bản đồ có khác biệt.
  const PERIODS = [
    { id: "all", name: "Tất cả", sub: "Mọi thời kỳ", from: 0, to: 9999 },
    { id: "truoc-1945", name: "Trước 1945", sub: "Giới tuyến sông Gianh, Cần Vương", from: 0, to: 1945 },
    { id: "1945", name: "1945–1954", sub: "Cách mạng tháng Tám, chống Pháp", from: 1945, to: 1954.5 },
    { id: "1954", name: "1954–1964", sub: "Chia cắt, mở đường Trường Sơn", from: 1954.5, to: 1964.99 },
    { id: "1965", name: "1965–1972", sub: "Những năm ác liệt nhất", from: 1964.99, to: 1973 },
    { id: "1973", name: "1973–1975", sub: "Đi tới thống nhất", from: 1973, to: 1976 },
    { id: "sau-1975", name: "Sau 1975", sub: "Ghi nhớ và xếp hạng", from: 1976, to: 9999 },
  ];
  const inPeriod = (e, p) => e.year < p.to && (e.end ?? e.year) >= p.from;

  const host = document.querySelector('[data-map="overview"]');
  if (!host) return;

  const calm = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const motion = calm ? "auto" : "smooth";
  const narrow = () => Boolean(window.matchMedia?.("(max-width: 860px)").matches);
  const googleDir = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=driving`;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const hasStamp = (id) => Boolean(window.DLQT_JOURNEY?.hasStamp(id));
  const $ = (selector) => host.querySelector(selector);
  const svg = (cls, d) => `<svg class="${cls}" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

  // ---------- Thanh "Xem trên bản đồ" ở từng di tích ----------
  document.querySelectorAll(".map-jump[data-place]").forEach((bar) => {
    const id = bar.dataset.place;
    const p = places[id];
    if (!p) return;
    bar.innerHTML =
      `<button type="button" data-fly="${id}">Xem trên bản đồ</button>` +
      `<a href="${googleDir(p)}" target="_blank" rel="noopener">Chỉ đường bằng Google Maps</a>` +
      `<p>${p.note}</p>`;
  });
  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-fly]");
    if (btn) flyTo(btn.dataset.fly);
  });

  // ---------- Tải thư viện và dữ liệu khi cần ----------
  function loadCss(href) {
    return new Promise((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.onload = link.onerror = resolve; // thiếu CSS vẫn vẽ được bản đồ, không chặn
      document.head.appendChild(link);
    });
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Không tải được ${src}`));
      document.head.appendChild(s);
    });
  }
  // Thẻ trong <template> không tự tải; đọc đường dẫn (đã có ?v=) rồi tải CSS song song, JS lần lượt theo thứ tự ghi
  // (leaflet.js trước, leaflet.markercluster.js cần nó).
  function loadLeaflet() {
    const box = document.getElementById("thu-vien-ban-do");
    if (!box) return Promise.reject(new Error('Trang thiếu <template id="thu-vien-ban-do"> ghi file thư viện bản đồ.'));
    const tags = [...box.content.querySelectorAll("link[href], script[src]")];
    return Promise.all([
      ...tags.filter((t) => t.tagName === "LINK").map((t) => loadCss(t.getAttribute("href"))),
      tags.filter((t) => t.tagName === "SCRIPT").reduce((done, t) => done.then(() => loadScript(t.getAttribute("src"))), Promise.resolve()),
    ]);
  }
  const loadBoundary = () => fetch(BOUNDARY_URL)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .catch((err) => { console.warn("Không tải được ranh giới tỉnh:", err); return null; });

  let sites = [];
  let byId = {};
  let routes = [];
  let events = [];
  async function loadSites() {
    const J = window.DLQT_JOURNEY;
    const details = {};
    try {
      const index = await J.index();
      routes = index.routes;
      await Promise.all(index.sites.map((s) => J.site(s.id).then(
        (d) => { details[s.id] = { ...d, ...s }; },
        () => { details[s.id] = s; },
      )));
    } catch (err) {
      console.warn("Không tải được dữ liệu di tích cho bản đồ:", err);
    }
    sites = Object.entries(places).map(([id, p], i) => {
      const d = details[id] || {};
      return {
        id, n: i + 1, lat: p.lat, lon: p.lon, side: p.side,
        short: d.short || p.label, name: d.name || p.name, rank: d.rank || "", region: d.region, place: d.place || p.note,
        hero: d.hero || {}, stats: d.stats || [], timeline: d.timeline || [],
      };
    });
    byId = Object.fromEntries(sites.map((s) => [s.id, s]));
    events = sites.flatMap((s) => s.timeline.map((e) => ({ ...e, site: s }))).sort((a, b) => a.year - b.year);
  }

  // ---------- Trạng thái ----------
  const state = { tab: "sites", region: "all", top: false, period: PERIODS[0], selected: null, event: null, route: null, status: "" };
  let map = null;
  let cluster = null; // ghim chồng nhau được gom thành vòng số
  let loose = null; // đang xem tuyến: mọi ghim đứng riêng để thấy đủ số thứ tự
  let bases = null;
  let relief = null;
  let home = null;
  let tourLine = null;
  let driveLayer = null;
  let timer = null;
  let mapInView = false;
  let full = false; // đang xem toàn màn hình
  let pageY = null; // chỗ đang đọc trên trang, để thu nhỏ xong thì về đúng đó
  let settleTimer = null;
  const markers = {};

  const visible = (s) => (state.region === "all" || s.region === state.region) && (!state.top || s.rank.includes("đặc biệt"));
  const onRoute = (id) => !state.route || state.route.stops.includes(id);
  const active = (s) => visible(s) && onRoute(s.id) && (state.period.id === "all" || s.timeline.some((e) => inPeriod(e, state.period)));
  // Sự kiện mở đầu trong giai đoạn đứng trước; sự kiện kéo dài từ giai đoạn trước xếp sau.
  const currentEvents = () => events
    .filter((e) => inPeriod(e, state.period) && visible(e.site) && onRoute(e.site.id))
    .sort((a, b) => (a.year < state.period.from) - (b.year < state.period.from) || a.year - b.year);

  // ---------- Khung nhìn ----------
  // Chừa chỗ cho các nút phía trên và thẻ di tích bên phải.
  const pads = () => (narrow()
    ? { paddingTopLeft: [10, 48], paddingBottomRight: [44, 10] } // chừa phải cho nhãn Thành cổ
    : { paddingTopLeft: [24, 14], paddingBottomRight: [state.selected ? 346 : 24, 10] });
  const goHome = (animate = !calm) => map.fitBounds(home, { ...pads(), animate });
  // Đưa ghim vào giữa phần bản đồ không bị thẻ che (điện thoại: thẻ che phía dưới).
  function focusPin(s) {
    const zoom = Math.max(map.getZoom(), 10.5);
    const shift = narrow() ? [0, $(".bm-mapbox").clientHeight * 0.32] : [165, 0];
    const center = map.unproject(map.project([s.lat, s.lon], zoom).add(shift), zoom);
    map.flyTo(center, zoom, { duration: 0.8, animate: !calm });
  }

  // ---------- Vẽ lại ----------
  // Điện thoại: thẻ di tích đang mở thì tạm ẩn các nút nổi của trang để không che nút trong thẻ.
  const markFocus = () => document.body.classList.toggle("bm-focus", mapInView && Boolean(state.selected));

  function decorate(s) {
    const el = markers[s.id]?.getElement();
    if (!el) return; // đang nằm trong vòng gom
    el.classList.toggle("is-dim", !active(s));
    el.classList.toggle("is-on", state.selected === s.id);
    el.classList.toggle("is-done", hasStamp(s.id));
    // Đang xem tuyến: ghim trên tuyến mang số thứ tự, ghim ngoài tuyến để trống cho khỏi trùng số.
    el.querySelector("i").textContent = !state.route ? s.n : state.route.stops.includes(s.id) ? state.route.stops.indexOf(s.id) + 1 : "";
  }

  // Vẽ lại danh sách làm mất tiêu điểm bàn phím: nhớ nút đang chọn để trả lại.
  function focusKey() {
    const el = document.activeElement;
    if (!el || el.tagName !== "BUTTON" || !host.contains(el)) return null;
    if (el.classList.contains("bm-play")) return ".bm-play";
    for (const key of ["site", "route", "period", "ev", "region"]) {
      if (el.dataset[key] !== undefined) return `[data-${key}="${el.dataset[key]}"]`;
    }
    return el.dataset.top !== undefined ? "[data-top]" : null;
  }

  function render() {
    const keep = focusKey();
    sites.forEach(decorate);
    renderSide();
    renderTime();
    renderCard();
    markFocus();
    if (keep) $(keep)?.focus({ preventScroll: true });
  }

  function renderSide() {
    const onRoutes = state.tab === "routes";
    host.querySelectorAll("[data-tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === state.tab)));
    $(".bm-filters").innerHTML = onRoutes || !routes.length ? "" :
      [["all", "Cả tỉnh"], ["bac", "Phía Bắc"], ["nam", "Phía Nam"]]
        .map(([key, text]) => `<button type="button" class="bm-chip" data-region="${key}" aria-pressed="${state.region === key}">${text}</button>`).join("") +
      `<button type="button" class="bm-chip" data-top aria-pressed="${state.top}">★ Quốc gia đặc biệt</button>`;

    const routeItems = routes.map((r) => {
      const on = state.route?.id === r.id;
      const done = r.stops.filter(hasStamp).length;
      return `<li><button type="button" class="bm-route" data-route="${esc(r.id)}" aria-pressed="${on}">
        <strong>${esc(r.name)}</strong>
        ${on ? `<span>${esc(r.lead)}</span>` : ""}
        <span>${r.stops.map((id) => esc(byId[id]?.short || id)).join(" → ")}</span>
        <small>${done}/${r.stops.length} dấu ấn</small></button></li>`;
    }).join("");
    const siteItems = sites.filter(visible).map((s) => `
      <li><button type="button" class="bm-item${active(s) ? "" : " is-dim"}" data-site="${s.id}" aria-current="${state.selected === s.id}">
        ${s.hero.image ? `<img class="bm-thumb" src="${esc(s.hero.image)}" alt="" loading="lazy" decoding="async">` : `<span class="bm-thumb">${s.n}</span>`}
        <span><strong>${s.n}. ${esc(s.short)}</strong><small>${esc(s.rank)}</small></span>
        <span class="bm-done">${hasStamp(s.id) ? '★<span class="sr-only">Đã ghi dấu ấn</span>' : ""}</span></button></li>`).join("");
    $(".bm-list").innerHTML = !onRoutes ? siteItems : !routes.length ? '<li class="bm-hint">Chưa tải được tuyến khám phá.</li>' :
      routeItems + (state.route ? '<li class="bm-hint">Nét đứt nối các điểm theo đường chim bay, không phải đường đi thực tế. Bấm lại tuyến đang chọn để bỏ.</li>' : "");

    const stamps = sites.filter((s) => hasStamp(s.id)).length;
    $(".bm-progress").innerHTML = `Hành trình của bạn: ${stamps}/${sites.length} dấu ấn<span class="bm-bar"><i style="width:${(stamps / sites.length) * 100}%"></i></span>`;
  }

  function renderTime() {
    $(".bm-time").hidden = !events.length;
    if (!events.length) return;
    $(".bm-periods").innerHTML = `<button type="button" class="bm-play">${timer ? "❚❚ Dừng" : "▶ Kể theo thời gian"}</button>` +
      PERIODS.map((p) => {
        const count = sites.filter((s) => s.timeline.some((e) => inPeriod(e, p))).length;
        return `<button type="button" data-period="${p.id}" title="${p.sub}" aria-pressed="${state.period === p}"><strong>${p.name}</strong><small>${count} di tích</small></button>`;
      }).join("");
    $(".bm-events").innerHTML = currentEvents().map((e) => `
      <button type="button" class="bm-ev" data-ev="${events.indexOf(e)}" aria-current="${state.event === e}">
        <time>${esc(e.when)}</time><strong title="${esc(e.title)}">${esc(e.title)}</strong><small>${esc(e.site.short)}</small></button>`).join("")
      || '<p class="bm-empty">Không có sự kiện khớp bộ lọc.</p>';
  }

  // Cuộn riêng dải sự kiện, không kéo cả trang.
  function centerEvent() {
    const box = $(".bm-events");
    const chip = box.querySelector('[aria-current="true"]');
    if (chip) box.scrollTo({ left: chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2, behavior: motion });
  }

  function renderCard() {
    const card = $(".bm-card");
    const s = byId[state.selected];
    card.hidden = !s;
    if (!s) { card.dataset.site = ""; return; }
    const scroll = card.dataset.site === s.id ? card.scrollTop : 0;
    card.dataset.site = s.id;
    card.setAttribute("aria-label", s.name);
    card.innerHTML = `
      <figure>${s.hero.image ? `<img src="${esc(s.hero.image)}" alt="${esc(s.hero.alt)}">` : '<div class="bm-noimg">Chưa có ảnh di tích này</div>'}
        ${s.hero.credit ? `<figcaption>Ảnh: ${esc(s.hero.credit)}</figcaption>` : ""}
        <button type="button" class="bm-close" data-close aria-label="Đóng thẻ di tích">✕</button></figure>
      <div class="bm-in">
        ${s.rank ? `<span class="bm-rank">${esc(s.rank)}</span>` : ""}
        <h3>${esc(s.name)}</h3><p class="bm-where">${esc(s.place)}</p>
        <div class="bm-stats">${s.stats.map((x) => `<div><b>${esc(x.value)}</b><span>${esc(x.label)}</span></div>`).join("")}</div>
        <a class="bm-go" href="di-tich.html?id=${s.id}">Hành trình khám phá →</a>
        <div class="bm-more">
          <a href="#${s.id}">Xem hiện vật</a>
          <a href="${googleDir(s)}" target="_blank" rel="noopener">Chỉ đường</a>
          <button type="button" data-drive title="Hỏi vị trí của bạn rồi vẽ lộ trình ô tô ngay trên bản đồ">Vẽ lộ trình</button>
        </div>
        <p class="bm-status" role="status">${state.status}</p>
        ${s.timeline.length ? `<h4>Dấu mốc lịch sử</h4>
        <ul class="bm-marks">${s.timeline.map((e) => `<li${state.period.id !== "all" && inPeriod(e, state.period) ? ' class="is-now"' : ""}><time>${esc(e.when)}</time>${esc(e.title)}</li>`).join("")}</ul>` : ""}
      </div>`;
    card.scrollTop = scroll;
  }

  // ---------- Chọn di tích ----------
  function select(id, event = null, { reveal = true } = {}) {
    if (state.selected !== id) clearDrive();
    state.selected = id;
    state.event = event;
    render();
    focusPin(byId[id]);
    centerEvent();
    if (reveal && narrow() && !full) $(".bm-mapbox").scrollIntoView({ block: "nearest", behavior: motion });
  }
  function close() {
    clearDrive();
    state.selected = state.event = null;
    render();
  }

  // ---------- Tuyến khám phá ----------
  function setTour(route) {
    clearDrive();
    state.route = route;
    state.selected = state.event = null;
    if (tourLine) { map.removeLayer(tourLine); tourLine = null; }
    cluster.clearLayers();
    loose.clearLayers();
    if (route) Object.values(markers).forEach((m) => loose.addLayer(m));
    else cluster.addLayers(Object.values(markers));
    render();
    if (!route) { goHome(); return; }
    tourLine = L.polyline(route.stops.map((id) => [byId[id].lat, byId[id].lon]),
      { color: "#c8202b", weight: 4, opacity: 0.85, dashArray: "8 10", interactive: false }).addTo(map);
    map.flyToBounds(tourLine.getBounds().pad(0.2), { ...pads(), maxZoom: 11, duration: 0.8, animate: !calm });
  }

  // ---------- Vẽ lộ trình ô tô ----------
  // Tùy chọn: router.project-osrm.org là máy chủ dùng thử, có thể từ chối khi nhiều người cùng gọi.
  function setStatus(html) {
    state.status = html;
    const el = $(".bm-status");
    if (el) el.innerHTML = html;
  }
  function clearDrive() {
    if (driveLayer) map.removeLayer(driveLayer);
    driveLayer = null;
    state.status = "";
  }
  function formatRoute(meters, seconds) {
    const km = meters / 1000;
    const distance = km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
    const minutes = Math.max(1, Math.round(seconds / 60));
    const duration = minutes >= 60 ? `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút` : `${minutes} phút`;
    return `${distance} · khoảng ${duration} bằng ô tô`;
  }
  const mapsLink = (s, text) => `<a href="${googleDir(s)}" target="_blank" rel="noopener">${text}</a>`;
  function drawRoute(origin, s) {
    setStatus("Đang tính đường đi…");
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${s.lon},${s.lat}?overview=full&geometries=geojson`;
    return fetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("route"))))
      .then((data) => {
        const route = data.routes && data.routes[0];
        if (!route) throw new Error("route");
        if (state.selected !== s.id) return; // đã chuyển sang di tích khác
        clearDrive();
        driveLayer = L.featureGroup([
          L.geoJSON(route.geometry, { style: { color: "#8d2424", weight: 4, opacity: 0.9 } }),
          L.circleMarker([origin.lat, origin.lon], { radius: 6, color: "#1b1714", weight: 2, fillColor: "#c6ae80", fillOpacity: 1 }),
        ]).addTo(map);
        map.fitBounds(driveLayer.getBounds(), { ...pads(), animate: !calm });
        setStatus(`Lộ trình tới ${esc(s.short)}: ${formatRoute(route.distance, route.duration)}.`);
      })
      .catch(() => {
        if (state.selected === s.id) setStatus(`Chưa vẽ được lộ trình trên trang. ${mapsLink(s, "Mở Google Maps")}.`);
      });
  }
  function askAndRoute(s) {
    if (!navigator.geolocation) {
      setStatus(`Trình duyệt không hỗ trợ định vị. ${mapsLink(s, "Mở Google Maps")}.`);
      return;
    }
    setStatus("Đang xin vị trí của bạn…");
    navigator.geolocation.getCurrentPosition(
      (pos) => { if (state.selected === s.id) drawRoute({ lat: pos.coords.latitude, lon: pos.coords.longitude }, s); },
      () => { if (state.selected === s.id) setStatus(`Chưa nhận được vị trí. Hãy cho phép định vị, hoặc ${mapsLink(s, "mở Google Maps")}.`); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }

  // ---------- Kể theo thời gian: lần lượt đi qua các sự kiện đang hiện ----------
  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    render();
  }
  function play() {
    if (timer) { stop(); return; }
    const list = currentEvents();
    if (!list.length) return;
    let i = 0;
    const step = (reveal) => (i < list.length ? select(list[i].site.id, list[i++], { reveal }) : stop());
    timer = setInterval(() => step(false), 3200);
    step(true);
  }

  // ---------- Toàn màn hình ----------
  // Đang nhìn bao quát cả tỉnh, cả tuyến hay cả lộ trình thì căn lại cho vừa khung mới; đang xem gần thì giữ nguyên.
  function overview() {
    const target = driveLayer ? driveLayer.getBounds() : state.selected ? null : tourLine ? tourLine.getBounds() : home;
    return target && map.getBounds().contains(target) ? target : null;
  }
  function fitOverview(target) {
    if (target === home) goHome(false);
    else if (driveLayer) map.fitBounds(target, { ...pads(), animate: false });
    else map.fitBounds(target.pad(0.2), { ...pads(), maxZoom: 11, animate: false });
  }
  function applyFull(on) {
    if (full === on) return;
    const target = overview(); // đo trước khi khung đổi cỡ
    full = on;
    host.classList.toggle("is-full", on);
    document.documentElement.classList.toggle("bm-lock", on);
    const button = $("[data-full]");
    button.setAttribute("aria-pressed", String(on));
    button.title = on ? "Thu nhỏ bản đồ (Esc)" : "Xem bản đồ toàn màn hình";
    button.querySelector("span").textContent = on ? "Thu nhỏ" : "Toàn màn hình";
    // Toàn màn hình thì không còn trang để cuộn: lăn chuột phóng được ngay.
    if (on) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
    const settle = () => {
      map.invalidateSize();
      if (target) fitOverview(target);
      if (!full && pageY !== null) window.scrollTo({ top: pageY, behavior: "instant" });
    };
    settle();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 250); // có máy đổi cỡ cửa sổ chậm hơn một nhịp
  }
  async function exitFull() {
    if (document.fullscreenElement === host) await document.exitFullscreen().catch(() => {});
    applyFull(false);
  }
  async function toggleFull() {
    if (full) { await exitFull(); return; }
    pageY = window.scrollY;
    // iPhone không cho một khung của trang chiếm cả màn hình: khi đó chỉ phủ kín cửa sổ bằng CSS.
    if (document.fullscreenEnabled && host.requestFullscreen) await host.requestFullscreen().catch(() => {});
    applyFull(true);
  }
  // Đi tới một mục trên trang thì phải thu nhỏ bản đồ mới thấy được mục đó.
  function leaveFor(hash) {
    pageY = null;
    exitFull().then(() => {
      if (location.hash === hash) document.getElementById(hash.slice(1))?.scrollIntoView();
      else location.hash = hash;
    });
  }

  function setBase(name) {
    for (const [key, layer] of Object.entries(bases)) {
      if (key === name) layer.addTo(map).bringToBack();
      else layer.remove();
    }
    if (name === "terrain") relief.addTo(map);
    else relief.remove();
    host.querySelectorAll("[data-base]").forEach((t) => t.setAttribute("aria-pressed", String(t.dataset.base === name)));
  }

  function onClick(event) {
    const link = event.target.closest('.bm-card a[href^="#"]');
    if (link && full) {
      event.preventDefault();
      leaveFor(link.getAttribute("href"));
      return;
    }
    const b = event.target.closest("button");
    if (!b || b.closest(".leaflet-container")) return;
    if (b.dataset.full !== undefined) { toggleFull(); return; } // không ngắt phần đang kể
    if (b.classList.contains("bm-play")) { play(); return; }
    stop();
    const d = b.dataset;
    if (d.tab) {
      state.tab = d.tab;
      if (d.tab === "sites" && state.route) setTour(null);
      else render();
    } else if (d.region) { state.region = d.region; render(); }
    else if (d.top !== undefined) { state.top = !state.top; render(); }
    else if (d.site) select(d.site);
    else if (d.route) setTour(state.route?.id === d.route ? null : routes.find((r) => r.id === d.route));
    else if (d.period) { state.period = PERIODS.find((p) => p.id === d.period); state.event = null; render(); }
    else if (d.ev) select(events[Number(d.ev)].site.id, events[Number(d.ev)]);
    else if (d.base) setBase(d.base);
    else if (d.home !== undefined) { close(); goHome(); }
    else if (d.drive !== undefined) askAndRoute(byId[state.selected]);
    else if (d.close !== undefined) {
      const id = state.selected;
      close();
      $(`[data-site="${id}"]`)?.focus({ preventScroll: true });
    }
  }

  // ---------- Dựng khung ----------
  function mount(geo) {
    host.innerHTML = `
      <div class="bm">
        <div class="bm-side">
          <div class="bm-tabs" role="tablist" aria-label="Nội dung bản đồ">
            <button type="button" role="tab" data-tab="sites">${sites.length} di tích</button>
            <button type="button" role="tab" data-tab="routes">Tuyến khám phá</button>
          </div>
          <div class="bm-filters"></div>
          <ul class="bm-list"></ul>
          <div class="bm-progress"></div>
        </div>
        <div class="bm-mapbox">
          <div class="bm-canvas" role="region" aria-label="Bản đồ bảy di tích tỉnh Quảng Trị"></div>
          <div class="bm-tools">
            <button type="button" data-base="terrain" aria-pressed="true">Địa hình</button>
            <button type="button" data-base="street" aria-pressed="false">Đường phố</button>
            <button type="button" data-home>Toàn tỉnh</button>
          </div>
          <button type="button" class="bm-full" data-full aria-pressed="false" title="Xem bản đồ toàn màn hình">${svg("bm-expand", "M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5")}${svg("bm-shrink", "M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5")}<span>Toàn màn hình</span></button>
          ${geo ? "" : '<p class="bm-alert">Chưa tải được ranh giới tỉnh; các ghim di tích vẫn dùng được.</p>'}
          <article class="bm-card" hidden></article>
        </div>
        <div class="bm-time">
          <div class="bm-periods" role="group" aria-label="Chọn giai đoạn lịch sử"></div>
          <div class="bm-events"></div>
        </div>
      </div>`;
    const canvas = $(".bm-canvas");

    map = L.map(canvas, { zoomControl: false, scrollWheelZoom: false, zoomSnap: 0.1, minZoom: 7, maxZoom: 17 });
    L.control.zoom({ position: "bottomleft", zoomInTitle: "Phóng to", zoomOutTitle: "Thu nhỏ" }).addTo(map);
    const esri = (name, options) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/${name}/MapServer/tile/{z}/{y}/{x}`,
      { maxZoom: 17, attribution: "Tiles &copy; Esri", ...options });
    bases = {
      terrain: esri("World_Terrain_Base", { maxNativeZoom: 9 }),
      street: esri("World_Street_Map", { attribution: "Tiles &copy; Esri &mdash; Source: Esri, OpenStreetMap" }),
    };
    relief = esri("Elevation/World_Hillshade", { maxNativeZoom: 13, opacity: 0.28 });
    bases.terrain.addTo(map);
    relief.addTo(map);

    if (geo) {
      const outline = L.geoJSON(geo, { interactive: false, style: { color: "#8f1219", weight: 2.5, fillColor: "#f5b800", fillOpacity: 0.07, lineJoin: "round" } });
      // Làm mờ phần ngoài tỉnh: cả thế giới trừ đi các mảnh của tỉnh.
      const holes = geo.features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates)
        .map((polygon) => polygon[0].map(([x, y]) => [y, x])));
      L.polygon([[[-85, -180], [85, -180], [85, 180], [-85, 180]], ...holes], { stroke: false, fillColor: "#edece7", fillOpacity: 0.55, interactive: false }).addTo(map);
      outline.addTo(map);
      home = outline.getBounds();
    } else {
      home = L.latLngBounds(sites.map((s) => [s.lat, s.lon])).pad(0.15);
    }
    map.setMaxBounds(home.pad(1));
    goHome(false); // bản đồ phải có khung nhìn trước khi thêm ghim

    // Nhãn tiếng Việt đặt tay: nền địa hình không có chữ.
    for (const [text, lat, lon, cls] of [["BIỂN ĐÔNG", 17.6, 107.05, " bm-sea"], ["LÀO", 17.05, 106.0, ""], ["● Đồng Hới", 17.4689, 106.6223, " bm-town"], ["<span>Đông Hà ●</span>", 16.8163, 107.1003, " bm-town bm-before"]]) {
      L.marker([lat, lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: `bm-place${cls}`, html: text, iconSize: null }) }).addTo(map);
    }

    // Chỉ gom những ghim thật sự đè lên nhau (điện thoại, hoặc khi thu nhỏ).
    cluster = L.markerClusterGroup({ maxClusterRadius: narrow() ? 18 : 14, disableClusteringAtZoom: 10, showCoverageOnHover: false, spiderfyOnMaxZoom: true });
    loose = L.layerGroup().addTo(map);
    for (const s of sites) {
      const icon = L.divIcon({
        className: "bm-pinwrap",
        html: `<div class="bm-pin"><i>${s.n}</i></div><span class="bm-tag ${s.side}">${esc(s.short)}</span>`,
        iconSize: [30, 30],
        iconAnchor: [15, 30],
      });
      const marker = L.marker([s.lat, s.lon], { icon, title: s.name, alt: s.name, riseOnHover: true });
      marker.on("click", () => { stop(); select(s.id); });
      marker.on("add", () => decorate(s));
      markers[s.id] = marker;
    }
    cluster.addLayers(Object.values(markers));
    map.addLayer(cluster);

    render();
    map.invalidateSize();
    goHome(false); // căn lại sau khi dải sự kiện đã chiếm chỗ

    // Cuộn trang không bị bản đồ "bắt"; bấm vào bản đồ mới cho lăn chuột để phóng.
    canvas.addEventListener("click", () => map.scrollWheelZoom.enable());
    canvas.addEventListener("mouseleave", () => { if (!full) map.scrollWheelZoom.disable(); });
    map.on("dragstart", stop);
    // Leaflet cần biết kích thước khung; theo dõi bằng ResizeObserver thay cho các hẹn giờ.
    if ("ResizeObserver" in window) new ResizeObserver(() => map.invalidateSize()).observe(canvas);
    else window.addEventListener("resize", () => map.invalidateSize());

    host.addEventListener("click", onClick);
    // Esc: đóng thẻ di tích trước, rồi mới thu nhỏ bản đồ (khi trình duyệt không tự thoát toàn màn hình).
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (state.selected) { stop(); close(); }
      else if (full) exitFull();
    });
    // Thoát toàn màn hình bằng Esc hay nút quay lại của máy: trả khung về như cũ.
    document.addEventListener("fullscreenchange", () => applyFull(document.fullscreenElement === host));
    window.addEventListener("dlqt:progress", render);
    // Rời khỏi mục bản đồ thì ngừng kể.
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); }).observe(host);
      new IntersectionObserver(([entry]) => { mapInView = entry.intersectionRatio >= 0.5; markFocus(); }, { threshold: [0, 0.5] })
        .observe($(".bm-mapbox"));
    }
    host.dataset.ready = "true";
  }

  function showFallback() {
    host.innerHTML =
      '<div class="sitemap-fallback" role="status">Chưa tải được bản đồ.</div>' +
      '<p class="sitemap-links">Mở chỉ đường tới từng di tích trên Google Maps: ' +
      Object.values(places).map((p) => `<a href="${googleDir(p)}" target="_blank" rel="noopener">${p.label}</a>`).join(" · ") +
      "</p>";
  }

  let mapReady = null;
  function ensureMap() {
    mapReady ??= Promise.all([loadBoundary(), loadLeaflet(), loadSites()]).then(([geo]) => mount(geo)).catch((err) => {
      console.error("Không tạo được bản đồ:", err);
      showFallback();
      throw err;
    });
    return mapReady;
  }

  // ---------- Cho các phần khác của trang gọi ----------
  const reveal = () => host.scrollIntoView({ behavior: motion, block: "start" });
  function showAll(tab) {
    stop();
    state.region = "all";
    state.top = false;
    state.tab = tab;
  }
  function flyTo(id) {
    if (!places[id]) return;
    reveal();
    ensureMap().then(() => {
      showAll("sites");
      if (state.route) setTour(null);
      select(id, null, { reveal: false });
    }, () => {});
  }
  function showRoute(ids, name, { scroll = true } = {}) {
    const stops = ids.filter((id) => places[id]);
    if (!stops.length) return Promise.resolve();
    if (scroll) reveal();
    return ensureMap().then(() => {
      showAll("routes");
      setTour(routes.find((r) => r.stops.join() === stops.join()) || { id: "", name, stops });
    }, () => {});
  }

  window.DLQT_MAP = { flyTo, showRoute, clearRoute: () => { if (map && state.route) setTour(null); } };

  // Tải bản đồ khi cuộn còn cách khoảng 600 px.
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        ensureMap().catch(() => {});
      }
    }, { rootMargin: "600px 0px" });
    io.observe(host);
  } else {
    ensureMap().catch(() => {});
  }
})();
