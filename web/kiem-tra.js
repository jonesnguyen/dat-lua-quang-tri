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
  const DATA_DIR = "assets/data/hanh-trinh/";
  let current = null;

  // Ảnh và lời giới thiệu của từng di tích lấy từ dữ liệu Hành trình khám phá lịch sử (assets/data/hanh-trinh/),
  // nên thêm ảnh cho di tích ở đó là bài kiểm tra cũng có. Không tải được thì vẫn làm bài bình thường, chỉ không có ảnh.
  let sitesPromise = null;
  function loadSites() {
    sitesPromise ??= (async () => {
      const getJson = (file) => fetch(DATA_DIR + file).then((res) => (res.ok ? res.json() : Promise.reject(new Error(res.status))));
      const index = await getJson("index.json");
      const full = await Promise.all(index.sites.map((s) => getJson(`${s.id}.json`).catch(() => ({}))));
      return new Map(index.sites.map((s, i) => [s.id, { ...s, hero: full[i].hero || {} }]));
    })().catch(() => new Map());
    return sitesPromise;
  }
  const pad = (n) => String(n).padStart(2, "0");

  /** Nền của ô di tích hoặc dải đầu trang: ảnh di tích; di tích chưa có ảnh thì con số tiêu biểu; đề tổng hợp ghép ảnh các di tích. */
  function backdrop(sites, id, { eager = false } = {}) {
    const img = (src) => `<img src="${esc(src)}" alt="" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
    if (id === ALL) {
      const photos = [...sites.values()].map((s) => s.hero.image).filter(Boolean).slice(0, 6);
      return photos.length ? `<span class="kt-bg kt-mosaic" aria-hidden="true">${photos.map(img).join("")}</span>` : "";
    }
    const hero = sites.get(id)?.hero || {};
    if (hero.image) return `<span class="kt-bg" aria-hidden="true">${img(hero.image)}</span>`;
    if (hero.figure) return `<span class="kt-plate" aria-hidden="true"><b>${esc(hero.figure)}</b><small>${esc(hero.unit || "")}</small></span>`;
    return "";
  }

  /** Dải đầu trang của đề và trang kết quả, cùng kiểu với trang hành trình của di tích. */
  function hero(sites, id, { eyebrow, title, lead = "", extra = "" }) {
    return `${backdrop(sites, id || ALL, { eager: true })}
      <div class="jr-wrap kt-hero-in">
        <p class="jr-eyebrow"><span>Bài kiểm tra</span>${esc(eyebrow)}</p>
        <h1 id="quiz-title">${esc(title)}</h1>
        ${lead ? `<p class="kt-hero-lead">${esc(lead)}</p>` : ""}${extra}
      </div>`;
  }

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
      `<tr><td>${esc(new Date(x.at).toLocaleString("vi-VN"))}</td><td>${esc(x.title)}</td><td>${x.score10 == null ? "—" : `<strong>${num(x.score10)}</strong>/10`}</td><td><a href="?bai=${esc(x.id)}">Xem lại</a></td></tr>`).join("")}</tbody></table></div>`;
  }

  // ---------- Mở trang ----------
  async function init() {
    try {
      if (params.get("bai")) { await renderResult(await api(`/api/quiz/${encodeURIComponent(params.get("bai"))}`)); return; }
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
      const [{ monuments, perTest }, sites] = await Promise.all([api("/api/monuments"), loadSites()]);
      $("#setup-lead").textContent = `Chọn một di tích để làm bài. Mỗi đề rút ngẫu nhiên ${perTest.mcq} câu trắc nghiệm, gửi bài là có điểm ngay.`;
      const total = monuments.reduce((s, m) => s + m.mcq, 0);
      const card = (id, no, name, tagline, count) => `<li${id === ALL ? ' class="kt-all"' : ""}><a class="kt-card" href="?ditich=${esc(id)}">
          ${backdrop(sites, id)}
          <span class="kt-card-no">${no}</span>
          <span class="kt-card-text"><strong>${esc(name)}</strong>${tagline ? `<small>${esc(tagline)}</small>` : ""}</span>
          <span class="kt-card-foot"><span>${Math.min(perTest.mcq, count)} câu ngẫu nhiên trong ${count} câu</span><span class="kt-card-go">Làm bài →</span></span>
        </a></li>`;
      const list = monuments.filter((m) => m.mcq);
      $("#picks").innerHTML = list.map((m, i) => card(m.id, pad(i + 1), m.name, sites.get(m.id)?.tagline, m.mcq)).join("")
        + (total ? card(ALL, "★", ALL_NAME, "Câu hỏi rút từ cả bảy di tích", total) : "");
      if (!total) err($("#setup-error"), message || "Chưa có câu hỏi. Thầy cô chạy npm run db:init và npm run db:seed trên máy chủ.");
    } catch (e) {
      err($("#setup-error"), message || e.message);
    }
  }

  // ---------- Làm bài ----------
  async function startQuiz(site) {
    const [quiz, sites] = await Promise.all([
      api("/api/quiz/start", { method: "POST", body: { monumentId: site === ALL ? null : site } }),
      loadSites(),
    ]);
    current = quiz;
    const name = current.monumentName || ALL_NAME;
    document.title = `Kiểm tra: ${name} — Đất lửa Quảng Trị`;
    $("#quiz-hero").innerHTML = hero(sites, current.monumentId, {
      eyebrow: sites.get(current.monumentId)?.rank || "Bảy di tích Quảng Trị",
      title: name,
      lead: `Đề gồm ${current.questions.length} câu rút ngẫu nhiên. Mỗi câu chọn một đáp án, làm xong bấm “Gửi bài” để máy chấm điểm.`,
    });
    $("#questions").innerHTML = current.questions.map((q, i) => `
      <fieldset class="card" data-q="${q.id}">
        <legend class="sr-only">Câu ${i + 1}</legend>
        <div class="q-num">Câu ${i + 1}${current.monumentId ? "" : ` · ${esc(q.monumentName)}`}</div>
        <p class="q-text">${esc(q.prompt)}</p>
        ${q.choices.map((c, j) => `<label class="choice"><input type="radio" name="q${q.id}" value="${j}"> <span>${"ABCDEF"[j]}. ${esc(c)}</span></label>`).join("")}
      </fieldset>`).join("");
    renderProgress();
    show("quiz");
  }

  function collect() {
    return [...document.querySelectorAll("#questions [data-q]")].map((fs) => {
      const c = fs.querySelector("input:checked");
      return { questionId: Number(fs.dataset.q), choiceIndex: c ? Number(c.value) : null };
    });
  }
  const isBlank = (a) => a.choiceIndex === null;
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
      await renderResult(r);
    } catch (e2) {
      err($("#quiz-error"), e2.message);
    } finally { btn.disabled = false; btn.textContent = "Gửi bài"; }
  });

  // ---------- Kết quả ----------
  const comment = (s) => (s >= 9 ? "Xuất sắc!" : s >= 7 ? "Tốt lắm!" : s >= 5 ? "Đạt. Em xem lại các câu chưa đúng nhé." : "Em đọc lại phần tư liệu rồi làm đề khác nhé.");
  async function renderResult(r) {
    const s = r.score;
    const name = r.monumentName || ALL_NAME;
    const sites = await loadSites();
    document.title = `Kết quả: ${name} — Đất lửa Quảng Trị`;
    $("#result").innerHTML = `
      <header class="kt-hero is-short">${hero(sites, r.monumentId, { eyebrow: "Kết quả", title: name })}</header>
      <div class="jr-wrap kt-body">
      <div class="card score">
        <div><div class="big">${s.score10 == null ? "…" : num(s.score10)}</div><div class="muted">điểm / 10</div></div>
        <div>Đúng <strong>${s.mcqCorrect ?? 0}/${s.mcqTotal ?? 0}</strong> câu trắc nghiệm
             ${s.score10 == null ? "" : `<br>${comment(Number(s.score10))}`}</div>
      </div>
      <p class="actions"><a class="btn" href="?ditich=${esc(r.monumentId || ALL)}">Làm đề khác</a> <a class="btn ghost" href="kiem-tra.html">Chọn di tích khác</a>
        <a class="btn ghost" href="./${r.monumentId ? `#${esc(r.monumentId)}` : ""}">Về triển lãm</a></p>
      <h2>Xem lại từng câu</h2>
      ${r.questions.map((q, i) => `
        <div class="card"><div class="q-num">Câu ${i + 1} ${q.is_correct ? '<span class="badge ok">Đúng</span>' : `<span class="badge no">${q.choice_index == null ? "Bỏ trống" : "Chưa đúng"}</span>`}</div>
          <p class="q-text">${esc(q.prompt)}</p>
          ${q.choices.map((c, j) => `<div class="choice ${j === q.answer_index ? "correct" : j === q.choice_index ? "wrong" : ""}">${"ABCDEF"[j]}. ${esc(c)}${j === q.choice_index ? " <em>(em chọn)</em>" : ""}${j === q.answer_index ? " <em>(đáp án đúng)</em>" : ""}</div>`).join("")}
          ${q.explanation ? `<div class="explain">${md(q.explanation, { linkBase: exhibitBase })}</div>` : ""}
        </div>`).join("")}
      </div>`;
    show("result");
    scrollTo(0, 0);
  }

  init();
})();
