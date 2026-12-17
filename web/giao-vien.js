(function () {
  const { api: rawApi, esc, md } = window.DLQT;
  const $ = (s, el = document) => el.querySelector(s);
  const TOKEN_KEY = "dlqt-teacher";
  let token = sessionStorage.getItem(TOKEN_KEY) || "";
  let monuments = [];
  let rubric = [];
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
    monuments = d.monuments; rubric = d.rubric;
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
    ({ overview, attempts, questions, classes, board, chats })[name]().catch((e) => showErr(e.message));
  }

  // ---------- Tổng quan ----------
  async function overview() {
    const o = await api("/overview");
    tab.innerHTML = `
      <div class="row">
        <div class="card"><div class="muted">Trắc nghiệm đã duyệt</div><div class="score"><span class="big" style="font-size:44px">${o.mcq_approved}</span></div><div class="muted">${o.mcq_draft} câu nháp chờ duyệt</div></div>
        <div class="card"><div class="muted">Câu tự luận</div><div class="score"><span class="big" style="font-size:44px">${o.essay_approved}</span></div></div>
        <div class="card"><div class="muted">Lượt làm bài</div><div class="score"><span class="big" style="font-size:44px">${o.attempts}</span></div><div class="muted">${o.pending_essays} câu tự luận chờ chấm tay</div></div>
        <div class="card"><div class="muted">Câu hỏi chatbot</div><div class="score"><span class="big" style="font-size:44px">${o.chats}</span></div><div class="muted">${o.chat_sessions} phiên</div></div>
      </div>
      <div class="card">AI: <strong>${!o.aiEnabled ? "chưa bật (cần ANTHROPIC_API_KEY, hoặc tệp mô hình .gguf trong thư mục models/)"
        : o.aiProvider === "local" ? `${esc(o.model)} · ngoại tuyến, chạy trên máy chủ (${esc(o.aiState === "ready" ? o.aiDevice : { loading: "đang nạp mô hình", error: "lỗi nạp mô hình, xem cửa sổ máy chủ", idle: "chưa nạp" }[o.aiState] || o.aiState)})`
          : `${esc(o.model)} · Claude`}</strong>
        <p class="muted">Sau khi sửa nội dung index.html hoặc thêm tài liệu vào thư mục knowledge/, bấm nút dưới để chatbot dùng nội dung mới và cập nhật câu hỏi ôn tập.</p>
        <button class="btn small ghost" id="reload">Nạp lại nội dung trang</button> <span id="reload-msg" class="muted"></span></div>`;
    $("#reload").onclick = async () => {
      const r = await api("/reload", { method: "POST" });
      $("#reload-msg").textContent = `Đã nạp ${r.knowledgeChars.toLocaleString("vi-VN")} ký tự, ${r.questions} câu ôn tập (${r.added} câu mới), ${r.bank} câu của bài kiểm tra (${r.bankAdded} câu mới)${r.drafts ? `, ${r.drafts} câu nháp mới từ Hành trình khám phá lịch sử, chờ duyệt ở Ngân hàng câu hỏi` : ""}.`;
    };
  }

  // ---------- Kết quả ----------
  async function attempts(mon = "") {
    const { attempts: list } = await api(`/attempts?monument=${encodeURIComponent(mon)}`);
    tab.innerHTML = `
      <div class="card"><label for="a-mon">Lọc theo di tích</label><select id="a-mon"><option value="">Tất cả</option>${monuments.map((m) => `<option value="${esc(m.id)}" ${m.id === mon ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>
        <p><button class="btn small ghost" id="csv">Tải bảng điểm CSV</button></p></div>
      <table class="list"><thead><tr><th>Thời gian</th><th>Di tích</th><th>Trắc nghiệm</th><th>Tự luận</th><th>Điểm/10</th><th></th></tr></thead>
      <tbody>${list.map((a) => `<tr><td>${fmt(a.submitted_at)}</td><td>${esc(a.monument_name || "Tổng hợp")}</td>
        <td>${a.mcq_correct}/${a.mcq_total}</td><td>${a.essay_score}/${a.essay_max}${a.pending ? ' <span class="badge wait">chờ chấm</span>' : ""}</td>
        <td><strong>${a.score10 ?? "…"}</strong></td><td><button class="btn small ghost" data-open="${a.id}">Xem</button></td></tr>`).join("") || '<tr><td colspan="6" class="muted">Chưa có bài nộp.</td></tr>'}</tbody></table>
      <div id="detail"></div>`;
    $("#a-mon").onchange = (e) => attempts(e.target.value).catch((er) => showErr(er.message));
    $("#csv").onclick = () => {
      const rows = [["thoi_gian", "di_tich", "trac_nghiem_dung", "trac_nghiem_tong", "tu_luan", "tu_luan_toi_da", "diem_10"],
        ...list.map((a) => [fmt(a.submitted_at), a.monument_name || "Tổng hợp", a.mcq_correct, a.mcq_total, a.essay_score, a.essay_max, a.score10 ?? ""])];
      const csv = "\ufeff" + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      link.download = `bang-diem-${mon || "tat-ca"}.csv`;
      link.click();
    };
    tab.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => attemptDetail(b.dataset.open, mon)));
  }

  async function attemptDetail(id, mon) {
    const r = await api(`/attempts/${id}`);
    const box = $("#detail");
    box.innerHTML = `<h2>Bài làm · ${esc(r.monumentName || "Tổng hợp")} — ${r.score.score10 ?? "…"}/10</h2>` +
      r.questions.map((q, i) => q.kind === "mcq"
        ? `<div class="card"><div class="q-num">Câu ${i + 1} · Trắc nghiệm ${q.is_correct ? '<span class="badge ok">Đúng</span>' : '<span class="badge no">Sai</span>'}</div><p class="q-text">${esc(q.prompt)}</p>
            <p class="muted">Chọn: ${q.choice_index == null ? "(bỏ trống)" : esc(q.choices[q.choice_index])} · Đáp án: ${esc(q.choices[q.answer_index])}</p></div>`
        : `<div class="card"><div class="q-num">Câu ${i + 1} · Tự luận</div><p class="q-text">${esc(q.prompt)}</p>
            <p style="white-space:pre-wrap">${esc(q.essay_text || "(bỏ trống)")}</p>
            ${q.ai_scores ? `<table class="rubric">${rubric.map((c) => `<tr><td>${esc(c.label)}</td><td>${q.ai_scores[c.key] ?? 0}/2</td></tr>`).join("")}<tr><td><strong>AI chấm</strong></td><td>${q.ai_total}/8</td></tr></table>` : '<p><span class="badge wait">AI chưa chấm được</span></p>'}
            ${q.ai_feedback ? `<div class="explain">${md(q.ai_feedback)}</div>` : ""}
            <div class="row" style="align-items:end;margin-top:10px"><div><label for="ts${q.id}">Điểm thầy cô (0–8, để trống = dùng điểm AI)</label>
              <input id="ts${q.id}" type="number" min="0" max="8" value="${q.teacher_score ?? ""}"></div>
              <div><button class="btn small" data-score="${q.id}">Lưu điểm</button></div></div></div>`).join("");
    box.querySelectorAll("[data-score]").forEach((b) => (b.onclick = async () => {
      const v = $(`#ts${b.dataset.score}`).value;
      try {
        await api(`/answers/${id}/${b.dataset.score}`, { method: "PATCH", body: { teacherScore: v === "" ? null : Number(v) } });
        await attempts(mon); await attemptDetail(id, mon);
      } catch (e) { showErr(e.message); }
    }));
    box.scrollIntoView({ behavior: "smooth" });
  }

  // ---------- Câu hỏi ----------
  async function questions(filter = { status: "draft", kind: "mcq", monument: "" }) {
    const qs = new URLSearchParams(filter).toString();
    const { questions: list } = await api(`/questions?${qs}`);
    const opt = (v, cur, label) => `<option value="${v}" ${v === cur ? "selected" : ""}>${label}</option>`;
    tab.innerHTML = `
      <div class="card"><div class="row">
        <div><label for="f-status">Trạng thái</label><select id="f-status">${opt("draft", filter.status, "Nháp chờ duyệt")}${opt("approved", filter.status, "Đã duyệt")}${opt("archived", filter.status, "Đã ẩn")}${opt("", filter.status, "Tất cả")}</select></div>
        <div><label for="f-kind">Loại</label><select id="f-kind">${opt("mcq", filter.kind, "Trắc nghiệm")}${opt("essay", filter.kind, "Tự luận")}${opt("", filter.kind, "Tất cả")}</select></div>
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
        <div class="q-num">${esc(q.monument_name || "Chung")} · ${q.kind === "mcq" ? "Trắc nghiệm" : "Tự luận"} · ${{ draft: "Nháp", approved: "Đã duyệt", archived: "Đã ẩn" }[q.status]} · nguồn: ${{ site: "trang web", ai: "AI soạn", teacher: "giáo viên" }[q.source]}</div>
        <p class="q-text">${esc(q.prompt)}</p>
        ${q.kind === "mcq" ? q.choices.map((c, j) => `<div class="choice ${j === q.answer_index ? "correct" : ""}">${"ABCDEF"[j]}. ${esc(c)}</div>`).join("") : ""}
        ${q.explanation ? `<div class="explain">${md(q.explanation)}</div>` : ""}
        <p>${q.status !== "approved" ? `<button class="btn small" data-st="approved">Duyệt</button>` : ""}
           ${q.status !== "archived" ? `<button class="btn small ghost" data-st="archived">Ẩn</button>` : ""}
           <button class="btn small ghost" data-edit>Sửa</button></p></div>`).join("")}`;
    const refilter = () => questions({ status: $("#f-status").value, kind: $("#f-kind").value, monument: $("#f-mon").value }).catch((e) => showErr(e.message));
    ["#f-status", "#f-kind", "#f-mon"].forEach((s) => ($(s).onchange = refilter));
    $("#d-go").onclick = async () => {
      $("#d-go").disabled = true; $("#d-msg").textContent = "AI đang soạn, khoảng 20–60 giây (AI ngoại tuyến: 1–3 phút cho 5 câu)…";
      try {
        const r = await api("/questions/draft", { method: "POST", body: { monumentId: $("#d-mon").value, count: Number($("#d-count").value) || 5 } });
        $("#d-msg").textContent = `Đã thêm ${r.questions.length} câu nháp.`;
        await questions({ status: "draft", kind: "mcq", monument: $("#d-mon").value });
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
      <div class="row"><div><label for="e-kind">Loại</label><select id="e-kind"><option value="mcq">Trắc nghiệm</option><option value="essay">Tự luận</option></select></div>
        <div><label for="e-mon">Di tích</label><select id="e-mon"><option value="">Chung</option>${monuments.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join("")}</select></div>
        <div><label for="e-st">Trạng thái</label><select id="e-st"><option value="approved">Đã duyệt</option><option value="draft">Nháp</option><option value="archived">Ẩn</option></select></div></div>
      <label for="e-prompt">Câu hỏi</label><textarea id="e-prompt" required>${esc(q?.prompt || "")}</textarea>
      <div id="e-mcq">${ch.map((c, j) => `<label class="choice"><input type="radio" name="e-ans" value="${j}" ${q?.answer_index === j ? "checked" : ""}> <input type="text" class="e-choice" value="${esc(c)}" placeholder="Lựa chọn ${"ABCD"[j]}"></label>`).join("")}
        <p class="muted">Đánh dấu ô tròn ở đáp án đúng.</p></div>
      <label for="e-exp">Giải thích / đáp án gợi ý</label><textarea id="e-exp">${esc(q?.explanation || q?.reference_answer || "")}</textarea>
      <p><button class="btn" type="submit">Lưu</button> <button class="btn ghost" type="button" id="e-cancel">Hủy</button></p></form>`;
    $("#e-kind").value = q?.kind || "mcq";
    $("#e-mon").value = q?.monument_id || "";
    $("#e-st").value = q?.status || "approved";
    const toggle = () => ($("#e-mcq").style.display = $("#e-kind").value === "mcq" ? "" : "none");
    $("#e-kind").onchange = toggle; toggle();
    $("#e-cancel").onclick = () => (box.innerHTML = "");
    $("#qform").onsubmit = async (e) => {
      e.preventDefault();
      const kind = $("#e-kind").value;
      const choices = [...box.querySelectorAll(".e-choice")].map((i) => i.value.trim()).filter(Boolean);
      const ans = box.querySelector("input[name=e-ans]:checked");
      const body = {
        kind, monumentId: $("#e-mon").value || null, status: $("#e-st").value, prompt: $("#e-prompt").value,
        choices: kind === "mcq" ? choices : null, answerIndex: kind === "mcq" && ans ? Number(ans.value) : null,
        explanation: kind === "mcq" ? $("#e-exp").value : null, referenceAnswer: kind === "essay" ? $("#e-exp").value : null,
      };
      try {
        await api(q ? `/questions/${q.id}` : "/questions", { method: q ? "PUT" : "POST", body });
        box.innerHTML = ""; done();
      } catch (er) { showErr(er.message); }
    };
    box.scrollIntoView({ behavior: "smooth" });
  }

  // ---------- Lớp ----------
  async function classes() {
    const { classes: list } = await api("/classes");
    tab.innerHTML = `<p class="muted">Mã lớp dùng để học sinh ghi điểm lên Bảng vàng. Bài kiểm tra không cần mã lớp.</p>
      <form class="card" id="cform"><div class="row" style="align-items:end">
        <div><label for="c-code">Mã lớp</label><input id="c-code" type="text" placeholder="vd 11A2" required></div>
        <div><label for="c-name">Tên lớp</label><input id="c-name" type="text" placeholder="vd Lớp 11A2 – THPT Minh Hóa" required></div>
        <div><button class="btn" type="submit">Tạo lớp</button></div></div></form>
      <table class="list"><thead><tr><th>Mã</th><th>Tên</th><th>Số bạn trên Bảng vàng</th></tr></thead><tbody>
      ${list.map((c) => `<tr><td><strong>${esc(c.code)}</strong></td><td>${esc(c.name)}</td><td>${c.students}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">Chưa có lớp.</td></tr>'}</tbody></table>`;
    $("#cform").onsubmit = async (e) => {
      e.preventDefault();
      try { await api("/classes", { method: "POST", body: { code: $("#c-code").value, name: $("#c-name").value } }); classes(); } catch (er) { showErr(er.message); }
    };
  }

  // ---------- Bảng vàng tuổi trẻ Quảng Trị ----------
  async function board() {
    const { entries } = await api("/bang-vang");
    tab.innerHTML = `<p class="muted">Điểm Hành trình khám phá lịch sử do học sinh tự gửi. Điểm tính trên máy học sinh nên chỉ để khích lệ, không dùng chấm điểm.
        <strong>Ẩn</strong>: không hiện trên bảng, kể cả khi học sinh gửi lại. <strong>Xóa</strong>: bỏ điểm này, học sinh gửi lại được từ đầu.</p>
      <table class="list"><thead><tr><th>Lớp</th><th>STT</th><th>Điểm</th><th>Sao</th><th>Dấu ấn</th><th>Đạt lúc</th><th></th></tr></thead><tbody>
      ${entries.map((e, i) => `<tr><td>${esc(e.class_name)} <span class="muted">(${esc(e.class_code)})</span></td><td>${e.student_no}</td><td><strong>${e.points}</strong></td><td>${e.stars}</td><td>${e.stamps}</td><td>${fmt(e.updated_at)}</td>
        <td>${e.hidden ? '<span class="badge wait">đang ẩn</span> ' : ""}<button class="btn small ghost" data-hide="${i}">${e.hidden ? "Hiện lại" : "Ẩn"}</button> <button class="btn small ghost" data-del="${i}">Xóa</button></td></tr>`).join("") || '<tr><td colspan="7" class="muted">Chưa có học sinh nào ghi điểm.</td></tr>'}</tbody></table>`;
    const path = (e) => `/bang-vang/${encodeURIComponent(e.class_code)}/${e.student_no}`;
    const run = async (fn) => { try { await fn(); await board(); } catch (er) { showErr(er.message); } };
    tab.querySelectorAll("[data-hide]").forEach((b) => (b.onclick = () => {
      const e = entries[b.dataset.hide];
      run(() => api(path(e), { method: "PATCH", body: { hidden: !e.hidden } }));
    }));
    tab.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
      const e = entries[b.dataset.del];
      if (window.confirm(`Xóa điểm của ${e.class_name}, STT ${e.student_no} khỏi Bảng vàng?`)) run(() => api(path(e), { method: "DELETE" }));
    }));
  }

  // ---------- Chatbot ----------
  async function chats() {
    const { logs } = await api("/chat-logs?limit=200");
    tab.innerHTML = `<p class="muted">200 câu hỏi gần nhất (ẩn danh). Dùng để xem học sinh thắc mắc gì và kiểm tra câu trả lời của AI.</p>
      <table class="list"><thead><tr><th>Thời gian</th><th>Di tích</th><th>Câu hỏi</th><th>Trả lời</th></tr></thead><tbody>
      ${logs.map((l) => `<tr><td>${fmt(l.created_at)}</td><td>${esc(l.monument_id ? mName(l.monument_id) : "")}</td><td>${esc(l.question)}</td>
        <td>${l.status === "ok" ? `<details><summary>Xem</summary>${md(l.answer || "")}</details>` : `<span class="badge no">${esc(l.status)}</span>`}</td></tr>`).join("") || '<tr><td colspan="4" class="muted">Chưa có câu hỏi.</td></tr>'}</tbody></table>`;
  }

  if (token) start().catch(() => logout());
})();
