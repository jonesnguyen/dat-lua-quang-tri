import express from "express";
import compression from "compression";
import path from "node:path";
import { config } from "./config.js";
import { pool } from "./db.js";
import { ROOT, isMainModule } from "./site.js";
import { chatRouter } from "./routes/chat.js";
import { quizRouter } from "./routes/quiz.js";
import { teacherRouter } from "./routes/teacher.js";
import { boardRouter } from "./routes/board.js";
import { aiInfo, preloadAi } from "./ai.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  if (config.trustProxy) app.set("trust proxy", 1); // bật khi chạy sau Render/Railway/Nginx để giới hạn tần suất theo IP thật

  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  // Nén gzip trang và tài nguyên; bỏ qua luồng chat (SSE) để chữ hiện ra ngay khi AI trả lời.
  app.use(compression({ filter: (req, res) => !req.path.startsWith("/api/chat") && compression.filter(req, res) }));

  // CORS cho API: chỉ các nguồn trong ALLOWED_ORIGINS (vd trang GitHub Pages cũ) được gọi.
  app.use("/api", (req, res, next) => {
    const origin = req.get("origin");
    if (origin && config.allowedOrigins.includes(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
      res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  app.use("/api", express.json({ limit: "64kb" }));

  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      const ai = aiInfo();
      res.json({ ok: true, db: true, ai: ai.enabled, provider: ai.provider, model: ai.model, ...(ai.state ? { aiState: ai.state, aiDevice: ai.device } : {}) });
    } catch {
      res.status(503).json({ ok: false, db: false });
    }
  });
  app.use("/api", chatRouter);
  app.use("/api", quizRouter);
  app.use("/api", boardRouter);
  app.use("/api/teacher", teacherRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Không có API này." }));

  // Trang tĩnh: chỉ phục vụ những thư mục/file công khai, không lộ server/, db/, .env, node_modules.
  const opts = { maxAge: "1h", index: false };
  // Nội dung di tích (JSON): trình duyệt hỏi lại mỗi lần mở, sửa xong là thấy ngay (không đổi thì chỉ trả 304).
  app.use("/assets/data", express.static(path.join(ROOT, "assets", "data"), { ...opts, maxAge: 0 }));
  app.use("/assets", express.static(path.join(ROOT, "assets"), opts));
  app.use("/web", express.static(path.join(ROOT, "web"), { ...opts, maxAge: 0 }));
  app.get("/", (_req, res) => res.sendFile(path.join(ROOT, "index.html")));
  for (const file of ["style.css", "main.js", "map.js"]) {
    app.get(`/${file}`, (_req, res) => res.sendFile(path.join(ROOT, file)));
  }
  // Hành trình khám phá lịch sử, Nhà sử học trẻ, in mã QR: trang tĩnh nằm cạnh index.html để chạy được cả trên GitHub Pages.
  for (const page of ["di-tich", "nha-su-hoc-tre", "ma-qr"]) {
    app.get([`/${page}`, `/${page}.html`], (_req, res) => res.sendFile(path.join(ROOT, `${page}.html`)));
  }
  app.get(["/kiem-tra", "/kiem-tra.html"], (_req, res) => res.sendFile(path.join(ROOT, "web", "kiem-tra.html")));
  app.get(["/giao-vien", "/giao-vien.html"], (_req, res) => res.sendFile(path.join(ROOT, "web", "giao-vien.html")));

  app.use((err, _req, res, _next) => {
    console.error(err);
    if (res.headersSent) return res.end();
    res.status(500).json({ error: "Máy chủ gặp lỗi, thử lại sau." });
  });
  return app;
}

if (isMainModule(import.meta.url)) {
  createApp().listen(config.port, (err) => {
    if (err) {
      // Express 5 báo lỗi mở cổng qua tham số này. Trên Windows một số dải cổng bị hệ thống giữ (EACCES).
      console.error(`Không mở được cổng ${config.port} (${err.code || err.message}). Đổi PORT trong file .env, ví dụ PORT=8080.`);
      process.exitCode = 1;
      return;
    }
    console.log(`Đất lửa Quảng Trị chạy tại http://localhost:${config.port}`);
    const ai = aiInfo();
    console.log(`AI: ${ai.provider === "claude" ? `Claude (${ai.model})`
      : ai.provider === "local" ? `ngoại tuyến, mô hình ${ai.model} (đang nạp…)`
        : "chưa bật (thêm ANTHROPIC_API_KEY vào .env, hoặc đặt tệp mô hình .gguf vào thư mục models/)"}`);
    preloadAi();
  });
}
