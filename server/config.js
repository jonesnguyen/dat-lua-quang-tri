import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function int(name, fallback) {
  const v = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(v) ? v : fallback;
}

/** Tệp mô hình AI ngoại tuyến: LOCAL_MODEL_PATH nếu có, không thì tệp .gguf đầu tiên (theo tên) trong thư mục models/. */
export function findLocalModel(env = process.env, dir = path.join(ROOT, "models")) {
  if (env.LOCAL_MODEL_PATH) return path.resolve(ROOT, env.LOCAL_MODEL_PATH);
  try {
    const file = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".gguf")).sort()[0];
    return file ? path.join(dir, file) : "";
  } catch {
    return "";
  }
}

/**
 * Chọn nguồn AI theo AI_PROVIDER:
 * - claude: Claude qua Internet (cần ANTHROPIC_API_KEY);
 * - local: mô hình ngoại tuyến chạy ngay trên máy chủ (cần tệp .gguf);
 * - off: tắt AI;
 * - auto (mặc định): có khóa API thì dùng Claude, không có thì dùng mô hình ngoại tuyến nếu có tệp, còn lại tắt.
 */
export function resolveAiProvider({ provider, hasKey, localModelPath }) {
  const p = String(provider || "auto").trim().toLowerCase();
  if (p === "claude" || p === "anthropic") return hasKey ? "claude" : "off";
  if (p === "local" || p === "offline") return localModelPath ? "local" : "off";
  if (p === "off" || p === "none") return "off";
  return hasKey ? "claude" : localModelPath && fs.existsSync(localModelPath) ? "local" : "off";
}

// Card đồ họa cho AI ngoại tuyến: auto (mặc định, tự chọn Vulkan/CUDA/Metal), false/cpu (chỉ CPU) hoặc tên cụ thể.
function gpuSetting(v) {
  const s = String(v || "auto").trim().toLowerCase();
  if (["false", "0", "off", "cpu", "no"].includes(s)) return false;
  return ["vulkan", "cuda", "metal"].includes(s) ? s : "auto";
}

// Khóa API chỉ đọc từ biến môi trường trên máy chủ, không bao giờ gửi xuống trình duyệt.
const anthropicKeySet = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const localModelPath = findLocalModel();

export const config = {
  port: int("PORT", 3000),
  databaseUrl: process.env.DATABASE_URL || "postgres://datlua:datlua@localhost:5432/datlua",
  databaseSsl: process.env.DATABASE_SSL === "true",
  anthropicKeySet,
  model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
  aiProvider: resolveAiProvider({ provider: process.env.AI_PROVIDER, hasKey: anthropicKeySet, localModelPath }),
  get aiEnabled() {
    return this.aiProvider !== "off";
  },
  // AI ngoại tuyến (node-llama-cpp). Mặc định đã chỉnh cho máy văn phòng/laptop; thường không cần đổi.
  localModelPath,
  localGpu: gpuSetting(process.env.LOCAL_AI_GPU),
  localContextSize: int("LOCAL_AI_CONTEXT", 8192),
  localThreads: int("LOCAL_AI_THREADS", 0), // 0 = tự chọn (tối đa 4 luồng)
  // Trên card đồ họa tích hợp Intel (Vulkan), tắt flash attention nhanh hơn gần gấp đôi.
  localFlashAttention: process.env.LOCAL_AI_FLASH_ATTENTION === "true",
  localMaxQueue: int("LOCAL_AI_MAX_QUEUE", 8),
  // Nộp bài: chờ AI chấm tự luận tối đa chừng này giây, quá thì trả kết quả trước, AI chấm xong sẽ tự cập nhật điểm.
  gradeWaitMs: int("GRADE_WAIT_SECONDS", 45) * 1000,
  teacherPassword: process.env.TEACHER_PASSWORD || "",
  // Nguồn được phép gọi API (khi trang tĩnh vẫn ở GitHub Pages). Cách nhau bằng dấu phẩy.
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "https://nguyenlam-011.github.io")
    .split(",").map((s) => s.trim()).filter(Boolean),
  chatLimitPer10Min: int("CHAT_LIMIT_PER_10_MIN", 20),
  // Mỗi đề: 10 câu trắc nghiệm rút ngẫu nhiên, máy chấm ngay. Đặt QUIZ_ESSAY_COUNT lớn hơn 0 nếu muốn thêm câu tự luận cho AI chấm.
  quizMcqCount: int("QUIZ_MCQ_COUNT", 10),
  quizEssayCount: int("QUIZ_ESSAY_COUNT", 0),
  trustProxy: process.env.TRUST_PROXY === "true",
};
