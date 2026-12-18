import crypto from "node:crypto";
import { cleanText, groupKey } from "./board-text.js";

// Chứng nhận chia sẻ: mỗi học sinh, mỗi chứng nhận chỉ một trang đang dùng (server/routes/certificate.js).

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/**
 * Khóa nhận diện "cùng một học sinh, cùng một chứng nhận":
 * - Bảng vàng: bản băm chuỗi của máy đã ghi tên, nên chỉ chính máy ấy thay được chứng nhận Bảng vàng của mình.
 * - Còn lại: loại và mã chứng nhận, họ tên viết thường (giữ dấu: "Lê Văn Tú" khác "Lê Văn Tư"),
 *   lớp và trường viết gọn như Bảng vàng ("Lớp 10A1" = "10a1", "Trường THPT Đông Hà" = "THPT Đông Hà").
 * Không nhận diện theo ngày, huy hiệu hay số dấu ấn: các thứ ấy đổi theo thời gian nhưng vẫn là một chứng nhận.
 */
export function certIdentityKey(c, ownerHash = null) {
  const parts = c.kind === "board" && ownerHash
    ? ["board", ownerHash]
    : [c.kind, c.id, cleanText(c.name).toLowerCase(), groupKey(c.className), groupKey(c.school)];
  return sha256(JSON.stringify(parts));
}

/**
 * Chứng nhận chia sẻ từ bản trước (chưa có identity_key): gom theo học sinh, bản mới nhất làm bản đang dùng,
 * các bản cũ chỉ sang bản ấy. Dòng thầy cô đã gỡ (họ tên đã xóa) để nguyên. Trả về số dòng đã gom.
 * Chứng nhận Bảng vàng cũ không lưu chuỗi của máy nên gom theo họ tên, lớp, trường.
 */
export async function backfillCertIdentity(pool) {
  const r = await pool.query(
    `SELECT id, kind, target, name, class_name, school FROM shared_certificates
      WHERE identity_key IS NULL AND NOT removed ORDER BY created_at, id`);
  if (!r.rowCount) return 0;
  const groups = new Map();
  for (const row of r.rows) {
    const key = certIdentityKey({ kind: row.kind, id: row.target, name: row.name, className: row.class_name, school: row.school });
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row.id);
  }
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    for (const [key, ids] of groups) {
      const live = (await db.query(
        "SELECT id FROM shared_certificates WHERE identity_key = $1 AND replaced_by IS NULL FOR UPDATE", [key])).rows[0];
      const head = live ? live.id : ids[ids.length - 1];
      const older = ids.filter((id) => id !== head);
      if (older.length) {
        await db.query("UPDATE shared_certificates SET identity_key = $1, replaced_by = $2 WHERE id = ANY($3::int[])", [key, head, older]);
      }
      if (!live) await db.query("UPDATE shared_certificates SET identity_key = $1 WHERE id = $2", [key, head]);
    }
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    db.release();
  }
  return r.rowCount;
}
