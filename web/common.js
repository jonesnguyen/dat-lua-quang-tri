(function () {
  const base = () => (window.DLQT_API_BASE || "").replace(/\/$/, "");

  async function api(path, { method = "GET", body, token } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(base() + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new Error("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Lỗi ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Markdown tối giản và an toàn: **đậm**, [chữ](#id hoặc https://), xuống dòng, gạch đầu dòng.
  // Mốc trơ trọi [#id], hoặc [id] trùng một mục trên trang (mô hình nhỏ đôi khi viết vậy), cũng thành liên kết.
  function md(text, { linkBase = "" } = {}) {
    const inline = (h) => h
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]]+)\]\((#[A-Za-z0-9_-]+|https?:\/\/[^\s)]+)\)/g, (_m, label, href) => {
        const url = href.startsWith("#") ? linkBase + href : href;
        const ext = href.startsWith("http") ? ' target="_blank" rel="noopener"' : "";
        return `<a href="${url}"${ext}>${label}</a>`;
      })
      .replace(/\[(#?)([A-Za-z][A-Za-z0-9_-]*)\](?!\()/g, (m, hash, id) => {
        const el = document.getElementById(id);
        if (!hash && !el) return m;
        const title = el?.querySelector("h2, h3")?.textContent.trim();
        return `<a href="${linkBase}#${id}">${title ? esc(title) : `mục #${id}`}</a>`;
      });
    const out = [];
    let inList = false;
    for (const line of esc(text).split("\n")) {
      const item = line.match(/^\s*[-•*]\s+(.*)$/);
      if (item) {
        if (!inList) { out.push("<ul>"); inList = true; }
        out.push(`<li>${inline(item[1])}</li>`);
      } else {
        if (inList) { out.push("</ul>"); inList = false; }
        out.push(inline(line) + "<br>");
      }
    }
    if (inList) out.push("</ul>");
    return out.join("").replace(/(<br>)+$/, "");
  }

  window.DLQT = { api, esc, md, base };
})();
