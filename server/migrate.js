import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./site.js";
import { backfillCertIdentity } from "./cert-identity.js";

/**
 * Tạo, cập nhật các bảng theo db/schema.sql (chạy lại nhiều lần vẫn an toàn), rồi chuyển dữ liệu của bản trước nếu cần.
 * Dùng cho npm run db:init và lúc máy chủ khởi động (chép bản mới lên máy chủ rồi khởi động lại là đủ).
 */
export async function migrate(pool) {
  await pool.query(fs.readFileSync(path.join(ROOT, "db", "schema.sql"), "utf8"));
  return { certificates: await backfillCertIdentity(pool) };
}
