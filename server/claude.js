// Kết nối Claude API: tạo kết nối, tham số theo từng mô hình, kiểm tra khóa lúc khởi động, đổi lỗi của API thành lời
// giải thích cho người quản trị, giới hạn số câu mỗi ngày. Cấu hình nằm trong .env (ANTHROPIC_API_KEY, CLAUDE_MODEL,
// CLAUDE_DAILY_LIMIT), không bao giờ gửi xuống trình duyệt. Lời nhắc và cách trả lời nằm ở ai.js.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { config } from "./config.js";
import { query } from "./db.js";
import { AiUnavailableError } from "./ai-errors.js";

// Khóa sai, hết tiền, không ra được Internet: chừng này sau mới gọi lại, để học sinh khỏi phải chờ lỗi ở từng câu hỏi.
const RETRY_AFTER_MS = 60_000;

let client = null;
let state = "idle"; // idle (chưa gọi lần nào) | ready | error
let problem = ""; // lý do lỗi gần nhất, chỉ hiện ở trang giáo viên và nhật ký máy chủ
let pausedUntil = 0;

function getClient() {
  if (!config.anthropicKeySet) throw new AiUnavailableError("Máy chủ chưa cấu hình ANTHROPIC_API_KEY.");
  client ??= new Anthropic();
  return client;
}

// Haiku chưa có cơ chế chuyển mô hình dự phòng phía máy chủ khi bị từ chối; các mô hình khác thì bật.
const useFallbacks = (model) => !model.startsWith("claude-haiku");
export function messagesApi(model) {
  const c = getClient();
  return useFallbacks(model)
    ? { api: c.beta.messages, extra: { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }, fmt: betaZodOutputFormat }
    : { api: c.messages, extra: {}, fmt: zodOutputFormat };
}

// Lỗi xảy ra giữa chừng, khi Claude đang viết, chỉ có loại lỗi chứ không có mã HTTP.
const STATUS_OF_TYPE = { rate_limit_error: 429, api_error: 500, timeout_error: 504, overloaded_error: 529 };
const statusOf = (err) => err.status ?? STATUS_OF_TYPE[err.type];
const noCredit = (err) => statusOf(err) === 402 || /credit balance/i.test(err.message);
const usedUp = (err) => /usage limits?|spend limit/i.test(err.message);

/** Lỗi của Claude API viết lại thành câu người quản trị đọc là biết phải làm gì. */
export function explainClaudeError(err) {
  const s = statusOf(err);
  if (noCredit(err)) return "tài khoản Claude API hết tiền, nạp thêm ở https://platform.claude.com/settings/billing";
  if (usedUp(err)) return "đã chạm hạn mức chi tiêu của tài khoản Claude API, xem ở https://platform.claude.com/spending/spend-limits";
  if (s === 401) return "khóa API không đúng hoặc đã bị thu hồi, kiểm tra ANTHROPIC_API_KEY trong .env";
  if (s === 403) return "Claude API từ chối: khóa không có quyền dùng mô hình này hoặc máy chủ đặt ở nước chưa được hỗ trợ";
  if (s === 404) return `không có mô hình "${config.model}", kiểm tra CLAUDE_MODEL trong .env`;
  if (s === 429) return "hỏi nhanh hơn mức tài khoản Claude API cho phép, chờ một lát là dùng lại được";
  if (s >= 500) return "dịch vụ Claude đang quá tải hoặc gặp sự cố, chờ một lát là dùng lại được";
  if (err instanceof Anthropic.APIConnectionError) return "máy chủ này không kết nối được tới Claude API, kiểm tra mạng và tường lửa";
  return err.message;
}

export function claudeWorked() {
  state = "ready";
  problem = "";
  pausedUntil = 0;
}

/** Ghi nhận một lần gọi hỏng. Trả về { problem, busy }: busy là lỗi nhất thời (quá tải, hỏi quá nhanh), câu sau cứ gọi lại. */
export function claudeFailed(err) {
  const s = statusOf(err);
  state = "error";
  problem = explainClaudeError(err);
  // Chỉ tạm ngừng khi lỗi nằm ở khóa, tài khoản, mạng. Lỗi của riêng một câu hỏi (400) thì không, kẻo một câu gửi bậy làm cả lớp mất AI.
  const needsFix = noCredit(err) || usedUp(err) || [401, 403, 404].includes(s) || err instanceof Anthropic.APIConnectionError;
  if (needsFix) pausedUntil = Date.now() + RETRY_AFTER_MS;
  console.error(`Claude: ${problem}${problem === err.message ? "" : ` (${err.message})`}`);
  return { problem, busy: !needsFix && (s === 429 || s >= 500) };
}

export const claudeStatus = () => ({ state, problem });

/** Gọi khi máy chủ khởi động: hỏi thông tin mô hình (không tốn tiền) để biết ngay khóa và đường mạng có dùng được không. */
export async function checkClaude() {
  try {
    const m = await getClient().models.retrieve(config.model, {}, { timeout: 15_000, maxRetries: 1 });
    claudeWorked();
    console.log(`Claude: đã kết nối, mô hình ${m.display_name || m.id}.`);
  } catch (err) {
    claudeFailed(err);
  }
}

/**
 * Số câu Claude đã trả lời hôm nay theo giờ Việt Nam. Đếm từ nhật ký chat nên khởi động lại máy chủ vẫn đúng.
 */
export async function claudeToday() {
  const r = await query(
    `SELECT COUNT(*)::int AS n FROM chat_logs WHERE model LIKE 'claude%'
        AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'`);
  return r.rows[0].n;
}

/** Lúc này có nên gọi Claude không: không đang tạm ngừng vì lỗi và chưa hết CLAUDE_DAILY_LIMIT câu của ngày. */
export async function claudeAvailable() {
  if (Date.now() < pausedUntil) return false;
  if (config.claudeDailyLimit <= 0) return true;
  try {
    return (await claudeToday()) < config.claudeDailyLimit;
  } catch (err) {
    console.error("Claude: tạm không gọi vì không đếm được số câu trong ngày:", err.message);
    return false; // không biết đã dùng bao nhiêu thì không tiêu tiền; học sinh vẫn có câu soạn sẵn
  }
}
