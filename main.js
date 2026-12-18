// Mã trang triển lãm: thanh mục lục, tìm kiếm danh mục, xem ảnh phóng to, đánh dấu câu ôn tập.
// Chạy ngay khi trang tải xong (defer), không phụ thuộc Leaflet. Mã bản đồ nằm riêng trong map.js.
(function () {
  // ---------- Thanh trên cùng, thanh tiến độ, mục đang xem ----------
  const header = document.querySelector(".topbar");
  const progress = document.querySelector(".progress span");
  const toggle = document.querySelector(".nav-toggle");
  const nav = document.querySelector(".nav");
  const links = [...document.querySelectorAll('.nav a[href^="#"]')];
  const groups = [...document.querySelectorAll(".nav-group")]; // mục có mục con: "Di tích"
  // Mọi phần lớn của trang, kể cả phần không có trong mục lục (Khai mạc, Dẫn nhập), để tô đúng mục đang đọc
  const sections = [...document.querySelectorAll("main > [id]")];

  function onScroll() {
    header.classList.toggle("is-stuck", window.scrollY > 8);
    const height = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = height > 0 ? Math.min(1, window.scrollY / height) : 0;
    progress.style.width = `${ratio * 100}%`;

    const mark = window.scrollY + header.offsetHeight + 48;
    let current = null;
    for (const section of sections) {
      if (section.offsetTop <= mark) current = section;
    }
    links.forEach((link) => {
      if (current && link.getAttribute("href") === `#${current.id}`) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
    for (const g of groups) g.classList.toggle("is-current", Boolean(g.querySelector('a[aria-current="true"]')));
  }
  let ticking = false;
  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; onScroll(); });
  }, { passive: true });
  onScroll();

  const toggleLabel = toggle.querySelector(".sr-only");
  function setNav(open) {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggleLabel.textContent = open ? "Đóng mục lục" : "Mở mục lục";
    if (!open) groups.forEach((g) => setGroup(g, false));
  }
  toggle.addEventListener("click", () => setNav(!nav.classList.contains("is-open")));
  nav.addEventListener("click", (event) => { if (event.target.closest("a")) setNav(false); });

  // "Di tích": bấm để mở, đóng Di tích phía Bắc, Di tích phía Nam; máy có chuột thì rê chuột vào cũng mở (style.css).
  // Bấm ra ngoài, bấm Esc hoặc dùng phím Tab đi khỏi mục thì đóng.
  function setGroup(g, open) {
    g.classList.toggle("is-open", open);
    g.querySelector(".nav-group-btn").setAttribute("aria-expanded", String(open));
  }
  for (const g of groups) {
    const btn = g.querySelector(".nav-group-btn");
    btn.addEventListener("click", () => setGroup(g, !g.classList.contains("is-open")));
    g.addEventListener("focusout", (event) => { if (!g.contains(event.relatedTarget)) setGroup(g, false); });
    g.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !g.classList.contains("is-open")) return;
      setGroup(g, false);
      btn.focus();
    });
  }
  document.addEventListener("click", (event) => groups.forEach((g) => { if (!g.contains(event.target)) setGroup(g, false); }));

  // ---------- Danh mục tra cứu ----------
  const search = document.querySelector("#q");
  const rows = [...document.querySelectorAll("[data-row]")];
  const chips = [...document.querySelectorAll(".chips button")];
  const count = document.querySelector("#count");
  const empty = document.querySelector(".empty");
  let province = "all";

  const fold = (value) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");

  function applyFilter() {
    const query = fold(search.value.trim());
    let visible = 0;
    for (const row of rows) {
      const show = (province === "all" || row.dataset.province === province) && (!query || fold(row.dataset.hay).includes(query));
      row.hidden = !show;
      if (show) visible += 1;
    }
    count.textContent = visible === rows.length ? `${rows.length} di tích` : `${visible} di tích đang hiện`;
    empty.classList.toggle("show", visible === 0);
  }
  search.addEventListener("input", applyFilter);
  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      province = chip.dataset.filter;
      chips.forEach((item) => item.setAttribute("aria-pressed", String(item === chip)));
      applyFilter();
    });
  });
  // Tìm từ thanh địa chỉ của trình duyệt (opensearch.xml) hay liên kết có ?q=: điền sẵn ô tìm, lọc danh mục, cuộn tới mục này.
  // Ảnh, phông chữ, bản đồ phía trên tải sau làm mục trôi xuống: căn lại khi trang tải xong, trừ khi người xem đã tự cuộn
  // (giống keepMapInView() trong web/journey-home.js).
  const asked = new URLSearchParams(location.search).get("q")?.trim().slice(0, 100);
  if (asked) {
    search.value = asked;
    applyFilter();
    const show = () => document.getElementById("danh-muc")?.scrollIntoView({ behavior: "instant", block: "start" });
    let touched = false;
    for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
      window.addEventListener(type, () => { touched = true; }, { once: true, passive: true });
    }
    requestAnimationFrame(show);
    new Promise((done) => (document.readyState === "complete" ? done() : window.addEventListener("load", done, { once: true })))
      .then(() => document.fonts?.ready)
      .then(() => { if (!touched) show(); });
  }

  // ---------- Xem ảnh: Ảnh / Ảnh 3D / Video ----------
  const dialog = document.querySelector("#lightbox");
  const lbPhoto = dialog.querySelector(".lb-photo");
  const lb3dImg = dialog.querySelector(".lb-3d-img");
  const lbVideo = dialog.querySelector(".lb-video");
  const lbVideoEmpty = dialog.querySelector(".lb-video-empty");
  const lbCap = dialog.querySelector(".lb-cap");
  const lbTabs = [...dialog.querySelectorAll(".lb-tab")];
  const lbPanels = {
    photo: dialog.querySelector('[data-lb-panel="photo"]'),
    view3d: dialog.querySelector('[data-lb-panel="view3d"]'),
    video: dialog.querySelector('[data-lb-panel="video"]'),
  };
  const stage3d = lbPanels.view3d;
  const card3d = dialog.querySelector(".lb-3d-card");

  let rotX = 8, rotY = -12, scale = 1;
  let dragging = false, lastX = 0, lastY = 0;
  let currentVideo = "";

  const apply3d = () => { card3d.style.transform = `rotateX(${rotX}deg) rotateY(${rotY}deg) scale(${scale})`; };

  function setTab(name) {
    lbTabs.forEach((t) => {
      const on = t.dataset.lbTab === name;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", String(on));
    });
    Object.entries(lbPanels).forEach(([key, el]) => { el.hidden = key !== name; });
    if (name === "view3d") { rotX = 8; rotY = -12; scale = 1; apply3d(); }
    if (name !== "video") lbVideo.pause();
    else if (currentVideo) lbVideo.play().catch(() => {});
  }
  lbTabs.forEach((tab) => tab.addEventListener("click", () => setTab(tab.dataset.lbTab)));

  const pointX = (e) => e.clientX ?? e.touches?.[0]?.clientX;
  const pointY = (e) => e.clientY ?? e.touches?.[0]?.clientY;
  function onPointerDown(e) {
    dragging = true;
    stage3d.classList.add("is-dragging");
    lastX = pointX(e);
    lastY = pointY(e);
  }
  function onPointerMove(e) {
    if (!dragging) return;
    const x = pointX(e), y = pointY(e);
    if (x == null) return;
    rotY = Math.max(-40, Math.min(40, rotY + (x - lastX) * 0.35));
    rotX = Math.max(-28, Math.min(28, rotX - (y - lastY) * 0.35));
    lastX = x; lastY = y;
    apply3d();
  }
  function onPointerUp() {
    dragging = false;
    stage3d.classList.remove("is-dragging");
  }
  stage3d.addEventListener("mousedown", onPointerDown);
  window.addEventListener("mousemove", onPointerMove);
  window.addEventListener("mouseup", onPointerUp);
  stage3d.addEventListener("touchstart", onPointerDown, { passive: true });
  window.addEventListener("touchmove", onPointerMove, { passive: true });
  window.addEventListener("touchend", onPointerUp);
  stage3d.addEventListener("wheel", (e) => {
    e.preventDefault();
    scale = Math.max(0.85, Math.min(1.35, scale + (e.deltaY < 0 ? 0.06 : -0.06)));
    apply3d();
  }, { passive: false });

  document.querySelectorAll("[data-zoom]").forEach((img) => {
    img.addEventListener("click", () => {
      const src = img.currentSrc || img.src;
      lbPhoto.src = src;
      lbPhoto.alt = img.alt;
      lb3dImg.src = src;
      lb3dImg.alt = img.alt;
      const caption = img.closest("figure")?.querySelector("figcaption");
      lbCap.textContent = caption ? caption.textContent.trim().replace(/\s+/g, " ") : img.alt;

      currentVideo = img.getAttribute("data-video") || "";
      if (currentVideo) {
        lbVideo.src = currentVideo;
        lbVideo.hidden = false;
        lbVideoEmpty.hidden = true;
      } else {
        lbVideo.removeAttribute("src");
        lbVideo.load();
        lbVideo.hidden = true;
        lbVideoEmpty.hidden = false;
      }
      setTab("photo");
      dialog.showModal();
    });
  });

  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => {
    lbVideo.pause();
    lbPhoto.removeAttribute("src");
    lb3dImg.removeAttribute("src");
  });

  // ---------- Ảnh lỗi tải ----------
  document.querySelectorAll("img[data-zoom]").forEach((img) => {
    img.addEventListener("error", () => {
      img.classList.add("is-broken");
      img.alt = `${img.alt || "Ảnh"} (không tải được)`;
    }, { once: true });
  });

  // ---------- Câu hỏi ôn tập: bấm để đánh dấu đã ôn ----------
  document.querySelectorAll(".quiz").forEach((quiz) => {
    const items = [...quiz.querySelectorAll("li")];
    const out = document.createElement("span");
    out.className = "quiz-count";
    quiz.querySelector("h4").appendChild(out);
    const update = () => { out.textContent = `${quiz.querySelectorAll("li.is-done").length}/${items.length} đã ôn`; };
    items.forEach((li) => {
      li.tabIndex = 0;
      li.setAttribute("role", "checkbox");
      li.setAttribute("aria-checked", "false");
      const flip = () => {
        li.setAttribute("aria-checked", String(li.classList.toggle("is-done")));
        update();
      };
      li.addEventListener("click", flip);
      li.addEventListener("keydown", (e) => {
        if (e.key === " " || e.key === "Enter") { e.preventDefault(); flip(); }
      });
    });
    update();
  });
})();
