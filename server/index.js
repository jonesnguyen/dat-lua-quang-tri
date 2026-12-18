import express from "express";
import compression from "compression";
import path from "node:path";
import { config } from "./config.js";
import { pool } from "./db.js";
import { ROOT, isMainModule } from "./site.js";
import { ROOT_FILES, sendPage } from "./pages.js";
import { chatRouter } from "./routes/chat.js";
import { quizRouter } from "./routes/quiz.js";
import { teacherRouter } from "./routes/teacher.js";
import { boardRouter } from "./routes/board.js";
import { certApiRouter, certPageRouter } from "./routes/certificate.js";
import { aiInfo, preloadAi } from "./ai.js";
import { stopLocal } from "./local-llm.js";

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
      res.json({ ok: true, db: true, chat: config.chatEnabled, ai: ai.enabled, provider: ai.provider, model: ai.model, ...(ai.state ? { aiState: ai.state, aiDevice: ai.device } : {}) });
    } catch {
      res.status(503).json({ ok: false, db: false });
    }
  });
  app.use("/api", chatRouter);
  app.use("/api", quizRouter);
  app.use("/api", boardRouter);
  app.use("/api", certApiRouter);
  app.use("/api/teacher", teacherRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Không có API này." }));

  // Trang tĩnh: chỉ phục vụ những thư mục/file công khai, không lộ server/, db/, .env, node_modules.
  const opts = { maxAge: "1h", index: false };
  // Nội dung di tích (JSON): trình duyệt hỏi lại mỗi lần mở, sửa xong là thấy ngay (không đổi thì chỉ trả 304).
  app.use("/assets/data", express.static(path.join(ROOT, "assets", "data"), { ...opts, maxAge: 0 }));
  app.use("/assets", express.static(path.join(ROOT, "assets"), opts));
  app.use("/web", express.static(path.join(ROOT, "web"), { ...opts, maxAge: 0 }));
  for (const file of ROOT_FILES) {
    app.get(`/${file}`, (_req, res) => res.sendFile(path.join(ROOT, file)));
  }
  // Các trang HTML: máy chủ gắn mã phiên bản vào CSS/JS (server/pages.js), cập nhật xong là trình duyệt tải bản mới,
  // không phải tự đổi ?v= trong HTML.
  app.get("/", sendPage("index.html"));
  // Hành trình khám phá lịch sử, Nhà sử học trẻ, in mã QR: trang tĩnh nằm cạnh index.html để chạy được cả trên GitHub Pages.
  for (const page of ["di-tich", "nha-su-hoc-tre", "ma-qr"]) {
    app.get([`/${page}`, `/${page}.html`], sendPage(`${page}.html`));
  }
  // Trang chứng nhận chia sẻ lên Facebook (có ảnh, tiêu đề mang họ tên học sinh)
  app.use(certPageRouter);
  app.get(["/kiem-tra", "/kiem-tra.html"], sendPage("web/kiem-tra.html"));
  app.get(["/giao-vien", "/giao-vien.html"], sendPage("web/giao-vien.html"));

  app.use((err, _req, res, _next) => {
    console.error(err);
    if (res.headersSent) return res.end();
    res.status(500).json({ error: "Máy chủ gặp lỗi, thử lại sau." });
  });
  return app;
}

if (isMainModule(import.meta.url)) {
  const server = createApp().listen(config.port, config.host, (err) => {
    if (err) {
      // Express 5 báo lỗi mở cổng qua tham số này. Trên Windows một số dải cổng bị hệ thống giữ (EACCES).
      console.error(`Không mở được cổng ${config.port} (${err.code || err.message}). Đổi PORT trong file .env, ví dụ PORT=8080.`);
      process.exitCode = 1;
      return;
    }
    console.log(`Đất lửa Quảng Trị chạy tại http://localhost:${config.port}`);
    const ai = aiInfo();
    console.log(`AI: ${ai.provider === "claude" ? `Claude (${ai.model}), đang thử kết nối…`
      : ai.provider === "local" ? `chạy trên máy chủ này, mô hình ${ai.model} (đang nạp…)`
        : ai.provider === "basic" ? "chưa có; chatbot dùng câu trả lời soạn sẵn và trích tài liệu (điền ANTHROPIC_API_KEY trong .env để dùng Claude, hoặc tải mô hình chạy trên máy: npm run ai:model)"
          : "đã tắt (AI_PROVIDER=off)"}`);
    if (config.claudeKeyUnused) console.log("Đã có khóa Claude API nhưng AI_PROVIDER trong .env chọn nguồn khác nên chưa dùng. Muốn dùng Claude: đặt AI_PROVIDER=claude rồi khởi động lại.");
    preloadAi();
  });
  // Tắt máy chủ: ngừng nhận kết nối mới, dừng tiến trình AI, đợi các yêu cầu dở tối đa 5 giây.
  let closing = false;
  for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
    process.on(sig, () => {
      if (closing) return process.exit(1);
      closing = true;
      stopLocal();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 5000).unref();
    });
  }
}
