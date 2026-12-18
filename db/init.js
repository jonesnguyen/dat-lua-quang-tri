// Tạo bảng: npm run db:init (máy chủ cũng tự làm việc này mỗi lần khởi động, server/migrate.js)
import { pool } from "../server/db.js";
import { migrate } from "../server/migrate.js";

try {
  const r = await migrate(pool);
  console.log("Đã tạo/cập nhật các bảng.");
  if (r.certificates) console.log(`Đã gom ${r.certificates} chứng nhận chia sẻ cũ theo từng học sinh.`);
} catch (err) {
  console.error("Lỗi tạo bảng:", err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
