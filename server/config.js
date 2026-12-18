import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function int(name, fallback) {
  const v = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(v) ? v : fallback;
}

/** Tệp mô hình AI chạy trên máy chủ: LOCAL_MODEL_PATH nếu có, không thì tệp .gguf đầu tiên (theo tên) trong thư mục models/. */
export function findLocalModel(env = process.env, dir = path.join(ROOT, "models")) {
  if (env.LOCAL_MODEL_PATH) return path.resolve(ROOT, env.LOCAL_MODEL_PATH);
  try {
    const file = fs.readdirSync(dir).filter((n) => /\.gguf$/i.test(n)).sort()[0];
    return file ? path.join(dir, file) : "";
  } catch {
    return "";
  }
}

/**
 * Chọn nguồn AI theo AI_PROVIDER:
 * - auto (mặc định): ưu tiên Claude, có khóa API là dùng; không có thì local nếu có tệp mô hình, còn lại basic;
 * - claude: chỉ Claude qua Internet (cần ANTHROPIC_API_KEY), không bao giờ nạp mô hình vào máy chủ: hợp VPS yếu;
 * - local: mô hình chạy ngay trên máy chủ này, không gọi API bên ngoài (cần tệp .gguf);
 * - basic: không dùng mô hình AI, chatbot chỉ dùng câu trả lời soạn sẵn và trích tài liệu;
 * - off: tắt hẳn chatbot.
 */
export function resolveAiProvider({ provider, hasKey, localModelPath }) {
  const p = String(provider || "auto").trim().toLowerCase();
  if (p === "claude" || p === "anthropic") return hasKey ? "claude" : "basic";
  if (p === "local" || p === "offline") return localModelPath ? "local" : "basic";
  if (p === "off" || p === "none") return "off";
  if (p === "basic") return "basic";
  return hasKey ? "claude" : localModelPath && fs.existsSync(localModelPath) ? "local" : "basic";
}

// Card đồ họa cho AI chạy trên máy chủ: auto (mặc định, tự chọn Vulkan/CUDA/Metal), false/cpu (chỉ CPU) hoặc tên cụ thể.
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
  // Địa chỉ lắng nghe. Đứng sau nginx/Apache thì đặt 127.0.0.1 để không ai vào thẳng cổng này từ ngoài.
  host: process.env.HOST || undefined,
  databaseUrl: process.env.DATABASE_URL || "postgres://datlua:datlua@localhost:5432/datlua",
  databaseSsl: process.env.DATABASE_SSL === "true",
  anthropicKeySet,
  model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
  // Mỗi ngày Claude trả lời tối đa chừng này câu của học sinh (0 = không giới hạn); hết lượt thì chatbot dùng câu soạn sẵn
  // và trích tài liệu, không tốn thêm tiền.
  claudeDailyLimit: int("CLAUDE_DAILY_LIMIT", 500),
  // Claude chưa viết được chữ nào sau chừng này giây thì cũng trả lời bằng câu soạn sẵn, không bắt học sinh chờ.
  claudeTimeoutMs: int("CLAUDE_TIMEOUT_SECONDS", 25) * 1000,
  aiProvider: resolveAiProvider({ provider: process.env.AI_PROVIDER, hasKey: anthropicKeySet, localModelPath }),
  /** Có mô hình AI để chấm bài, soạn câu hỏi. */
  get aiEnabled() {
    return this.aiProvider === "claude" || this.aiProvider === "local";
  },
  /** Đã điền khóa Claude nhưng AI_PROVIDER chọn nguồn khác: nhắc người quản trị, kẻo tưởng Claude đang chạy. */
  get claudeKeyUnused() {
    return this.anthropicKeySet && this.aiProvider !== "claude";
  },
  /** Chatbot hoạt động (kể cả khi chỉ có câu trả lời soạn sẵn và trích tài liệu). */
  get chatEnabled() {
    return this.aiProvider !== "off";
  },
  // AI chạy trên máy chủ (node-llama-cpp). Mặc định tự chỉnh theo máy; thường không cần đổi.
  localModelPath,
  localGpu: gpuSetting(process.env.LOCAL_AI_GPU),
  localContextSize: int("LOCAL_AI_CONTEXT", 4096),
  localThreads: int("LOCAL_AI_THREADS", 0), // 0 = tự chọn (tối đa 4 luồng)
  localBatchSize: int("LOCAL_AI_BATCH", 0), // 0 = tự chọn (card đồ họa 512, CPU 128 để đỡ tốn RAM)
  localFlashAttention: { true: true, false: false }[process.env.LOCAL_AI_FLASH_ATTENTION], // bỏ trống = tự chọn
  // Quá chừng này câu đang chờ AI thì trả lời bằng đoạn trích tài liệu ngay, không bắt học sinh chờ.
  localMaxQueue: int("LOCAL_AI_MAX_QUEUE", 3),
  // Một câu chờ AI quá lâu (giây, kể cả lúc xếp hàng) thì cũng chuyển sang đoạn trích tài liệu.
  localTimeoutMs: int("LOCAL_AI_TIMEOUT_SECONDS", 120) * 1000,
  teacherPassword: process.env.TEACHER_PASSWORD || "",
  // Nguồn được phép gọi API (khi trang tĩnh vẫn ở GitHub Pages). Cách nhau bằng dấu phẩy.
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "https://nguyenlam-011.github.io")
    .split(",").map((s) => s.trim()).filter(Boolean),
  // Mỗi học sinh (mã phiên trong trình duyệt) 20 câu / 10 phút. Cả trường thường ra mạng bằng một địa chỉ IP
  // nên giới hạn theo IP phải rộng, nếu không cả lớp bị chặn chung.
  chatLimitPer10Min: int("CHAT_LIMIT_PER_10_MIN", 20),
  chatLimitPerIp: int("CHAT_LIMIT_PER_IP", 600),
  // Bảng vàng, theo một địa chỉ IP (cả trường thường ra mạng chung một IP) mỗi 10 phút: số tên mới ghi lên bảng, và số lần
  // gửi điểm, gỡ tên. Quá mức thì máy học sinh tự nhớ rồi gửi lại sau vài phút, không mất tên hay điểm.
  // Tổ chức cho rất đông học sinh cùng ghi tên trên một mạng thì nâng hai số này.
  boardNewNamesPer10Min: Math.max(1, int("BOARD_NEW_NAMES_PER_10_MIN", 300)),
  boardPostsPer10Min: Math.max(1, int("BOARD_POSTS_PER_10_MIN", 5000)),
  // Mỗi đề: 10 câu trắc nghiệm rút ngẫu nhiên, máy chấm ngay.
  quizMcqCount: int("QUIZ_MCQ_COUNT", 10),
  trustProxy: process.env.TRUST_PROXY === "true",
  // Địa chỉ công khai của trang (vd https://datluaquangtri.vn). Facebook dùng để lấy ảnh và tiêu đề chứng nhận chia sẻ.
  // Bỏ trống thì lấy theo địa chỉ trình duyệt đang mở (sau nginx thì cần TRUST_PROXY=true để nhận đúng https).
  publicUrl: (process.env.PUBLIC_URL || "").trim().replace(/\/+$/, ""),
  // Không bắt buộc: mã ứng dụng Facebook, chỉ để công cụ kiểm tra chia sẻ của Facebook khỏi nhắc.
  facebookAppId: (process.env.FACEBOOK_APP_ID || "").trim(),
};
