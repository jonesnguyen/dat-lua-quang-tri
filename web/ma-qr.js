// Trang in mã QR đặt tại di tích (ma-qr.html). Mỗi mã mở di-tich.html?id=<id>&qr=1 để ghi nhận đã đến tận nơi.
// Mã QR tạo ngay trên trình duyệt bằng thư viện qrcode-generator (MIT) lưu trong assets/vendor/.
(function () {
  const J = window.DLQT_JOURNEY;
  const input = document.getElementById("qr-base");
  const grid = document.querySelector("[data-qr-grid]");
  const warn = document.querySelector("[data-qr-warn]");
  const KEY = "dlqt-qr-base";
  let sites = [];

  /** Chuẩn hóa thành thư mục gốc của trang, ví dụ https://ten-trang.onrender.com/ */
  function normalize(value) {
    try {
      const u = new URL(String(value).trim());
      if (u.protocol !== "https:" && u.protocol !== "http:") return null;
      u.pathname = u.pathname.replace(/[^/]*$/, "");
      u.search = "";
      u.hash = "";
      return u.href;
    } catch {
      return null;
    }
  }
  const isLocal = (base) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(base);

  function render() {
    const base = normalize(input.value);
    input.setAttribute("aria-invalid", String(!base));
    if (!base) {
      warn.hidden = true;
      grid.innerHTML = '<p class="jr-qr-warn">Địa chỉ chưa hợp lệ. Hãy nhập dạng https://ten-trang/…</p>';
      return;
    }
    warn.hidden = !isLocal(base);
    grid.innerHTML = sites.map((s) => {
      const url = `${base}di-tich.html?id=${encodeURIComponent(s.id)}&qr=1`;
      const qr = window.qrcode(0, "M");
      qr.addData(url);
      qr.make();
      const svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: { text: `Mã QR mở hành trình ${s.name}`, id: `qr-alt-${s.id}` } });
      return `<figure class="jr-qr-card">
        <div class="jr-qr-svg">${svg}</div>
        <figcaption><small>Nhà sử học trẻ Quảng Trị</small><strong>${J.esc(s.name)}</strong><span>Quét để mở Hành trình khám phá lịch sử và ghi nhận bạn đã đến đây</span><code>${J.esc(url)}</code></figcaption>
      </figure>`;
    }).join("");
  }

  input.value = normalize(localStorage.getItem(KEY) || "") || normalize(location.href) || "";
  input.addEventListener("input", () => {
    const base = normalize(input.value);
    if (base) localStorage.setItem(KEY, base);
    render();
  });
  document.querySelector("[data-print]").addEventListener("click", () => window.print());

  J.index().then((idx) => { sites = idx.sites; render(); })
    .catch((err) => { grid.innerHTML = `<p class="jr-qr-warn">${J.esc(err.message)}</p>`; });
})();
