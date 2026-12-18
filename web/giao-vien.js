(function () {
  const { api: rawApi, esc, md } = window.DLQT;
  const $ = (s, el = document) => el.querySelector(s);
  const TOKEN_KEY = "dlqt-teacher";
  let token = sessionStorage.getItem(TOKEN_KEY) || "";
  let monuments = [];
  const tab = $("#tab");

  const api = (path, opts = {}) => rawApi("/api/teacher" + path, { ...opts, token }).catch((e) => {
    if (e.status === 401) { logout(); }
    throw e;
  });
  const showErr = (msg) => { $("#app-error").textContent = msg || ""; $("#app-error").classList.toggle("hidden", !msg); };
  const fmt = (d) => (d ? new Date(d).toLocaleString("vi-VN") : "");
  const mName = (id) => monuments.find((m) => m.id === id)?.name || "Tổng hợp";

  function logout() {
    token = ""; sessionStorage.removeItem(TOKEN_KEY);
    $("#app").classList.add("hidden"); $("#login").classList.remove("hidden"); $("#logout").classList.add("hidden");
  }
  $("#logout").addEventListener("click", (e) => { e.preventDefault(); logout(); });

  $("#login").addEventListener("submit", async (e) => {
    e.preventDefault();
    token = $("#pw").value;
    try { await rawApi("/api/teacher/overview", { token }); sessionStorage.setItem(TOKEN_KEY, token); start(); }
    catch (err) { $("#login-error").textContent = err.message; $("#login-error").classList.remove("hidden"); }
  });

  async function start() {
    $("#login").classList.add("hidden"); $("#app").classList.remove("hidden"); $("#logout").classList.remove("hidden");
    const d = await rawApi("/api/monuments");
    monuments = d.monuments;
    open("overview");
  }

  document.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) open(b.dataset.tab);
  });
  function open(name) {
    document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
    showErr("");
    tab.innerHTML = '<p class="muted">Đang tải…</p>';
    ({ overview, attempts, questions, board, certs, chats })[name]().catch((e) => showErr(e.message));
  }

  // ---------- Tổng quan ----------
  /** Nguồn AI đang dùng và tình trạng của nó. */
  function aiLine(o) {
    if (o.aiProvider === "claude") {
      const { problem, today, dailyLimit } = o.claude;
      const link = { ready: "đã kết nối", error: `đang lỗi: ${problem}. Chatbot tạm trả lời bằng câu soạn sẵn và trích tài liệu` }[o.aiState] || "đang thử kết nối";
      return esc(`Claude (${o.model}) · ${link} · hôm nay đã trả lời ${today}${dailyLimit > 0 ? `/${dailyLimit}` : ""} câu`);
    }
    if (o.aiProvider === "local") {
      const state = { ready: o.aiDevice, loading: "đang nạp mô hình", error: "lỗi nạp mô hình, xem nhật ký máy chủ", idle: "chưa nạp" }[o.aiState] || o.aiState;
      return esc(`${o.model} · chạy trên máy chủ này, không gọi API bên ngoài (${state})`);
    }
    return o.aiProvider === "basic"
      ? "chưa có: chatbot chỉ dùng câu trả lời soạn sẵn và trích tài liệu. Điền ANTHROPIC_API_KEY trong .env để dùng Claude, hoặc tải mô hình chạy trên máy chủ: npm run ai:model"
      : "đã tắt";
  }

  async function overview() {
    const o = await api("/overview");
    tab.innerHTML = `
      <div class="row">
        <div class="card"><div class="muted">Trắc nghiệm đã duyệt</div><div class="score"><span class="big" style="font-size:44px">${o.mcq_approved}</span></div><div class="muted">${o.mcq_draft} câu nháp chờ duyệt</div></div>
        <div class="card"><div class="muted">Lượt làm bài</div><div class="score"><span class="big" style="font-size:44px">${o.attempts}</span></div></div>
        <div class="card"><div class="muted">Câu hỏi chatbot</div><div class="score"><span class="big" style="font-size:44px">${o.chats}</span></div><div class="muted">${o.chat_sessions} phiên</div></div>
      </div>
      <div class="card">AI: <strong>${aiLine(o)}</strong>
        ${o.claudeKeyUnused ? "<p>Đã có khóa Claude API nhưng AI_PROVIDER trong .env chọn nguồn khác nên chưa dùng. Muốn dùng Claude: đặt AI_PROVIDER=claude rồi khởi động lại máy chủ.</p>" : ""}
        <p class="muted">Sau khi sửa nội dung index.html, thêm tài liệu vào thư mục knowledge/ hoặc thêm câu vào db/cau-hoi-kiem-tra/, bấm nút dưới để chatbot và bài kiểm tra dùng nội dung mới.</p>
        <button class="btn small ghost" id="reload">Nạp lại nội dung trang</button> <span id="reload-msg" class="muted"></span></div>`;
    $("#reload").onclick = async () => {
      const r = await api("/reload", { method: "POST" });
      $("#reload-msg").textContent = `Đã nạp ${r.knowledgeChars.toLocaleString("vi-VN")} ký tự, ${r.bank} câu của bài kiểm tra (${r.bankAdded} câu mới)${r.drafts ? `, ${r.drafts} câu nháp mới từ Hành trình khám phá lịch sử, chờ duyệt ở Ngân hàng câu hỏi` : ""}.`;
    };
  }

  // ---------- Kết quả ----------
  async function attempts(mon = "") {
    const { attempts: list } = await api(`/attempts?monument=${encodeURIComponent(mon)}`);
    tab.innerHTML = `
      <div class="card"><label for="a-mon">Lọc theo di tích</label><select id="a-mon"><option value="">Tất cả</option>${monuments.map((m) => `<option value="${esc(m.id)}" ${m.id === mon ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>
        <p><button class="btn small ghost" id="csv">Tải bảng điểm CSV</button></p></div>
      <table class="list"><thead><tr><th>Thời gian</th><th>Di tích</th><th>Số câu đúng</th><th>Điểm/10</th><th></th></tr></thead>
      <tbody>${list.map((a) => `<tr><td>${fmt(a.submitted_at)}</td><td>${esc(a.monument_name || "Tổng hợp")}</td>
        <td>${a.mcq_correct}/${a.mcq_total}</td>
        <td><strong>${a.score10 ?? "…"}</strong></td><td><button class="btn small ghost" data-open="${a.id}">Xem</button></td></tr>`).join("") || '<tr><td colspan="5" class="muted">Chưa có bài nộp.</td></tr>'}</tbody></table>
      <div id="detail"></div>`;
    $("#a-mon").onchange = (e) => attempts(e.target.value).catch((er) => showErr(er.message));
    $("#csv").onclick = () => {
      const rows = [["thoi_gian", "di_tich", "so_cau_dung", "so_cau", "diem_10"],
        ...list.map((a) => [fmt(a.submitted_at), a.monument_name || "Tổng hợp", a.mcq_correct, a.mcq_total, a.score10 ?? ""])];
      const csv = "\ufeff" + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      link.download = `bang-diem-${mon || "tat-ca"}.csv`;
      link.click();
    };
    tab.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => attemptDetail(b.dataset.open)));
  }

  async function attemptDetail(id) {
    const r = await api(`/attempts/${id}`);
    const box = $("#detail");
    box.innerHTML = `<h2>Bài làm · ${esc(r.monumentName || "Tổng hợp")} — ${r.score.score10 ?? "…"}/10</h2>` +
      r.questions.map((q, i) => `<div class="card"><div class="q-num">Câu ${i + 1} ${q.is_correct ? '<span class="badge ok">Đúng</span>' : '<span class="badge no">Sai</span>'}</div><p class="q-text">${esc(q.prompt)}</p>
            <p class="muted">Chọn: ${q.choice_index == null ? "(bỏ trống)" : esc(q.choices[q.choice_index])} · Đáp án: ${esc(q.choices[q.answer_index])}</p></div>`).join("");
    box.scrollIntoView({ behavior: "smooth" });
  }

  // ---------- Câu hỏi ----------
  async function questions(filter = { status: "draft", monument: "" }) {
    const qs = new URLSearchParams({ ...filter, kind: "mcq" }).toString();
    const { questions: list } = await api(`/questions?${qs}`);
    const opt = (v, cur, label) => `<option value="${v}" ${v === cur ? "selected" : ""}>${label}</option>`;
    tab.innerHTML = `
      <div class="card"><div class="row">
        <div><label for="f-status">Trạng thái</label><select id="f-status">${opt("draft", filter.status, "Nháp chờ duyệt")}${opt("approved", filter.status, "Đã duyệt")}${opt("archived", filter.status, "Đã ẩn")}${opt("", filter.status, "Tất cả")}</select></div>
        <div><label for="f-mon">Di tích</label><select id="f-mon">${opt("", filter.monument, "Tất cả")}${monuments.map((m) => opt(m.id, filter.monument, esc(m.name))).join("")}</select></div>
      </div></div>
      <div class="card"><strong>AI soạn nháp câu trắc nghiệm</strong>
        <p class="muted">AI chỉ dùng nội dung trang. Câu nháp chưa xuất hiện trong bài kiểm tra cho đến khi thầy cô duyệt.</p>
        <div class="row" style="align-items:end"><div><label for="d-mon">Di tích</label><select id="d-mon">${monuments.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join("")}</select></div>
          <div><label for="d-count">Số câu</label><input id="d-count" type="number" min="1" max="10" value="5"></div>
          <div><button class="btn" id="d-go">Soạn nháp</button></div></div><p class="muted" id="d-msg"></p></div>
      <p><button class="btn ghost small" id="add">+ Thêm câu hỏi thủ công</button></p>
      <div id="editor"></div>
      <h2>${list.length} câu hỏi</h2>
      ${list.map((q) => `<div class="card" data-id="${q.id}">
        <div class="q-num">${esc(q.monument_name || "Chung")} · ${{ draft: "Nháp", approved: "Đã duyệt", archived: "Đã ẩn" }[q.status]} · nguồn: ${{ site: "trang web", ai: "AI soạn", teacher: "giáo viên" }[q.source]}</div>
        <p class="q-text">${esc(q.prompt)}</p>
        ${q.choices.map((c, j) => `<div class="choice ${j === q.answer_index ? "correct" : ""}">${"ABCDEF"[j]}. ${esc(c)}</div>`).join("")}
        ${q.explanation ? `<div class="explain">${md(q.explanation)}</div>` : ""}
        <p>${q.status !== "approved" ? `<button class="btn small" data-st="approved">Duyệt</button>` : ""}
           ${q.status !== "archived" ? `<button class="btn small ghost" data-st="archived">Ẩn</button>` : ""}
           <button class="btn small ghost" data-edit>Sửa</button></p></div>`).join("")}`;
    const refilter = () => questions({ status: $("#f-status").value, monument: $("#f-mon").value }).catch((e) => showErr(e.message));
    ["#f-status", "#f-mon"].forEach((s) => ($(s).onchange = refilter));
    $("#d-go").onclick = async () => {
      $("#d-go").disabled = true; $("#d-msg").textContent = "AI đang soạn, khoảng 20–60 giây (AI ngoại tuyến: 1–3 phút cho 5 câu)…";
      try {
        const r = await api("/questions/draft", { method: "POST", body: { monumentId: $("#d-mon").value, count: Number($("#d-count").value) || 5 } });
        $("#d-msg").textContent = `Đã thêm ${r.questions.length} câu nháp.`;
        await questions({ status: "draft", monument: $("#d-mon").value });
      } catch (e) { $("#d-msg").textContent = e.message; } finally { const b = $("#d-go"); if (b) b.disabled = false; }
    };
    $("#add").onclick = () => editor(null, refilter);
    tab.querySelectorAll("[data-id]").forEach((card) => {
      const q = list.find((x) => x.id === Number(card.dataset.id));
      card.querySelectorAll("[data-st]").forEach((b) => (b.onclick = async () => {
        try { await api(`/questions/${q.id}/status`, { method: "PATCH", body: { status: b.dataset.st } }); card.remove(); } catch (e) { showErr(e.message); }
      }));
      card.querySelector("[data-edit]").onclick = () => editor(q, refilter);
    });
  }

  function editor(q, done) {
    const box = $("#editor");
    const ch = q?.choices || ["", "", "", ""];
    box.innerHTML = `<form class="card" id="qform"><h2 style="margin-top:0">${q ? "Sửa câu hỏi" : "Câu hỏi mới"}</h2>
      <div class="row"><div><label for="e-mon">Di tích</label><select id="e-mon"><option value="">Chung</option>${monuments.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join("")}</select></div>
        <div><label for="e-st">Trạng thái</label><select id="e-st"><option value="approved">Đã duyệt</option><option value="draft">Nháp</option><option value="archived">Ẩn</option></select></div></div>
      <label for="e-prompt">Câu hỏi</label><textarea id="e-prompt" required>${esc(q?.prompt || "")}</textarea>
      ${ch.map((c, j) => `<label class="choice"><input type="radio" name="e-ans" value="${j}" ${q?.answer_index === j ? "checked" : ""}> <input type="text" class="e-choice" value="${esc(c)}" placeholder="Lựa chọn ${"ABCD"[j]}"></label>`).join("")}
      <p class="muted">Đánh dấu ô tròn ở đáp án đúng.</p>
      <label for="e-exp">Giải thích</label><textarea id="e-exp">${esc(q?.explanation || "")}</textarea>
      <p><button class="btn" type="submit">Lưu</button> <button class="btn ghost" type="button" id="e-cancel">Hủy</button></p></form>`;
    $("#e-mon").value = q?.monument_id || "";
    $("#e-st").value = q?.status || "approved";
    $("#e-cancel").onclick = () => (box.innerHTML = "");
    $("#qform").onsubmit = async (e) => {
      e.preventDefault();
      const choices = [...box.querySelectorAll(".e-choice")].map((i) => i.value.trim()).filter(Boolean);
      const ans = box.querySelector("input[name=e-ans]:checked");
      const body = {
        kind: "mcq", monumentId: $("#e-mon").value || null, status: $("#e-st").value, prompt: $("#e-prompt").value,
        choices, answerIndex: ans ? Number(ans.value) : null, explanation: $("#e-exp").value,
      };
      try {
        await api(q ? `/questions/${q.id}` : "/questions", { method: q ? "PUT" : "POST", body });
        box.innerHTML = ""; done();
      } catch (er) { showErr(er.message); }
    };
    box.scrollIntoView({ behavior: "smooth" });
  }

  // ---------- Bảng vàng tuổi trẻ Quảng Trị ----------
  async function board() {
    const { entries } = await api("/bang-vang");
    const badge = (stars) => window.DLQT_JOURNEY?.badge(stars).name ?? `${stars} sao`; // web/journey-store.js
    const took = (s) => (s > 0 ? window.DLQT_JOURNEY?.duration(s) ?? `${s} giây` : "");
    // Hạng như trên Bảng vàng công khai: máy chủ đã xếp sẵn; tên đang ẩn hay chưa có điểm thì không hiện trên bảng, không tính hạng.
    let shown = 0;
    const rank = entries.map((e) => (!e.hidden && e.points > 0 ? ++shown : null));
    tab.innerHTML = `<p class="muted">Học sinh tự ghi họ tên, lớp, trường; điểm, sao, số dấu ấn và thời gian làm bài Hành trình khám phá lịch sử do máy học sinh tự gửi lên,
        nên chỉ để khích lệ, không dùng chấm điểm. Xếp theo điểm; bằng điểm thì ai làm bài nhanh hơn đứng trên. Tên có từ tục tự bị ẩn chờ thầy cô xem.
        <strong>Ẩn</strong>: không hiện trên bảng, máy học sinh vẫn gửi điểm, bấm "Hiện lại" là hiện.
        <strong>Gỡ</strong>: xóa họ tên, lớp, trường và điểm khỏi máy chủ; học sinh muốn lên bảng lại thì phải tự ghi tên.</p>
      <p><button class="btn small ghost" id="bv-csv"${entries.length ? "" : " disabled"}>Tải danh sách CSV</button> <span class="muted">${entries.length} học sinh</span></p>
      <table class="list"><thead><tr><th>Hạng</th><th>Họ và tên</th><th>Lớp</th><th>Trường</th><th>Điểm</th><th>Huy hiệu</th><th>Dấu ấn</th><th>Thời gian làm bài</th><th>Đạt lúc</th><th></th></tr></thead><tbody>
      ${entries.map((e, i) => `<tr><td>${rank[i] ?? '<span class="muted">—</span>'}</td><td>${esc(e.name)}</td><td>${esc(e.class_name)}</td><td>${esc(e.school)}</td><td><strong>${e.points}</strong></td>
        <td>${esc(badge(e.stars))} <span class="muted">(${e.stars} sao)</span></td><td>${e.stamps}</td><td>${took(e.seconds) || '<span class="muted">—</span>'}</td><td>${fmt(e.updated_at)}</td>
        <td>${e.hidden ? '<span class="badge wait">đang ẩn</span> ' : ""}<button class="btn small ghost" data-hide="${i}">${e.hidden ? "Hiện lại" : "Ẩn"}</button> <button class="btn small ghost" data-del="${i}">Gỡ</button></td></tr>`).join("") || '<tr><td colspan="10" class="muted">Chưa có học sinh nào ghi tên lên Bảng vàng.</td></tr>'}</tbody></table>`;
    const run = async (fn) => { try { await fn(); await board(); } catch (er) { showErr(er.message); } };
    tab.querySelectorAll("[data-hide]").forEach((b) => (b.onclick = () => {
      const e = entries[b.dataset.hide];
      run(() => api(`/bang-vang/${e.id}`, { method: "PATCH", body: { hidden: !e.hidden } }));
    }));
    tab.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
      const e = entries[b.dataset.del];
      if (window.confirm(`Gỡ ${e.name} (${e.class_name}, ${e.school}) khỏi Bảng vàng? Họ tên và điểm sẽ bị xóa khỏi máy chủ.`)) run(() => api(`/bang-vang/${e.id}`, { method: "DELETE" }));
    }));
    // Ô bắt đầu bằng = + - @ thì thêm dấu ' để Excel không hiểu thành công thức.
    const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    $("#bv-csv").onclick = () => {
      const rows = [["hang", "ho_ten", "lop", "truong", "diem", "huy_hieu", "sao", "dau_an", "thoi_gian_lam_bai", "so_giay", "dat_luc", "dang_an"],
        ...entries.map((e, i) => [rank[i] ?? "", e.name, e.class_name, e.school, e.points, badge(e.stars), e.stars, e.stamps, took(e.seconds), e.seconds ?? "", fmt(e.updated_at), e.hidden ? "có" : ""])];
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv" }));
      link.download = "bang-vang.csv";
      link.click();
    };
  }

  // ---------- Chứng nhận học sinh chia sẻ lên Facebook ----------
  async function certs() {
    const { certificates } = await api("/chung-nhan");
    tab.innerHTML = `<p class="muted">Học sinh bấm "Chia sẻ lên Facebook" thì máy chủ tạo một trang chứng nhận công khai (ai có liên kết đều xem được họ tên, lớp, trường).
        Mỗi học sinh, mỗi chứng nhận chỉ có một trang: bấm chia sẻ lại thì dùng lại trang cũ; có thêm dấu ấn hay sửa họ tên thì trang mới thay trang cũ,
        liên kết cũ tự chuyển sang trang mới. Trang báo máy tìm kiếm không đưa vào kết quả.
        <strong>Gỡ</strong>: trang báo "đã được gỡ", ảnh không còn, họ tên bị xóa khỏi máy chủ (cả các bản cũ);
        bài đã đăng trên Facebook có thể vẫn còn ảnh cũ do Facebook lưu.</p>
      <p class="muted">${certificates.length} chứng nhận</p>
      <table class="list"><thead><tr><th>Họ và tên</th><th>Lớp</th><th>Trường</th><th>Chứng nhận</th><th>Huy hiệu</th><th>Ngày hoàn thành</th><th>Tạo lúc</th><th></th></tr></thead><tbody>
      ${certificates.map((c, i) => `<tr><td>${esc(c.name)}</td><td>${esc(c.class_name)}</td><td>${esc(c.school)}</td><td>${esc(c.title)}</td><td>${esc(c.badge)}</td>
        <td>${esc(c.done_on.split("-").reverse().join("/"))}</td><td>${fmt(c.created_at)}</td>
        <td><a class="btn small ghost" href="/chung-nhan/${encodeURIComponent(c.slug)}" target="_blank" rel="noopener">Xem</a> <button class="btn small ghost" data-cdel="${i}">Gỡ</button></td></tr>`).join("")
        || '<tr><td colspan="8" class="muted">Chưa có học sinh nào chia sẻ chứng nhận.</td></tr>'}</tbody></table>`;
    tab.querySelectorAll("[data-cdel]").forEach((b) => (b.onclick = async () => {
      const c = certificates[b.dataset.cdel];
      if (!window.confirm(`Gỡ chứng nhận của ${c.name} (${c.class_name}, ${c.school})? Trang chứng nhận và ảnh sẽ không xem được nữa.`)) return;
      try { await api(`/chung-nhan/${c.id}`, { method: "DELETE" }); await certs(); } catch (er) { showErr(er.message); }
    }));
  }

  // ---------- Chatbot ----------
  async function chats() {
    const { logs } = await api("/chat-logs?limit=200");
    // Câu trả lời đến từ đâu: câu hay được hỏi mà AI phải soạn hoặc chỉ trích được tài liệu thì nên thêm vào knowledge/tra-loi-san.md.
    const source = (m) => ({ "soan-san": "soạn sẵn", "dung-lai": "dùng lại", "trich-tai-lieu": "trích tài liệu" })[m] || (m?.startsWith("claude") ? "Claude" : m ? "AI" : "");
    tab.innerHTML = `<p class="muted">200 câu hỏi gần nhất (ẩn danh). Dùng để xem học sinh thắc mắc gì và kiểm tra câu trả lời của AI.
      Câu nào hay được hỏi mà cột "Nguồn" là AI hoặc trích tài liệu, thầy cô nên soạn sẵn câu trả lời trong <code>knowledge/tra-loi-san.md</code>.</p>
      <table class="list"><thead><tr><th>Thời gian</th><th>Di tích</th><th>Câu hỏi</th><th>Nguồn</th><th>Trả lời</th></tr></thead><tbody>
      ${logs.map((l) => `<tr><td>${fmt(l.created_at)}</td><td>${esc(l.monument_id ? mName(l.monument_id) : "")}</td><td>${esc(l.question)}</td><td>${esc(source(l.model))}</td>
        <td>${l.status === "ok" ? `<details><summary>Xem</summary>${md(l.answer || "")}</details>` : `<span class="badge no">${esc(l.status)}</span>`}</td></tr>`).join("") || '<tr><td colspan="5" class="muted">Chưa có câu hỏi.</td></tr>'}</tbody></table>`;
  }

  if (token) start().catch(() => logout());
})();
