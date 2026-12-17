// Hai nút ở góc phải phía dưới: lên đầu trang và xuống cuối trang.
// Nút chỉ hiện khi trang đủ dài để cuộn; trang có nút hướng dẫn viên AI thì xếp phía trên nút đó.
(function () {
  if (document.querySelector(".dl-scroll")) return;

  const css = `
.dl-scroll{position:fixed;right:20px;bottom:20px;z-index:1100;display:flex;flex-direction:column;gap:8px;pointer-events:none}
body:has(.dl-chat-fab:not([hidden])) .dl-scroll{bottom:80px}
.dl-scroll button{width:44px;height:44px;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:var(--night,#17100e);color:#fff;box-shadow:0 8px 22px rgba(0,0,0,.28);cursor:pointer;pointer-events:auto;opacity:1;transform:none;transition:opacity .2s,transform .2s,background .2s,visibility .2s}
.dl-scroll button:hover{background:var(--red,#c8202b)}
.dl-scroll button:focus-visible{outline:3px solid var(--gold-2,#f5b800);outline-offset:2px}
.dl-scroll button.is-off{opacity:0;visibility:hidden;transform:translateY(6px);pointer-events:none}
.dl-scroll svg{width:22px;height:22px}
@media (max-width:600px){.dl-scroll{right:12px}.dl-scroll button{width:40px;height:40px}}
@media (prefers-reduced-motion:reduce){.dl-scroll button{transition:none}}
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

  const EDGE = 300; // cách đầu hoặc cuối trang hơn chừng này mới hiện nút
  let queued = false;
  function update() {
    queued = false;
    const y = window.scrollY;
    const left = root.scrollHeight - y - window.innerHeight;
    for (const [btn, show] of [[up, y > EDGE], [down, left > EDGE]]) {
      if (!show && btn === document.activeElement) btn.blur();
      btn.classList.toggle("is-off", !show);
    }
  }
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule);
  // Nội dung nạp sau (bản đồ, danh sách di tích, kết quả bài kiểm tra) làm trang dài ra
  if ("ResizeObserver" in window) new ResizeObserver(schedule).observe(document.body);
  update();
})();
