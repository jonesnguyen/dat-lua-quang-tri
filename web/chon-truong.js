// Ô "Trường" có danh sách gợi ý: bấm vào ô là hiện các trường có cấp THPT trên địa bàn tỉnh Quảng Trị
// (Quảng Bình cũ và Quảng Trị cũ, lấy từ assets/data/truong-thpt.json); gõ vài chữ là lọc, có dấu hay không dấu đều được.
// Chọn một trường thì tên trường điền vào ô. Trường không có trong danh sách thì cứ gõ tên như ô chữ bình thường.
// Áp cho mọi <input data-chon-truong>, kể cả ô vẽ lại sau này (web/nha-su-hoc-tre.js vẽ lại ô chứng nhận).
// Bàn phím theo mẫu combobox của WAI-ARIA: mũi tên lên/xuống để chọn, Enter để điền, Esc để đóng danh sách.
(function () {
  "use strict";

  // ---------- So khớp: không cần trình duyệt, test/chon-truong.test.js chạy thử ----------
  // Bỏ dấu từng chữ một (Đ → d, Ố → o…): chuỗi sau khi bỏ dấu dài đúng bằng chuỗi gốc, nên tô đậm được đúng chỗ khớp.
  const foldChar = (c) => c.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
  const fold = (s) => Array.from(String(s ?? "").normalize("NFC"), foldChar).join("");
  const words = (s) => fold(s).replace(/[^a-z0-9]+/g, " ").trim();
  // Phần loại trường đứng đầu tên: "THPT Minh Hóa" có tên riêng là "Minh Hóa"
  const PREFIX = /^(?:THPT chuyên|THPT|THCS và THPT|PTDTNT THPT|TH, THCS và THPT|Phổ thông liên cấp|Liên cấp Hội nhập Quốc tế)\s+/u;
  const TYPE_WORDS = new Set(["thpt", "thcs", "th", "pt", "ptdtnt", "chuyen", "lien", "cap"]);

  /**
   * "Trường Trung học phổ thông Minh Hóa", "trường thpt minh hoa", "cấp 3 Minh Hóa" cùng thành ["thpt", "minh", "hoa"];
   * "dân tộc nội trú", "PT DTNT", "DTNT" cùng thành "ptdtnt" như trong tên trường.
   */
  function queryTokens(q) {
    const s = ` ${words(q)} `
      .replace(/ trung hoc pho thong /g, " thpt ")
      .replace(/ trung hoc co so /g, " thcs ")
      .replace(/ (?:cap 3|cap ba|c3) /g, " thpt ")
      .replace(/ (?:pho thong )?dan toc noi tru /g, " ptdtnt ")
      .replace(/ pt dtnt /g, " ptdtnt ")
      .replace(/ dtnt /g, " ptdtnt ")
      .replace(/^ truong /, " ");
    return s.trim().split(" ").filter((t) => t && t !== "va");
  }

  /** Danh sách phẳng từ file JSON, kèm chữ không dấu để so khớp. */
  function prepare(data) {
    const list = [];
    for (const g of data?.groups || []) {
      for (const s of g.schools || []) {
        list.push({
          ...s,
          group: g.name,
          hayName: ` ${words(s.name)}`,
          hayKey: ` ${words(s.name.replace(PREFIX, ""))}`,
          hayOld: ` ${words([s.note, ...(s.formerly || [])].join(" "))}`,
          hayPlace: ` ${words(s.place)}`,
        });
      }
    }
    return list;
  }

  /**
   * Mỗi chữ gõ vào phải trùng đầu một chữ trong tên ("minh" khớp "Minh Hóa", "inh" thì không), hoặc trong tên cũ,
   * trường đã sáp nhập ("Trần Thị Tâm" ra THPT Hải Lăng); hoặc cả cụm gõ vào là tên nơi đặt trường
   * ("Đồng Hới" ra các trường ở phường Đồng Hới, nhưng không ra trường ở Nam Đông Hà chỉ vì tên có chữ "Hội").
   * Xếp: tên riêng bắt đầu bằng chữ gõ vào (rank 0), khớp trong tên (1), khớp tên cũ (2), khớp nơi đặt trường (3).
   */
  function search(list, q) {
    const tokens = queryTokens(q);
    if (!tokens.length) return list.map((school) => ({ school, rank: 0 }));
    const lead = tokens.find((t) => !TYPE_WORDS.has(t));
    const kinds = tokens.filter((t) => TYPE_WORDS.has(t));
    const placePhrase = tokens.filter((t) => !TYPE_WORDS.has(t)).join(" ");
    const has = (hay, t) => hay.includes(` ${t}`);
    const out = [];
    list.forEach((school, i) => {
      let rank;
      if (tokens.every((t) => has(school.hayName, t))) rank = lead && !school.hayKey.startsWith(` ${lead}`) ? 1 : 0;
      else if (tokens.every((t) => has(school.hayName, t) || has(school.hayOld, t))) rank = 2;
      else if (placePhrase && kinds.every((t) => has(school.hayName, t)) && has(school.hayPlace, placePhrase)) rank = 3;
      else return;
      out.push({ school, rank, i });
    });
    return out.sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ school, rank }) => ({ school, rank }));
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  /** Tô đậm chỗ khớp: "THPT Minh Hóa" + ["minh"] → "THPT <mark>Minh</mark> Hóa". */
  function highlight(name, tokens) {
    const chars = Array.from(String(name).normalize("NFC"));
    const folded = chars.map(foldChar);
    const on = new Array(chars.length).fill(false);
    const alnum = (c) => /[a-z0-9]/.test(c || "");
    for (const t of tokens) {
      for (let i = 0; i < chars.length; i++) {
        if (alnum(folded[i - 1]) || folded.slice(i, i + t.length).join("") !== t) continue;
        for (let j = i; j < i + t.length; j++) on[j] = true;
      }
    }
    let html = "";
    chars.forEach((c, i) => {
      if (on[i] && !on[i - 1]) html += "<mark>";
      html += esc(c);
      if (on[i] && !on[i + 1]) html += "</mark>";
    });
    return html;
  }

  const api = { fold, queryTokens, prepare, search, highlight };
  window.DLQT_CHON_TRUONG = api;
  if (typeof document === "undefined") return; // chạy thử trong Node: chỉ cần phần so khớp

  // ---------- Danh sách thả xuống ----------
  const SEL = "input[data-chon-truong]";
  const LIST_ID = "ct-list";
  const DATA_URL = new URL("../assets/data/truong-thpt.json", document.currentScript?.src || location.href).href;
  const chevron = (color) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`)}")`;
  const css = `
input.ct-input{padding-right:2.4rem;text-overflow:ellipsis;background-image:${chevron("#6b5d55")};background-repeat:no-repeat;background-position:right .8rem center;background-size:16px 16px}
.jr-sec-dark input.ct-input{background-image:${chevron("#d9cbc1")}}
.ct-pop{position:absolute;z-index:1200;display:flex;flex-direction:column;box-sizing:border-box;background:#fff;color:#1b1512;border:1px solid rgba(23,16,14,.2);border-radius:8px;box-shadow:0 14px 34px rgba(0,0,0,.3);overflow:hidden;font:400 .95rem/1.35 var(--sans,"Be Vietnam Pro","Segoe UI",system-ui,sans-serif);text-align:left}
.ct-pop[hidden]{display:none}
.ct-list{position:relative;flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}
.ct-list:empty{display:none}
.ct-group{position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;gap:.6rem;padding:.4rem .8rem;background:#f3f1ec;border-bottom:1px solid rgba(23,16,14,.1);color:#6b5d55;font-size:.76rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.ct-group span{font-weight:600;letter-spacing:0;text-transform:none}
.ct-opt{display:flex;flex-direction:column;justify-content:center;min-height:44px;padding:.4rem .8rem .4rem .9rem;border-left:3px solid transparent;cursor:pointer}
.ct-opt[aria-selected=true]{background:#fff6d9;border-left-color:#f5b800}
.ct-name{font-weight:600}
.ct-name mark{background:none;color:#8f1219;font-weight:800}
.ct-opt.is-current .ct-name::after{content:" ✓";color:#1f7a4f;font-weight:800}
.ct-hint{color:#6b5d55;font-size:.8rem}
.ct-note{flex:none;margin:0;padding:.5rem .8rem;text-wrap:pretty;border-top:1px solid rgba(23,16,14,.1);background:#faf8f4;color:#6b5d55;font-size:.8rem}
.ct-list:empty+.ct-note{border-top:0}
.ct-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media print{.ct-pop{display:none!important}}`;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);

  const pop = document.createElement("div");
  pop.className = "ct-pop";
  pop.hidden = true;
  pop.innerHTML = `<div class="ct-list" role="listbox" id="${LIST_ID}" aria-label="Trường có cấp THPT ở tỉnh Quảng Trị"></div><p class="ct-note"></p>`;
  const listEl = pop.firstElementChild;
  const noteEl = pop.lastElementChild;
  const live = document.createElement("p");
  live.className = "ct-sr";
  live.setAttribute("aria-live", "polite");
  document.body.append(pop, live);

  let schools = null; // danh sách đã chuẩn bị; [] nếu không tải được (ô vẫn gõ tay như thường)
  let loading = null;
  let input = null; // ô đang mở danh sách
  let query = ""; // "" = hiện cả danh sách (vừa bấm vào ô); khác "" = đang lọc theo chữ đã gõ
  let items = []; // các trường đang hiện, theo thứ tự trên màn hình
  let active = -1; // trường đang tô (phím mũi tên, rê chuột)
  let lastPointer = "";

  function load() {
    loading ||= fetch(DATA_URL, { priority: "low" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => { schools = prepare(data); })
      .catch((err) => { schools = []; console.warn("Chưa tải được danh sách trường:", err); });
    return loading;
  }

  function upgrade(el) {
    if (el.dataset.ctReady) return;
    el.dataset.ctReady = "1";
    el.classList.add("ct-input");
    el.setAttribute("role", "combobox");
    el.setAttribute("aria-autocomplete", "list");
    el.setAttribute("aria-expanded", "false");
    el.setAttribute("aria-controls", LIST_ID);
    el.setAttribute("autocomplete", "off"); // tắt gợi ý tự điền của trình duyệt, kẻo hai danh sách chồng lên nhau
    el.spellcheck = false; // tên trường không có trong từ điển: khỏi gạch đỏ
  }
  const upgradeAll = () => document.querySelectorAll(SEL).forEach(upgrade);

  let announceTimer = 0;
  function announce(text, delay = 0) {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      live.textContent = "";
      requestAnimationFrame(() => { live.textContent = text; });
    }, delay);
  }

  const isCurrent = (s) => input && words(input.value) === words(s.name);

  function optionHtml(s, i, rank, tokens) {
    const hint = [s.place, s.note, rank === 2 && s.formerly?.length ? `tên cũ: ${s.formerly.join(", ")}` : ""].filter(Boolean).join(" · ");
    return `<div class="ct-opt${isCurrent(s) ? " is-current" : ""}" role="option" id="ct-o-${i}" aria-selected="false" data-i="${i}">
      <span class="ct-name">${tokens.length ? highlight(s.name, tokens) : esc(s.name)}</span><span class="ct-hint">${esc(hint)}</span></div>`;
  }

  function render() {
    active = -1;
    input?.removeAttribute("aria-activedescendant");
    if (!schools) {
      listEl.innerHTML = "";
      noteEl.textContent = "Đang tải danh sách trường…";
      return;
    }
    const tokens = query ? queryTokens(query) : [];
    const found = tokens.length ? search(schools, query) : null;
    items = found ? found.map((r) => r.school) : schools;
    if (found) {
      listEl.innerHTML = found.map((r, i) => optionHtml(r.school, i, r.rank, tokens)).join("");
    } else {
      // Cả danh sách, chia theo địa bàn
      const groups = [];
      schools.forEach((s, i) => {
        if (groups.at(-1)?.name !== s.group) groups.push({ name: s.group, html: [] });
        groups.at(-1).html.push(optionHtml(s, i, 0, []));
      });
      listEl.innerHTML = groups.map((g, k) => `<div role="group" aria-labelledby="ct-g-${k}">
        <div class="ct-group" id="ct-g-${k}" role="presentation">Địa bàn ${esc(g.name)} <span>${g.html.length} trường</span></div>${g.html.join("")}</div>`).join("");
    }
    noteEl.textContent = items.length
      ? "Không thấy trường của bạn? Cứ gõ tên trường."
      : "Không có trong danh sách gợi ý. Bạn cứ ghi tên trường như đang gõ.";
    if (found) announce(items.length ? `Có ${items.length} trường khớp.` : "Không có trong danh sách gợi ý, bạn cứ ghi tên trường.", 600);
  }

  const optionEl = (i) => document.getElementById(`ct-o-${i}`);
  const currentIndex = () => items.findIndex(isCurrent);

  /** Cuộn trong danh sách cho thấy trường thứ i, chừa chỗ cho dòng tên địa bàn dính ở trên. */
  function reveal(i, center) {
    const el = optionEl(i);
    if (!el) return;
    const head = el.parentElement.querySelector(".ct-group")?.offsetHeight || 0;
    const top = el.offsetTop - head;
    const bottom = el.offsetTop + el.offsetHeight;
    if (center) listEl.scrollTop = el.offsetTop - (listEl.clientHeight - el.offsetHeight) / 2;
    else if (top < listEl.scrollTop) listEl.scrollTop = top;
    else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight;
  }

  function setActive(i, scroll = true) {
    optionEl(active)?.setAttribute("aria-selected", "false");
    active = i;
    const el = optionEl(i);
    if (!el) {
      active = -1;
      input?.removeAttribute("aria-activedescendant");
      return;
    }
    el.setAttribute("aria-selected", "true");
    input?.setAttribute("aria-activedescendant", el.id);
    if (scroll) reveal(i);
  }

  function move(step) {
    if (!items.length) return;
    if (active < 0) {
      const cur = currentIndex();
      setActive(step > 0 ? (cur >= 0 ? cur : 0) : items.length - 1);
    } else if (active + step < 0) setActive(-1); // lên quá trường đầu: về lại ô chữ
    else setActive(Math.min(active + step, items.length - 1));
  }

  function open(el, all) {
    if (schools && !schools.length) return; // không tải được danh sách: ô chữ bình thường
    input = el;
    query = all ? "" : el.value;
    pop.hidden = false;
    el.setAttribute("aria-expanded", "true");
    render();
    place();
    if (!query) {
      const cur = currentIndex();
      if (cur >= 0) reveal(cur, true);
      else listEl.scrollTop = 0;
    }
    if (!schools) {
      load().then(() => {
        if (input !== el || pop.hidden) return;
        if (!schools.length) { close(); return; }
        render();
        place();
      });
    }
    if (all) announce("Đã mở danh sách trường. Gõ để lọc, dùng phím mũi tên để chọn, hoặc tự ghi tên trường.", 300);
  }

  function close() {
    if (input) {
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
    pop.hidden = true;
    input = null;
    active = -1;
    clearTimeout(announceTimer);
  }

  function choose(i) {
    const s = items[i];
    const el = input;
    if (!s || !el) return;
    el.value = s.name;
    // Báo cho mã khác của trang như khi người dùng tự gõ
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    close();
    announce(`Đã chọn ${s.name}.`);
    if (lastPointer === "touch") el.blur(); // điện thoại: chọn xong thì cất bàn phím
    else el.setSelectionRange?.(el.value.length, el.value.length);
  }

  /** Đặt danh sách ngay dưới ô (hoặc ngay trên, khi bàn phím điện thoại chiếm phần dưới màn hình). */
  function place() {
    if (pop.hidden || !input) return;
    if (!input.isConnected) { close(); return; }
    const r = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const vTop = vv ? vv.offsetTop : 0;
    const vLeft = vv ? vv.offsetLeft : 0;
    const vH = vv ? vv.height : window.innerHeight;
    const vW = vv ? vv.width : document.documentElement.clientWidth;
    const bar = document.querySelector(".jr-top"); // thanh trên cùng dính đầu trang
    const top0 = Math.max(vTop, bar ? bar.getBoundingClientRect().bottom : 0);
    const below = vTop + vH - r.bottom - 8;
    const above = r.top - top0 - 8;
    const width = Math.min(Math.max(r.width, 300), vW - 16);
    const left = Math.min(Math.max(r.left, vLeft + 8), vLeft + vW - width - 8);
    const down = below >= 220 || below >= above;
    pop.style.width = `${width}px`;
    pop.style.maxHeight = `${Math.max(140, Math.min(380, down ? below : above))}px`;
    const y = down ? r.bottom + 4 : r.top - 4 - pop.offsetHeight;
    pop.style.left = `${left + window.scrollX}px`;
    pop.style.top = `${y + window.scrollY}px`;
  }
  let placing = 0;
  const schedulePlace = () => {
    if (pop.hidden || placing) return;
    placing = requestAnimationFrame(() => { placing = 0; place(); });
  };

  // ---------- Sự kiện (gắn một lần trên cả trang, ô vẽ lại vẫn chạy) ----------
  document.addEventListener("focusin", (e) => {
    if (!e.target.matches?.(SEL)) return;
    upgrade(e.target);
    open(e.target, true);
  });
  document.addEventListener("focusout", (e) => {
    if (e.target === input) close();
  });
  document.addEventListener("click", (e) => {
    if (e.target.matches?.(SEL) && e.target !== input && document.activeElement === e.target) open(e.target, true);
  });
  document.addEventListener("input", (e) => {
    if (!e.isTrusted || !e.target.matches?.(SEL) || document.activeElement !== e.target) return;
    if (input !== e.target) open(e.target, false);
    query = e.target.value.trim() ? e.target.value : "";
    render();
    place();
    listEl.scrollTop = 0;
  });
  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if (!el.matches?.(SEL) || e.isComposing || e.keyCode === 229) return;
    const shown = input === el && !pop.hidden;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!shown) open(el, true);
      if (!e.altKey) move(1);
    } else if (e.key === "ArrowUp" && shown) {
      e.preventDefault();
      if (e.altKey) close();
      else move(-1);
    } else if (e.key === "Enter" && shown) {
      if (active >= 0) {
        e.preventDefault(); // không gửi biểu mẫu, chỉ điền tên trường
        choose(active);
      } else close();
    } else if (e.key === "Escape" && shown) {
      e.preventDefault();
      close();
    } else if (e.key === "Tab" && shown) close();
  });

  // Bấm vào danh sách không làm ô mất con trỏ (nếu không, danh sách đóng trước khi kịp chọn)
  pop.addEventListener("mousedown", (e) => e.preventDefault());
  pop.addEventListener("pointerdown", (e) => { lastPointer = e.pointerType; });
  pop.addEventListener("click", (e) => {
    const opt = e.target.closest(".ct-opt");
    if (opt) choose(Number(opt.dataset.i));
  });
  pop.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const opt = e.target.closest(".ct-opt");
    if (opt && Number(opt.dataset.i) !== active) setActive(Number(opt.dataset.i), false);
  });

  window.addEventListener("resize", schedulePlace);
  window.addEventListener("scroll", schedulePlace, { passive: true });
  window.visualViewport?.addEventListener("resize", schedulePlace);
  window.visualViewport?.addEventListener("scroll", schedulePlace);
  // Trang vẽ lại ô (tiến trình đổi): gắn vai trò cho ô mới; ô đang mở danh sách bị thay thì đóng danh sách
  new MutationObserver(() => {
    upgradeAll();
    if (input && !input.isConnected) close();
  }).observe(document.body, { childList: true, subtree: true });

  upgradeAll();
  load(); // tải sẵn (chừng 7 KB) để bấm vào ô là có ngay danh sách
})();
