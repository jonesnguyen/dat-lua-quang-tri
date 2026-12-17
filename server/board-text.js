// Xử lý chữ học sinh tự gõ cho Bảng vàng tuổi trẻ Quảng Trị (server/routes/board.js).
// Để riêng, không dính cơ sở dữ liệu, cho dễ kiểm thử.

/** Chuẩn Unicode NFC, bỏ ký tự điều khiển và ký tự vô hình (chữ viết ngược, khoảng trắng không bề rộng…), gộp khoảng trắng. */
export const cleanText = (s) => String(s ?? "").normalize("NFC").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim();

/** Viết gọn để gom nhóm: "Lớp 10A1" = "10a1"; "Trường THPT Đông Hà" = "THPT Đông Hà" = "Trung học phổ thông Đông Hà". */
export function groupKey(s) {
  return cleanText(s).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d")
    .replace(/\btrung hoc pho thong\b/g, "thpt")
    .replace(/\btrung hoc co so\b/g, "thcs")
    .replace(/\bpho thong dan toc noi tru\b/g, "ptdtnt")
    .replace(/^(?:truong|lop)(?![a-z])/, "")
    .replace(/[^a-z0-9]+/g, "");
}

// Lọc thô vài từ tục rõ nghĩa (đúng dấu, đứng riêng thành từ): gặp thì vẫn lưu nhưng ẩn, chờ thầy cô xem.
// Không thay được việc thầy cô kiểm tra bảng: viết không dấu hay lách chữ thì không bắt được.
const RUDE = ["địt", "đụ", "lồn", "buồi", "cặc", "đéo", "đĩ", "đm", "đmm", "đcm", "vcl", "vkl", "clgt",
  "óc chó", "chó đẻ", "mẹ mày", "fuck", "fucking", "shit", "bitch", "dick", "pussy"];
const RUDE_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${RUDE.join("|")})(?![\\p{L}\\p{N}])`, "iu");
export const isRude = (...texts) => texts.some((t) => RUDE_RE.test(cleanText(t)));
