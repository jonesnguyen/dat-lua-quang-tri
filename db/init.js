// Tạo bảng: npm run db:init
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../server/site.js";
import { pool } from "../server/db.js";

const sql = fs.readFileSync(path.join(ROOT, "db", "schema.sql"), "utf8");
try {
  await pool.query(sql);
  console.log("Đã tạo/cập nhật các bảng.");
} catch (err) {
  console.error("Lỗi tạo bảng:", err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
