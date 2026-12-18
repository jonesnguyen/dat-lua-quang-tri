// Hai nút ở góc phải phía dưới: lên đầu trang và xuống cuối trang.
// Nút chỉ hiện khi trang đủ dài để cuộn; trang có nút hướng dẫn viên AI (web/chat.js) thì xếp phía trên nút đó.
// Nút nổi không che trang: đang cuộn thì hiện; dừng cuộn 2 giây mà nút nằm đè lên chữ, nút bấm, ô nhập của trang
// thì tạm ẩn, kể cả nút hướng dẫn viên AI; đang gõ vào ô nhập thì ẩn hết. Cuộn tiếp là hiện lại; nút nằm ở chỗ trống thì vẫn hiện.
(function () {
  if (document.querySelector(".dl-scroll")) return;

  const css = `
.dl-scroll{position:fixed;right:20px;bottom:20px;z-index:1100;display:flex;flex-direction:column;gap:8px;pointer-events:none}
body:has(.dl-chat-fab:not([hidden])) .dl-scroll{bottom:80px}
.dl-scroll button{width:44px;height:44px;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:var(--night,#17100e);color:#fff;box-shadow:0 8px 22px rgba(0,0,0,.28);cursor:pointer;pointer-events:auto;opacity:1;transform:none;transition:opacity .2s,transform .2s,background .2s,visibility .2s}
.dl-scroll button:hover{background:var(--red,#c8202b)}
.dl-scroll button:focus-visible{outline:3px solid var(--gold-2,#f5b800);outline-offset:2px}
.dl-scroll button.is-off{opacity:0;visibility:hidden;transform:translateY(6px);pointer-events:none}
.dl-chat-fab{transition:opacity .2s,background .2s}
.dl-scroll button.is-resting,.dl-chat-fab.is-resting{opacity:0;pointer-events:none}
.dl-scroll button.is-resting:focus-visible,.dl-chat-fab.is-resting:focus-visible{opacity:1;pointer-events:auto}
.dl-scroll svg{width:22px;height:22px}
@media (max-width:600px){.dl-scroll{right:12px}.dl-scroll button{width:40px;height:40px}}
@media (prefers-reduced-motion:reduce){.dl-scroll button,.dl-chat-fab{transition:none}}
@media print{.dl-scroll{display:none}}`;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);

  const arrow = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const wrap = document.createElement("div");
  wrap.className = "dl-scroll";
  wrap.innerHTML = `
    <button type="button" data-to="top" class="is-off" aria-label="Lên đầu trang" title="Lên đầu trang">${arrow("M12 19V5M5 12l7-7 7 7")}</button>
    <button type="button" data-to="bottom" class="is-off" aria-label="Xuống cuối trang" title="Xuống cuối trang">${arrow("M12 5v14M5 12l7 7 7-7")}</button>`;
  const [up, down] = wrap.querySelectorAll("button");
  document.body.append(wrap);

  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const root = document.scrollingElement || document.documentElement;
  // "instant" chứ không "auto": style.css đặt scroll-behavior: smooth cho cả trang
  const go = (top) => window.scrollTo({ top, behavior: reduce.matches ? "instant" : "smooth" });
  // Ảnh, bản đồ nạp trong lúc cuộn làm trang dài thêm: cuộn xong mà chưa chạm đáy thì cuộn tiếp
  // Người dùng tự cuộn, bấm phím hay chạm màn hình thì thôi, không giành lại thanh cuộn
  let touched = 0;
  for (const ev of ["wheel", "touchstart", "keydown"]) addEventListener(ev, () => { touched = Date.now(); }, { passive: true });
  function toEnd(tries) {
    const start = Date.now();
    go(root.scrollHeight);
    if (tries <= 0) return;
    let done = false;
    const again = () => {
      if (done) return;
      done = true;
      removeEventListener("scrollend", again);
      if (touched < start && root.scrollHeight - window.scrollY - window.innerHeight > 2) toEnd(tries - 1);
    };
    addEventListener("scrollend", again);
    setTimeout(again, reduce.matches ? 300 : 2500);
  }
  up.addEventListener("click", () => go(0));
  down.addEventListener("click", () => toEnd(3));

  // Nút nổi có nằm đè lên nút bấm, liên kết, ô nhập hay chữ của trang không: xem thứ nằm ngay dưới nút (cứ 6 px một điểm),
  // rồi xem từng nút bấm, dòng chữ bên trong có chạm hình nút nổi không, kể cả chỉ chạm mép.
  const FLOATING = ".dl-scroll, .dl-chat-fab, .dl-chat";
  const INTERACTIVE = 'a[href], button, input, select, textarea, summary, label, audio[controls], video[controls], [role="button"], [tabindex]:not([tabindex="-1"])';
  const range = document.createRange();
  function touches(r, q, round) {
    if (q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom) return false;
    if (!round) return true;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = cx - Math.max(q.left, Math.min(cx, q.right));
    const dy = cy - Math.max(q.top, Math.min(cy, q.bottom));
    return dx * dx + dy * dy < (r.width / 2) ** 2;
  }
  // Trong el, kể cả thẻ con, có nút bấm, liên kết, ô nhập hay dòng chữ nào chạm hình nút không; bỏ qua nhánh nằm ngoài nút.
  function contentTouches(el, r, round, depth) {
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!node.data.trim()) continue;
        range.selectNodeContents(node);
        for (const q of range.getClientRects()) if (touches(r, q, round)) return true;
      } else if (node.nodeType === Node.ELEMENT_NODE && depth < 12 && !node.closest(FLOATING)) {
        const b = node.getBoundingClientRect();
        if (b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom) continue;
        if (node.matches(INTERACTIVE)) {
          if (touches(r, b, round)) return true;
        } else if (contentTouches(node, r, round, depth + 1)) return true;
      }
    }
    return false;
  }
  function covers(r) {
    if (!r.width || !r.height) return false;
    const round = Math.abs(r.width - r.height) < 2;
    const cols = Math.ceil(r.width / 6);
    const rows = Math.ceil(r.height / 6);
    const seen = new Set();
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = r.left + (r.width * (i + 0.5)) / cols;
        const y = r.top + (r.height * (j + 0.5)) / rows;
        // nút tròn: bỏ các điểm nằm ở góc, ngoài hình tròn
        if (round && (x - r.left - r.width / 2) ** 2 + (y - r.top - r.height / 2) ** 2 > (r.width / 2) ** 2) continue;
        const under = document.elementsFromPoint(x, y).find((el) => !el.closest(FLOATING));
        if (!under || seen.has(under)) continue;
        seen.add(under);
        if (under.closest(INTERACTIVE) || contentTouches(under, r, round, 0)) return true;
      }
    }
    return false;
  }
  // Chỗ của nút cuộn trang khi hiện (lúc ẩn nút dịch xuống một chút)
  const spot = (btn) => {
    const w = wrap.getBoundingClientRect();
    return { left: w.left + btn.offsetLeft, top: w.top + btn.offsetTop, width: btn.offsetWidth, height: btn.offsetHeight };
  };
  // Đang trỏ chuột hay chọn bằng bàn phím thì không ẩn
  const held = (el) => el === document.activeElement || el.matches(":hover");
  // Đang gõ vào ô nhập của trang (trên điện thoại bàn phím ảo chiếm nửa màn hình): ẩn hết nút nổi
  const NOT_TYPED = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image"]);
  const typing = () => {
    const el = document.activeElement;
    if (!el || el.closest?.(FLOATING)) return false;
    return el.tagName === "TEXTAREA" || el.isContentEditable || (el.tagName === "INPUT" && !NOT_TYPED.has(el.type));
  };

  const EDGE = 300; // cách đầu hoặc cuối trang hơn chừng này mới hiện nút
  const REST = 2000; // dừng cuộn chừng này (mili giây) mà nút đè lên trang thì ẩn
  let resting = true; // mới mở trang: nút nào đè lên trang thì ẩn ngay, cuộn mới hiện
  let restTimer = 0;
  let queued = false;
  function update() {
    queued = false;
    const y = window.scrollY;
    const left = root.scrollHeight - y - window.innerHeight;
    const busy = typing();
    for (const [btn, show] of [[up, y > EDGE], [down, left > EDGE]]) {
      if (!show && btn === document.activeElement) btn.blur();
      btn.classList.toggle("is-off", !show);
      btn.classList.toggle("is-resting", show && !held(btn) && (busy || (resting && covers(spot(btn)))));
    }
    // Nút hướng dẫn viên AI (web/chat.js). Trang không cuộn được thì nút luôn hiện, vì không có cách nào gọi nó hiện lại.
    const fab = document.querySelector(".dl-chat-fab");
    if (fab) {
      const canScroll = root.scrollHeight - window.innerHeight > EDGE;
      fab.classList.toggle("is-resting", !held(fab) && (busy || (resting && canScroll && covers(fab.getBoundingClientRect()))));
    }
  }
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  function moved() {
    resting = false;
    clearTimeout(restTimer);
    restTimer = setTimeout(() => { resting = true; schedule(); }, REST);
    schedule();
  }
  addEventListener("scroll", moved, { passive: true });
  // Đổi cỡ màn hình (xoay máy, bàn phím ảo hiện lên) thì chỉ xem lại, không hiện nút: kẻo nút che ô đang gõ
  addEventListener("resize", schedule);
  // Nội dung nạp sau (bản đồ, danh sách di tích, kết quả bài kiểm tra) làm trang dài ra, hay bấm nút làm trang đổi:
  // xem lại nút có đè lên gì không.
  if ("ResizeObserver" in window) new ResizeObserver(schedule).observe(document.body);
  addEventListener("click", () => setTimeout(schedule, 400), true);
  addEventListener("focusin", schedule);
  addEventListener("focusout", schedule);
  addEventListener("pointerout", (e) => { if (e.target.closest?.(".dl-scroll, .dl-chat-fab")) schedule(); });
  addEventListener("load", schedule);
  document.fonts?.ready.then(schedule); // phông chữ tải xong thì chữ dịch chỗ
  addEventListener("dlqt:chat-ready", schedule);
  update();
})();
