// Ảnh chứng nhận để chia sẻ lên Facebook, Zalo…
// - Trên trang Nhà sử học trẻ Quảng Trị (web/nha-su-hoc-tre.js): window.DLQT_CERT_IMAGE.make(dữ liệu) → Promise<Blob PNG>, vẽ ngay trên máy người học.
// - Máy chủ dùng chung hàm draw() này (server/cert-image.js) để vẽ ảnh cho trang chứng nhận chia sẻ lên Facebook,
//   nên ảnh tải về và ảnh Facebook hiện khi đăng liên kết giống hệt nhau.
// Khổ 1600×1000: Facebook hiện trọn ảnh ngang này trên bảng tin, không cắt.
(function () {
  const W = 1600;
  const H = 1000;
  const C = { paper: "#fffaf0", ink: "#1b1512", muted: "#6b5d55", red: "#c8202b", redDeep: "#8f1219", gold: "#f5b800", seal: "#fff8ee" };
  const SERIF = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';
  const SANS = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif';

  /** Chờ phông chữ của trang (có dấu tiếng Việt). Mất mạng thì dùng phông của máy, không chờ quá 3 giây. */
  function loadFonts(text) {
    if (!document.fonts?.load) return Promise.resolve();
    const jobs = [
      ...["800", "700"].map((w) => document.fonts.load(`${w} 60px "Barlow Condensed"`, text)),
      ...["400", "600", "700"].map((w) => document.fonts.load(`${w} 30px "Be Vietnam Pro"`, text)),
    ];
    return Promise.race([Promise.all(jobs).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  }

  // Máy chủ (server/cert-image.js) đặt fontFor để chọn đúng tệp phông theo độ đậm.
  const api = { fontFor: null };
  const setFont = (ctx, weight, size, family) => { ctx.font = `${weight} ${size}px ${api.fontFor?.(weight, family) || family}`; };
  const spacing = (ctx, px) => { if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`; };

  /** Thu nhỏ chữ cho vừa bề ngang (họ tên dài). */
  function fit(ctx, text, weight, size, family, maxW, min = 26) {
    let s = size;
    setFont(ctx, weight, s, family);
    while (s > min && ctx.measureText(text).width > maxW) setFont(ctx, weight, (s -= 2), family);
    return s;
  }

  function wrap(ctx, text, maxW) {
    const lines = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  /**
   * Danh hiệu dài thì ngắt dòng ngay trước tên di tích hoặc tên tuyến (từ viết hoa đầu tiên sau chữ đầu câu), không cắt đôi tên:
   * "HOÀN THÀNH HÀNH TRÌNH KHÁM PHÁ" / "THÀNH CỔ QUẢNG TRỊ". Không có tên riêng thì trả về cả câu.
   */
  function splitTitle(title) {
    const m = /^(\S+(?: \S+)*?) ([“"]?\p{Lu}.*)$/u.exec(title);
    return m ? [m[1], m[2]] : [title];
  }

  function star(ctx, cx, cy, r, color) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.42 : r;
      ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  /** Con dấu tròn đỏ, nghiêng nhẹ như dấu đóng tay, giống dấu ấn trên trang. */
  function seal(ctx, cx, cy, r, label) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.14);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = C.seal;
    ctx.fill();
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r - 10, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = C.red;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = Math.round(r * 0.42);
    let lines;
    do {
      setFont(ctx, 800, size, SERIF);
      lines = wrap(ctx, label.toUpperCase(), r * 1.5);
      size -= 2;
    } while ((lines.length > 3 || lines.some((l) => ctx.measureText(l).width > r * 1.55)) && size > 12);
    const lh = size * 1.1;
    lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh));
    ctx.restore();
  }

  /**
   * Vẽ chứng nhận vào ô W×H bắt đầu từ góc trên trái của ctx.
   * d: { kicker, name, who, label, title, seals: [tên ngắn], meta, footer }
   * Ghi đơn giản: CHỨNG NHẬN · họ tên · lớp, trường · "Đã đạt danh hiệu" (label) · danh hiệu (title) · con dấu các di tích · ngày.
   */
  function draw(ctx, d) {
    const cx = W / 2;
    const maxW = 1240;

    // Giấy, quầng vàng nhạt ở giữa, viền vàng và chỉ đỏ như chứng nhận trên trang
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(cx, H * 0.45, 50, cx, H * 0.45, W * 0.6);
    glow.addColorStop(0, "rgba(245, 184, 0, .10)");
    glow.addColorStop(1, "rgba(245, 184, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = 18;
    ctx.strokeRect(22, 22, W - 44, H - 44);
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 3;
    ctx.strokeRect(50, 50, W - 100, H - 100);
    for (const [x, y] of [[92, 92], [W - 92, 92], [92, H - 92], [W - 92, H - 92]]) star(ctx, x, y, 22, C.gold);

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";

    ctx.fillStyle = C.red;
    setFont(ctx, 700, 26, SANS);
    spacing(ctx, 7);
    ctx.fillText(d.kicker.toUpperCase(), cx, 125);

    setFont(ctx, 800, 108, SERIF);
    spacing(ctx, 14);
    ctx.fillText("CHỨNG NHẬN", cx, 230);
    spacing(ctx, 0);

    // Họ tên trên dòng kẻ chấm, rồi lớp, trường
    ctx.fillStyle = C.ink;
    fit(ctx, d.name, 800, 104, SERIF, maxW, 40);
    ctx.fillText(d.name, cx, 352);
    ctx.strokeStyle = "rgba(70, 58, 52, .55)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(cx - 460, 376);
    ctx.lineTo(cx + 460, 376);
    ctx.stroke();
    ctx.setLineDash([]);

    let y = 376;
    if (d.who) {
      fit(ctx, d.who, 600, 36, SANS, maxW);
      ctx.fillText(d.who, cx, (y += 56));
    }

    // "Đã đạt danh hiệu" và danh hiệu, tối đa hai dòng (dài thì chữ nhỏ lại)
    ctx.fillStyle = C.muted;
    setFont(ctx, 400, 30, SANS);
    ctx.fillText(d.label || "Đã đạt danh hiệu", cx, (y += 68));
    const parts = splitTitle(d.title).map((s) => s.toUpperCase());
    const title = parts.join(" ");
    const fits = (s) => ctx.measureText(s).width <= maxW;
    let size = 62;
    let lines;
    for (;;) {
      setFont(ctx, 800, size, SERIF);
      lines = fits(title) ? [title] : parts.length === 2 && parts.every(fits) ? parts : wrap(ctx, title, maxW);
      if (lines.length <= 2 || size <= 36) break;
      size -= 2;
    }
    ctx.fillStyle = C.redDeep;
    spacing(ctx, 1);
    for (const l of lines) ctx.fillText(l, cx, (y += Math.round(size * 1.15)));
    spacing(ctx, 0);

    // Hàng con dấu các di tích: nằm gọn giữa danh hiệu và dòng ngày (danh hiệu dài thì dấu nhỏ lại)
    const metaY = H - 110;
    const n = d.seals.length;
    const top = y + 30;
    const bottom = metaY - 48;
    const r = Math.max(40, Math.min(n === 1 ? 74 : n <= 4 ? 66 : 60, (bottom - top) / 2));
    const gap = r * 2 + 34;
    const sy = Math.min(Math.max(top + r, 760), bottom - r);
    d.seals.forEach((label, i) => seal(ctx, cx + (i - (n - 1) / 2) * gap, sy, r, label));

    ctx.fillStyle = C.ink;
    fit(ctx, d.meta, 600, 28, SANS, maxW);
    ctx.fillText(d.meta, cx, metaY);
    if (d.footer) {
      ctx.fillStyle = C.muted;
      fit(ctx, d.footer, 400, 22, SANS, maxW);
      ctx.fillText(d.footer, cx, H - 64);
    }
  }

  async function make(d) {
    await loadFonts([d.kicker, d.name, d.who, d.label, d.title, d.meta, d.footer, ...d.seals].join(" "));
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    draw(canvas.getContext("2d"), d);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Trình duyệt không tạo được ảnh."))), "image/png"));
  }

  window.DLQT_CERT_IMAGE = Object.assign(api, { make, draw, splitTitle, width: W, height: H });
})();
