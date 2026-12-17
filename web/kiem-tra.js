// Bài kiểm tra từng di tích.
//   kiem-tra.html                  chọn di tích
//   kiem-tra.html?ditich=<mã>      vào thẳng đề của di tích đó (10 câu rút ngẫu nhiên từ 30 câu), "tong-hop" = cả 7 di tích
//   kiem-tra.html?bai=<mã bài>     xem lại bài đã gửi
(function () {
  const { api, esc, md } = window.DLQT;
  const $ = (s) => document.querySelector(s);
  const PAST_KEY = "dlqt-attempts";
  const ALL = "tong-hop";
  const ALL_NAME = "Tổng hợp 7 di tích";
  const params = new URLSearchParams(location.search);
  const exhibitBase = "./"; // liên kết [mục](#id) trỏ về trang triển lãm
  let current = null;

  const show = (id) => ["loading", "setup", "quiz", "result"].forEach((s) => $("#" + s).classList.toggle("hidden", s !== id));
  const err = (el, msg) => { el.textContent = msg; el.classList.toggle("hidden", !msg); };
  const num = (n) => Number(n).toLocaleString("vi-VN");

  function pastList() {
    try { return JSON.parse(localStorage.getItem(PAST_KEY) || "[]"); } catch { return []; }
  }
  function rememberAttempt(r) {
    const list = pastList().filter((x) => x.id !== r.attemptId);
    list.unshift({ id: r.attemptId, at: Date.now(), score10: r.score.score10, title: r.monumentName || ALL_NAME });
    localStorage.setItem(PAST_KEY, JSON.stringify(list.slice(0, 20)));
  }
  function renderPast() {
    const list = pastList();
    if (!list.length) return;
    $("#past").innerHTML = `<h2>Bài đã làm trên máy này</h2><div class="card"><table class="list"><tbody>${list.map((x) =>
      `<tr><td>${esc(new Date(x.at).toLocaleString("vi-VN"))}</td><td>${esc(x.title)}</td><td>${x.score10 == null ? '<span class="badge wait">chờ chấm</span>' : `<strong>${num(x.score10)}</strong>/10`}</td><td><a href="?bai=${esc(x.id)}">Xem lại</a></td></tr>`).join("")}</tbody></table></div>`;
  }

  // ---------- Mở trang ----------
  async function init() {
    try {
      if (params.get("bai")) { renderResult(await api(`/api/quiz/${encodeURIComponent(params.get("bai"))}`)); return; }
      if (params.get("ditich")) { await startQuiz(params.get("ditich")); return; }
    } catch (e) {
      await renderSetup(e.message);
      return;
    }
    await renderSetup();
  }

  async function renderSetup(message = "") {
    err($("#setup-error"), message);
    show("setup");
    renderPast();
    try {
      const { monuments, perTest } = await api("/api/monuments");
      $("#setup-lead").textContent = `Chọn một di tích để làm bài. Mỗi đề rút ngẫu nhiên ${perTest.mcq} câu trắc nghiệm${perTest.essay ? ` và ${perTest.essay} câu tự luận` : ""}, gửi bài là ${perTest.essay ? "máy chấm điểm" : "có điểm ngay"}.`;
      const total = monuments.reduce((s, m) => s + m.mcq, 0);
      const card = (id, name, count) => `<li><a class="pick" href="?ditich=${esc(id)}"><strong>${esc(name)}</strong>
        <span class="muted">${Math.min(perTest.mcq, count)} câu ngẫu nhiên trong ${count} câu</span><span class="pick-go">Làm bài →</span></a></li>`;
      $("#picks").innerHTML = monuments.filter((m) => m.mcq).map((m) => card(m.id, m.name, m.mcq)).join("")
        + (total ? card(ALL, ALL_NAME, total) : "");
      if (!total) err($("#setup-error"), message || "Chưa có câu hỏi. Thầy cô chạy npm run db:init và npm run db:seed trên máy chủ.");
    } catch (e) {
      err($("#setup-error"), message || e.message);
    }
  }

  // ---------- Làm bài ----------
  async function startQuiz(site) {
    current = await api("/api/quiz/start", { method: "POST", body: { monumentId: site === ALL ? null : site } });
    const name = current.monumentName || ALL_NAME;
    const essays = current.questions.filter((q) => q.kind === "essay").length;
    document.title = `Kiểm tra: ${name} — Đất lửa Quảng Trị`;
    $("#quiz-title").textContent = name;
    $("#quiz-lead").textContent = `Đề gồm ${current.questions.length} câu rút ngẫu nhiên. ${essays
      ? "Câu trắc nghiệm chọn một đáp án; câu tự luận viết 3–6 câu, AI cần khoảng 10–30 giây để chấm."
      : "Mỗi câu chọn một đáp án, làm xong bấm “Gửi bài” để máy chấm điểm."}`;
    $("#questions").innerHTML = current.questions.map((q, i) => `
      <fieldset class="card" data-q="${q.id}" data-kind="${q.kind}">
        <legend class="sr-only">Câu ${i + 1}</legend>
        <div class="q-num">Câu ${i + 1}${q.kind === "essay" ? " · Tự luận" : ""}${current.monumentId ? "" : ` · ${esc(q.monumentName)}`}</div>
        <p class="q-text">${esc(q.prompt)}</p>
        ${q.kind === "mcq"
          ? q.choices.map((c, j) => `<label class="choice"><input type="radio" name="q${q.id}" value="${j}"> <span>${"ABCDEF"[j]}. ${esc(c)}</span></label>`).join("")
          : `<label class="sr-only" for="e${q.id}">Bài làm</label><textarea id="e${q.id}" maxlength="3000" placeholder="Viết câu trả lời của em…"></textarea>`}
      </fieldset>`).join("");
    renderProgress();
    show("quiz");
  }

  function collect() {
    return [...document.querySelectorAll("#questions [data-q]")].map((fs) => {
      const id = Number(fs.dataset.q);
      if (fs.dataset.kind === "essay") return { questionId: id, essayText: fs.querySelector("textarea").value };
      const c = fs.querySelector("input:checked");
      return { questionId: id, choiceIndex: c ? Number(c.value) : null };
    });
  }
  const isBlank = (a) => ("essayText" in a ? !a.essayText.trim() : a.choiceIndex === null);
  function renderProgress() {
    const answers = collect();
    $("#progress").textContent = `Đã làm ${answers.filter((a) => !isBlank(a)).length}/${answers.length} câu`;
  }
  $("#quiz").addEventListener("input", renderProgress);

  $("#quiz").addEventListener("submit", async (e) => {
    e.preventDefault();
    const answers = collect();
    const blank = answers.filter(isBlank).length;
    if (blank && !confirm(`Còn ${blank} câu chưa làm. Em vẫn muốn gửi bài?`)) return;
    const btn = $("#submit"); btn.disabled = true; btn.textContent = "Đang chấm…";
    err($("#quiz-error"), "");
    const path = `/api/quiz/${current.attemptId}`;
    try {
      // 409: bài đã tới máy chủ ở lần gửi trước nhưng mạng rớt lúc nhận điểm, nên chỉ cần tải kết quả về.
      const r = await api(`${path}/submit`, { method: "POST", body: { answers } })
        .catch((e2) => { if (e2.status === 409) return api(path); throw e2; });
      rememberAttempt(r);
      history.replaceState(null, "", `?bai=${encodeURIComponent(r.attemptId)}`); // tải lại trang thì vẫn thấy kết quả, không sinh đề mới
      renderResult(r);
    } catch (e2) {
      err($("#quiz-error"), e2.message);
    } finally { btn.disabled = false; btn.textContent = "Gửi bài"; }
  });

  // ---------- Kết quả ----------
  // Đề có câu tự luận mà AI chấm chưa xong lúc trả kết quả: 10 giây tải lại một lần cho tới khi chấm xong.
  let pollTimer = null;
  function updateRemembered(r) {
    const list = pastList();
    const hit = list.find((x) => x.id === r.attemptId);
    if (hit) { hit.score10 = r.score.score10; localStorage.setItem(PAST_KEY, JSON.stringify(list)); }
  }
  const comment = (s) => (s >= 9 ? "Xuất sắc!" : s >= 7 ? "Tốt lắm!" : s >= 5 ? "Đạt. Em xem lại các câu chưa đúng nhé." : "Em đọc lại phần tư liệu rồi làm đề khác nhé.");
  function renderResult(r, { scroll = true } = {}) {
    clearTimeout(pollTimer);
    const s = r.score;
    const name = r.monumentName || ALL_NAME;
    const pending = r.questions.some((q) => q.grading_status === "pending");
    const waitText = r.aiGrading ? "AI đang chấm" : "Chờ chấm";
    document.title = `Kết quả: ${name} — Đất lửa Quảng Trị`;
    $("#result").innerHTML = `
      <h1>Kết quả</h1>
      <p class="lead">${esc(name)}</p>
      <div class="card score">
        <div><div class="big">${s.score10 == null ? "…" : num(s.score10)}</div><div class="muted">điểm / 10</div></div>
        <div>Đúng <strong>${s.mcqCorrect ?? 0}/${s.mcqTotal ?? 0}</strong> câu trắc nghiệm
             ${s.essayMax ? `<br>Tự luận: <strong>${s.essayScore ?? 0}/${s.essayMax}</strong> điểm` : ""}
             ${s.score10 == null ? "" : `<br>${comment(Number(s.score10))}`}
             ${pending ? `<br><span class="badge wait">${r.aiGrading ? "AI đang chấm câu tự luận, điểm sẽ tự cập nhật…" : "Có câu đang chờ thầy cô chấm"}</span>` : ""}</div>
      </div>
      <p class="actions"><a class="btn" href="?ditich=${esc(r.monumentId || ALL)}">Làm đề khác</a> <a class="btn ghost" href="kiem-tra.html">Chọn di tích khác</a>
        <a class="btn ghost" href="./${r.monumentId ? `#${esc(r.monumentId)}` : ""}">Về triển lãm</a></p>
      <h2>Xem lại từng câu</h2>
      ${r.questions.map((q, i) => q.kind === "mcq" ? `
        <div class="card"><div class="q-num">Câu ${i + 1} ${q.is_correct ? '<span class="badge ok">Đúng</span>' : `<span class="badge no">${q.choice_index == null ? "Bỏ trống" : "Chưa đúng"}</span>`}</div>
          <p class="q-text">${esc(q.prompt)}</p>
          ${q.choices.map((c, j) => `<div class="choice ${j === q.answer_index ? "correct" : j === q.choice_index ? "wrong" : ""}">${"ABCDEF"[j]}. ${esc(c)}${j === q.choice_index ? " <em>(em chọn)</em>" : ""}${j === q.answer_index ? " <em>(đáp án đúng)</em>" : ""}</div>`).join("")}
          ${q.explanation ? `<div class="explain">${md(q.explanation, { linkBase: exhibitBase })}</div>` : ""}
        </div>` : `
        <div class="card"><div class="q-num">Câu ${i + 1} · Tự luận ${q.grading_status === "pending" ? `<span class="badge wait">${waitText}</span>`
            : `<span class="badge ok">${q.teacher_score ?? q.ai_total ?? 0}/8${q.teacher_score != null ? " (thầy cô chấm)" : " (AI chấm)"}</span>`}</div>
          <p class="q-text">${esc(q.prompt)}</p>
          <p style="white-space:pre-wrap">${esc(q.essay_text || "(bỏ trống)")}</p>
          ${q.ai_scores ? `<table class="rubric">${r.rubric.map((c) => `<tr><td>${esc(c.label)}</td><td>${q.ai_scores[c.key] ?? 0}/2</td></tr>`).join("")}</table>` : ""}
          ${q.ai_feedback ? `<div class="explain">${md(q.ai_feedback, { linkBase: exhibitBase })}</div>` : ""}
        </div>`).join("")}
      ${s.essayMax ? '<p class="muted">Điểm tự luận do AI chấm chỉ để tham khảo; thầy cô có thể điều chỉnh.</p>' : ""}`;
    show("result");
    if (scroll) scrollTo(0, 0);
    if (r.aiGrading) {
      pollTimer = setTimeout(async () => {
        try {
          const next = await api(`/api/quiz/${encodeURIComponent(r.attemptId)}`);
          updateRemembered(next);
          renderResult(next, { scroll: false });
        } catch { /* mất mạng: thôi tự tải lại, em mở lại bài sau */ }
      }, 10000);
    }
  }

  init();
})();
