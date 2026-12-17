// Khung chat "Hỏi hướng dẫn viên AI" gắn vào trang triển lãm. Cần web/config.js và web/common.js trước.
(function () {
  const { api, md, esc, base } = window.DLQT;
  const SESSION_KEY = "dlqt-chat-session";
  const HISTORY_KEY = "dlqt-chat-history";

  const sessionId = (() => {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, "");
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  })();
  let history = [];
  try { history = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "[]"); } catch { history = []; }
  const saveHistory = () => sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-12)));
  // Chỉ gửi kèm các lượt hỏi đáp từ khi mở trang hoặc đổi di tích: "nằm ở đâu?" phải hiểu theo di tích đang hỏi.
  let talkFrom = history.length;

  const monuments = [...document.querySelectorAll("article.exhibit[id]")].map((el) => ({
    id: el.id,
    name: el.querySelector("h3")?.textContent.trim() || el.id,
    el,
  }));
  let context = null; // di tích đang hỏi

  const GENERAL = [
    "Vì sao Quảng Trị được gọi là “đất lửa”?",
    "Vĩ tuyến 17 chia cắt đất nước như thế nào?",
    "So sánh vai trò của bến phà Gianh và Đường Trường Sơn.",
  ];
  const ABOUT = (name) => [
    `${name} gắn với sự kiện lịch sử nào?`,
    `Vì sao ${name} được xếp hạng di tích?`,
    `Em nên chú ý điều gì khi tham quan ${name}?`,
  ];
  // Trang hành trình (di-tich.html) đặt data-chat-link-base="./" để liên kết "#mục" trỏ về trang triển lãm.
  const linkBase = document.body.dataset.chatLinkBase || "";

  // ----- Giao diện -----
  const fab = document.createElement("button");
  fab.className = "dl-chat-fab";
  fab.type = "button";
  fab.innerHTML = '<span aria-hidden="true">💬</span> Hỏi hướng dẫn viên AI';
  const box = document.createElement("div");
  box.className = "dl-chat";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Hỏi đáp với hướng dẫn viên AI");
  box.innerHTML = `
    <div class="dl-chat-head"><div style="flex:1"><strong>Hướng dẫn viên Đất lửa</strong><small>Trả lời dựa trên tài liệu triển lãm</small></div>
      <button type="button" data-act="clear" title="Cuộc trò chuyện mới" aria-label="Cuộc trò chuyện mới">↺</button>
      <button type="button" data-act="close" aria-label="Đóng">×</button></div>
    <div class="dl-chat-ctx" hidden><span></span><button type="button" data-act="noctx">Hỏi chung</button></div>
    <div class="dl-chat-log" aria-live="polite"></div>
    <div class="dl-sugg"></div>
    <form class="dl-chat-form"><label class="sr-only" for="dl-chat-input">Câu hỏi</label>
      <textarea id="dl-chat-input" rows="1" maxlength="500" placeholder="Em muốn hỏi gì về di tích?"></textarea>
      <button type="submit">Gửi</button></form>
    <p class="dl-chat-note">Câu trả lời có phần do AI soạn, có thể chưa chính xác. Hãy bấm “Đọc thêm” để đối chiếu với tài liệu. Không nhập thông tin cá nhân.</p>`;
  document.body.append(fab, box);

  const log = box.querySelector(".dl-chat-log");
  const sugg = box.querySelector(".dl-sugg");
  const ctxBar = box.querySelector(".dl-chat-ctx");
  const form = box.querySelector("form");
  const input = box.querySelector("textarea");
  const sendBtn = form.querySelector("button");

  function addMsg(role, html) {
    const div = document.createElement("div");
    div.className = `dl-msg ${role}`;
    div.innerHTML = html;
    log.append(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }
  function renderSuggestions() {
    const list = context ? (context.suggestions?.length ? context.suggestions : ABOUT(context.name)) : GENERAL;
    sugg.innerHTML = list.map((q) => `<button type="button">${esc(q)}</button>`).join("");
    sugg.hidden = false; // đã hỏi thì ẩn đi cho rộng chỗ đọc (xem ask); đổi di tích hay bắt đầu lại thì hiện gợi ý mới
  }
  // Claude trả lời qua Internet: báo đang trực tuyến và nói rõ câu hỏi được gửi đi đâu. Không hỏi được máy chủ thì giữ dòng chữ chung.
  let statusAsked = false;
  async function showStatus() {
    if (statusAsked) return;
    statusAsked = true;
    const s = await api("/api/health").catch(() => null);
    if (s?.provider !== "claude") return;
    if (s.aiState !== "error") box.querySelector(".dl-chat-head small").innerHTML = '<span class="dl-online">Trực tuyến</span> · trả lời theo tài liệu triển lãm';
    box.querySelector(".dl-chat-note").textContent = "Câu hỏi được gửi tới AI Claude của Anthropic để soạn câu trả lời, có thể chưa chính xác. Hãy bấm “Đọc thêm” để đối chiếu với tài liệu. Không nhập thông tin cá nhân.";
  }
  function setContext(m) {
    if ((m?.id ?? null) !== (context?.id ?? null)) talkFrom = history.length;
    context = m;
    ctxBar.hidden = !m;
    if (m) ctxBar.querySelector("span").textContent = `Đang hỏi về: ${m.name}`;
    renderSuggestions();
  }
  function open(m) {
    if (m !== undefined) setContext(m);
    box.hidden = false;
    fab.hidden = true;
    showStatus();
    if (!log.children.length) {
      addMsg("bot", "Chào em! Mình là hướng dẫn viên của triển lãm. Em có thể hỏi về bảy di tích, các mốc trong Niên biểu, hoặc nhờ gợi ý cách trả lời câu hỏi ôn tập.");
      for (const h of history) addMsg(h.role === "user" ? "user" : "bot", h.role === "user" ? esc(h.content) : md(h.content, { linkBase }));
    }
    input.focus();
  }
  function close() { box.hidden = true; fab.hidden = false; fab.focus(); }

  fab.addEventListener("click", () => open(context));
  box.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "close") close();
    if (act === "noctx") setContext(null);
    if (act === "clear") { history = []; talkFrom = 0; saveHistory(); log.innerHTML = ""; renderSuggestions(); open(); }
    const s = e.target.closest(".dl-sugg button");
    if (s) ask(s.textContent);
    const a = e.target.closest(".dl-msg a[href*='#']");
    if (a && window.matchMedia("(max-width:520px)").matches) close();
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
  input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(110, input.scrollHeight) + "px"; });
  form.addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });

  // Nút "Hỏi AI về di tích này" trong mỗi phòng
  for (const m of monuments) {
    const quiz = m.el.querySelector(".quiz");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dl-ask-btn";
    btn.textContent = "Hỏi AI về di tích này";
    btn.addEventListener("click", () => open(m));
    const link = document.createElement("a");
    link.className = "dl-ask-btn dl-quiz-link";
    link.href = `${base() || "."}/kiem-tra.html?ditich=${encodeURIComponent(m.id)}`;
    link.textContent = "Làm bài kiểm tra 10 câu";
    (quiz || m.el).append(btn, link);
  }

  let busy = false;
  async function ask(text) {
    const message = String(text || "").trim().slice(0, 500);
    if (!message || busy) return;
    busy = true; sendBtn.disabled = true; input.value = ""; input.style.height = "auto"; sugg.hidden = true;
    const asked = addMsg("user", esc(message));
    const out = addMsg("bot dl-typing", "");
    // Cuộn theo chữ đang hiện cho tới khi câu hỏi lên sát mép trên rồi thôi, để em đọc câu trả lời từ đầu và tự cuộn tiếp.
    let settled = false;
    const follow = () => {
      if (settled) return;
      const top = asked.offsetTop - log.offsetTop - 14;
      log.scrollTop = top;
      settled = log.scrollTop >= top - 1;
    };
    let answer = "";
    let src = null; // đoạn tài liệu máy chủ tìm được: hiện ngay trong lúc chờ AI, sau đó gập lại dưới câu trả lời
    let wait = 0;
    const quote = () => `<blockquote class="dl-src">${esc(src.text)}</blockquote>`;
    const render = () => {
      if (answer) {
        out.innerHTML = md(answer, { linkBase }) + (src ? `<details class="dl-srcbox"><summary>Đoạn tài liệu đã dùng</summary>${quote()}</details>` : "");
      } else {
        const status = wait ? `Đang chờ lượt (${wait} câu hỏi trước em)…` : src ? "Mình đang soạn câu trả lời…" : "Mình đang xem tài liệu…";
        out.innerHTML = (src ? `<small>Trong tài liệu, mục ${esc(src.title)}:</small>${quote()}` : "") + `<span class="dl-wait">${status}</span>`;
      }
      follow();
    };
    render();
    try {
      const res = await fetch(`${base()}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, sessionId, monumentId: context?.id ?? null, history: history.slice(Math.max(talkFrom, history.length - 12)) }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Chatbot chưa sẵn sàng.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) !== -1) {
          const line = buf.slice(0, i).replace(/^data: ?/, "");
          buf = buf.slice(i + 2);
          if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.error) throw new Error(ev.error);
          // Máy chủ trả lời lần lượt từng bạn: báo số câu hỏi đang xếp trước.
          if (ev.wait !== undefined) { wait = Number(ev.wait) || 0; render(); }
          if (ev.src) { src = ev.src; render(); }
          if (ev.reset) { answer = ""; src = null; }
          if (ev.t) { answer += ev.t; wait = 0; render(); }
        }
      }
      out.classList.remove("dl-typing");
      if (!answer) throw new Error("Chưa nhận được câu trả lời.");
      history.push({ role: "user", content: message }, { role: "assistant", content: answer });
      saveHistory();
    } catch (err) {
      out.remove();
      addMsg("err", esc(err.message || "Có lỗi, em thử lại nhé."));
    } finally {
      busy = false; sendBtn.disabled = false; input.focus();
    }
  }

  // Ghi nhớ di tích đang xem để gợi ý câu hỏi phù hợp
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting && box.hidden) {
          const m = monuments.find((x) => x.el === en.target);
          if (m) setContext(m);
        }
      }
    }, { threshold: 0.4 });
    monuments.forEach((m) => io.observe(m.el));
  }
  // Cho trang khác (trang hành trình di tích) mở khung chat với đúng di tích và câu hỏi gợi ý riêng.
  if (window.DLQT_CHAT_CONTEXT) setContext(window.DLQT_CHAT_CONTEXT);
  renderSuggestions();
  window.DLQT.chat = { open: (ctx) => open(ctx ?? context), setContext };
  window.dispatchEvent(new Event("dlqt:chat-ready"));
})();
