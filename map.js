// Bản đồ di tích: MỘT bản đồ tổng quan ở mục #ban-do (trước đây là 8 bản đồ trên một trang).
// - Leaflet và Leaflet.markercluster lưu sẵn trong assets/vendor/, chỉ tải khi cuộn gần tới bản đồ
//   hoặc khi bấm "Xem trên bản đồ" ở một di tích. Mã trang (main.js) không phải chờ Leaflet.
// - Ranh giới tỉnh đã rút gọn (assets/data/quang-tri.geojson, khoảng 12 KB) tải cùng lúc với bản đồ.
// - Chỉ đường mặc định mở Google Maps; vẽ lộ trình trên trang (máy chủ OSRM dùng thử) là tùy chọn.
// - Tuyến khám phá: window.DLQT_MAP.showRoute([...id]) đánh số các điểm và nối bằng nét đứt.
// - window.DLQT_MAP cho web/journey-home.js bay tới ghim (?bay=<id>) và vẽ tuyến khám phá (?tuyen=<mã tuyến>).
(function () {
  const VENDOR = "assets/vendor/";
  const BOUNDARY_URL = "assets/data/quang-tri.geojson";

  // Một ghim cho mỗi di tích; khóa trùng id mục trên trang. zoom: mức phóng khi bay tới ghim.
  const places = {
    "trung-thuan": {
      name: "Bia di tích Chiến khu Trung Thuần", label: "Trung Thuần", zoom: 14,
      lat: 17.82146, lon: 106.33822, note: "Xã Trung Thuần, tỉnh Quảng Trị",
    },
    "ben-pha-gianh": {
      name: "Di tích Bến phà Gianh", label: "Bến phà Gianh", zoom: 15,
      lat: 17.7166718, lon: 106.4446872, note: "Phường Bắc Gianh, tỉnh Quảng Trị",
    },
    "hang-tam": {
      name: "Hang Tám Cô", label: "Hang Tám Cô", zoom: 14,
      lat: 17.5026045, lon: 106.2603225, note: "Km 16+500 trên Đường 20 Quyết Thắng, xã Thượng Trạch, tỉnh Quảng Trị",
    },
    "duong-truong-son": {
      name: "Hệ thống Đường Trường Sơn – Đường Hồ Chí Minh", label: "Đường Trường Sơn", zoom: 13,
      lat: 16.9574954, lon: 106.9547331,
      note: "Ghim đặt tại Bến Tắt, một điểm của hệ thống trải trên nhiều địa bàn tỉnh Quảng Trị (gồm vùng Quảng Bình cũ: Khe Gát, Xuân Sơn, đường 20, Cà Roòng…)",
    },
    "thanh-co": {
      name: "Thành cổ Quảng Trị", label: "Thành cổ", zoom: 16,
      lat: 16.7539122, lon: 107.1895187, note: "Phường Quảng Trị, tỉnh Quảng Trị",
    },
    "hien-luong": {
      name: "Cầu Hiền Lương – sông Bến Hải", label: "Hiền Lương", zoom: 16,
      lat: 17.003899, lon: 107.0514844, note: "Khu vực trung tâm cầu Hiền Lương, xã Bến Hải, tỉnh Quảng Trị",
    },
    "vinh-moc": {
      name: "Địa đạo Vịnh Mốc", label: "Vịnh Mốc", zoom: 15,
      lat: 17.07467, lon: 107.1127984, note: "Xã Cửa Tùng, tỉnh Quảng Trị",
    },
  };

  const host = document.querySelector('[data-map="overview"]');
  if (!host) return;

  const googleDir = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=driving`;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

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

  // ---------- Tải Leaflet khi cần ----------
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
  let leafletReady = null;
  function loadLeaflet() {
    leafletReady ??= Promise.all([
      loadCss(`${VENDOR}leaflet/leaflet.css`),
      loadCss(`${VENDOR}leaflet.markercluster/MarkerCluster.css`),
      loadCss(`${VENDOR}leaflet.markercluster/MarkerCluster.Default.css`),
      loadScript(`${VENDOR}leaflet/leaflet.js`).then(() => loadScript(`${VENDOR}leaflet.markercluster/leaflet.markercluster.js`)),
    ]);
    return leafletReady;
  }

  // ---------- Bản đồ tổng quan ----------
  let map = null;
  let cluster = null;
  let status = null;
  let homeBounds = null;
  let userMoved = false;
  const markers = {};

  function showFallback() {
    host.innerHTML =
      '<div class="sitemap-canvas sitemap-fallback" role="status">Chưa tải được bản đồ.</div>' +
      '<div class="sitemap-bar"><p>Mở chỉ đường tới từng di tích trên Google Maps: ' +
      Object.values(places).map((p) => `<a href="${googleDir(p)}" target="_blank" rel="noopener">${p.label}</a>`).join(" · ") +
      "</p></div>";
  }

  function popupHtml(id, p) {
    return `<div class="pin-card">
      <strong>${p.name}</strong>
      <span>${p.note}</span>
      <div class="pin-actions">
        <a class="pin-main" href="${googleDir(p)}" target="_blank" rel="noopener">Chỉ đường (Google Maps)</a>
        <button type="button" class="pin-alt" data-route title="Hỏi vị trí của bạn rồi vẽ lộ trình ô tô ngay trên bản đồ">Vẽ lộ trình</button>
        <a href="di-tich.html?id=${id}">Hành trình khám phá</a>
        <a href="#${id}">Xem hiện vật</a>
      </div>
    </div>`;
  }

  function formatRoute(meters, seconds) {
    const km = meters / 1000;
    const distance = km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
    const minutes = Math.max(1, Math.round(seconds / 60));
    const duration = minutes >= 60 ? `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút` : `${minutes} phút`;
    return `${distance} · khoảng ${duration} bằng ô tô`;
  }

  // Tùy chọn: router.project-osrm.org là máy chủ dùng thử, có thể từ chối khi nhiều người cùng gọi.
  let routeLayer = null;
  function drawRoute(origin, p) {
    status.textContent = "Đang tính đường đi…";
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${p.lon},${p.lat}?overview=full&geometries=geojson`;
    return fetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("route"))))
      .then((data) => {
        const route = data.routes && data.routes[0];
        if (!route) throw new Error("route");
        if (routeLayer) map.removeLayer(routeLayer);
        routeLayer = L.featureGroup([
          L.geoJSON(route.geometry, { style: { color: "#8d2424", weight: 4, opacity: 0.9 } }),
          L.circleMarker([origin.lat, origin.lon], { radius: 6, color: "#1b1714", weight: 2, fillColor: "#c6ae80", fillOpacity: 1 }),
        ]).addTo(map);
        userMoved = true;
        map.fitBounds(routeLayer.getBounds(), { padding: [28, 28] });
        status.textContent = `Lộ trình tới ${p.name}: ${formatRoute(route.distance, route.duration)}.`;
      })
      .catch(() => {
        status.innerHTML = `Chưa vẽ được lộ trình trên trang. <a href="${googleDir(p)}" target="_blank" rel="noopener">Mở Google Maps</a>.`;
      });
  }
  function askAndRoute(p) {
    if (!navigator.geolocation) {
      status.innerHTML = `Trình duyệt không hỗ trợ định vị. <a href="${googleDir(p)}" target="_blank" rel="noopener">Mở Google Maps</a>.`;
      return;
    }
    status.textContent = "Đang xin vị trí của bạn…";
    navigator.geolocation.getCurrentPosition(
      (pos) => drawRoute({ lat: pos.coords.latitude, lon: pos.coords.longitude }, p),
      () => { status.innerHTML = `Chưa nhận được vị trí. Hãy cho phép định vị, hoặc <a href="${googleDir(p)}" target="_blank" rel="noopener">mở Google Maps</a>.`; },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }

  function bindPin(marker, id, p) {
    marker.bindPopup(popupHtml(id, p));
    marker.on("popupopen", (event) => {
      const button = event.popup.getElement()?.querySelector("[data-route]");
      if (button) button.onclick = () => askAndRoute(p);
    });
  }

  function goHome() {
    map.closePopup();
    map.fitBounds(homeBounds, { maxZoom: 10 });
  }

  function addBoundary() {
    return fetch(BOUNDARY_URL)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((geo) => {
        const boundary = L.geoJSON(geo, {
          interactive: true,
          style: { color: "#c41e1e", weight: 3, opacity: 1, fillColor: "#c41e1e", fillOpacity: 0.1, lineJoin: "round" },
          onEachFeature: (feature, layer) => {
            const pr = feature.properties || {};
            const area = pr.area_km2 ? Number(pr.area_km2).toLocaleString("vi-VN") : "≈12.700";
            layer.bindPopup(`<div class="pin-card"><strong>Tỉnh Quảng Trị</strong><span>${pr.merged_from || "Quảng Trị, Quảng Bình"} · ${area} km²</span></div>`);
          },
        }).addTo(map);
        boundary.bringToBack();
        const b = boundary.getBounds();
        if (b.isValid()) {
          homeBounds = b.pad(0.03);
          if (!userMoved) map.fitBounds(homeBounds, { maxZoom: 10 });
        }
        if (!userMoved) status.textContent = "Ranh giới đỏ: tỉnh Quảng Trị sau sáp nhập 2025. Vòng số là các ghim ở gần nhau, bấm để phóng to.";
      })
      .catch((err) => {
        console.warn("Không tải được ranh giới tỉnh:", err);
        if (!userMoved) status.textContent = "Chưa tải được ranh giới tỉnh; các ghim di tích vẫn dùng được.";
      });
  }

  function mountMap() {
    host.innerHTML =
      '<div class="sitemap-canvas" role="region" aria-label="Bản đồ bảy di tích tỉnh Quảng Trị"></div>' +
      '<div class="sitemap-bar"><p>Đang tải ranh giới tỉnh…</p></div>';
    const canvas = host.querySelector(".sitemap-canvas");
    status = host.querySelector(".sitemap-bar p");

    map = L.map(canvas, { scrollWheelZoom: false });
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 19,
      attribution: "Tiles &copy; Esri &mdash; Source: Esri, OpenStreetMap",
    }).addTo(map);

    // Gom ghim: các di tích gần nhau (Hiền Lương, Vịnh Mốc, Bến Tắt…) thành một vòng số ở mức xem toàn tỉnh.
    cluster = L.markerClusterGroup({
      maxClusterRadius: 40,
      disableClusteringAtZoom: 11,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
    });
    for (const [id, p] of Object.entries(places)) {
      const icon = L.divIcon({
        className: "map-pin-wrap",
        html: `<div class="map-pin"></div><span class="map-label">${p.label}</span>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
        popupAnchor: [0, -12],
      });
      const marker = L.marker([p.lat, p.lon], { icon, title: p.name, alt: p.name });
      bindPin(marker, id, p);
      cluster.addLayer(marker);
      markers[id] = marker;
    }
    map.addLayer(cluster);
    homeBounds = cluster.getBounds().pad(0.15);
    map.fitBounds(homeBounds, { maxZoom: 10 });

    const Reset = L.Control.extend({
      options: { position: "topright" },
      onAdd() {
        const btn = L.DomUtil.create("button", "map-reset");
        btn.type = "button";
        btn.textContent = "Toàn tỉnh";
        btn.title = "Xem lại toàn tỉnh";
        L.DomEvent.disableClickPropagation(btn);
        L.DomEvent.on(btn, "click", goHome);
        return btn;
      },
    });
    map.addControl(new Reset());

    // Cuộn trang không bị bản đồ "bắt"; bấm vào bản đồ mới cho lăn chuột để phóng.
    canvas.addEventListener("click", () => map.scrollWheelZoom.enable());
    canvas.addEventListener("mouseleave", () => map.scrollWheelZoom.disable());

    // Leaflet cần biết kích thước khung; theo dõi bằng ResizeObserver thay cho các hẹn giờ.
    if ("ResizeObserver" in window) new ResizeObserver(() => map.invalidateSize()).observe(canvas);
    else window.addEventListener("resize", () => map.invalidateSize());

    host.addEventListener("click", (event) => {
      if (!event.target.closest("[data-clear-tour]")) return;
      clearTour();
      goHome();
      status.textContent = "Đã bỏ tuyến. Bấm ghim để mở chỉ đường tới từng di tích.";
    });

    host.dataset.ready = "true";
    addBoundary();
    return map;
  }

  let mapReady = null;
  function ensureMap() {
    mapReady ??= loadLeaflet().then(mountMap).catch((err) => {
      console.error("Không tạo được bản đồ:", err);
      showFallback();
      throw err;
    });
    return mapReady;
  }

  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // ---------- Tuyến khám phá: ẩn các ghim gom nhóm, hiện các điểm đánh số nối bằng nét đứt ----------
  let tourLayer = null;
  function clearTour() {
    if (!tourLayer) return;
    map.removeLayer(tourLayer);
    tourLayer = null;
    if (!map.hasLayer(cluster)) map.addLayer(cluster);
    window.dispatchEvent(new CustomEvent("dlqt:route-cleared"));
  }
  function showTour(ids, name, { scroll = true } = {}) {
    const stops = ids.filter((id) => places[id]).map((id) => [id, places[id]]);
    if (!stops.length) return Promise.resolve();
    if (scroll) host.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    userMoved = true;
    return ensureMap().then(() => {
      if (tourLayer) map.removeLayer(tourLayer);
      map.closePopup();
      if (map.hasLayer(cluster)) map.removeLayer(cluster);
      const line = L.polyline(stops.map(([, p]) => [p.lat, p.lon]), { color: "#c8202b", weight: 4, opacity: 0.85, dashArray: "8 10" });
      const pins = stops.map(([id, p], i) => {
        const icon = L.divIcon({
          className: "map-pin-wrap",
          html: `<div class="map-stop">${i + 1}</div><span class="map-label">${p.label}</span>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
          popupAnchor: [0, -14],
        });
        const marker = L.marker([p.lat, p.lon], { icon, title: `${i + 1}. ${p.name}`, alt: `${i + 1}. ${p.name}` });
        bindPin(marker, id, p);
        return marker;
      });
      tourLayer = L.featureGroup([line, ...pins]).addTo(map);
      map.fitBounds(tourLayer.getBounds().pad(0.25), { maxZoom: 12 });
      status.innerHTML = `Tuyến “${esc(name)}”: ${stops.map(([, p], i) => `${i + 1}. ${esc(p.label)}`).join(" → ")}. ` +
        'Nét đứt nối các điểm theo đường chim bay, không phải đường đi thực tế. <button type="button" class="map-clear" data-clear-tour>Bỏ tuyến</button>';
    }, () => {});
  }

  function flyTo(id) {
    const p = places[id];
    if (!p) return;
    userMoved = true;
    // Cuộn tới chính bản đồ, không phải đầu mục: phía trên còn các thẻ tuyến khám phá.
    host.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    ensureMap().then(() => {
      clearTour();
      const marker = markers[id];
      map.closePopup();
      // Gắn trước khi bay: khi không có hiệu ứng, Leaflet báo moveend ngay trong lúc gọi flyTo.
      map.once("moveend", () => cluster.zoomToShowLayer(marker, () => marker.openPopup()));
      map.flyTo(marker.getLatLng(), p.zoom, { duration: 1.2, animate: !reduceMotion });
      status.textContent = `${p.name}. Bấm “Toàn tỉnh” để xem lại cả tỉnh.`;
    }, () => {});
  }

  window.DLQT_MAP = { flyTo, showRoute: showTour, clearRoute: () => { if (map) clearTour(); } };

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
