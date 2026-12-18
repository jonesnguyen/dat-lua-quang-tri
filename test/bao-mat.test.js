// Kiểm tra an toàn chung: tiêu đề bảo mật, lỗi do yêu cầu gửi lên, IP thật của học sinh khi trang chạy sau Cloudflare.
// Không cần cơ sở dữ liệu.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { isCloudflare, useRealClientIp } from "../server/client-ip.js";

process.env.AI_PROVIDER = "off";
const { createApp } = await import("../server/index.js");
const { pool } = await import("../server/db.js");
const server = createApp().listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
after(async () => {
  server.close();
  await pool.end();
});
const port = server.address().port;

/** Gửi thẳng bằng node:http (fetch tự sửa một số thứ, vd không cho gửi đường dẫn mã hóa sai). */
function send(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers: body === undefined ? headers : { ...headers, "Content-Length": Buffer.byteLength(body) } }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

test("trang không cho trang khác nhúng vào khung (chống lừa bấm nút)", async () => {
  for (const path of ["/", "/nha-su-hoc-tre.html", "/di-tich.html?id=thanh-co", "/giao-vien", "/api/khong-co"]) {
    const r = await send("GET", path);
    assert.equal(r.headers["x-frame-options"], "SAMEORIGIN", path);
    assert.match(r.headers["content-security-policy"], /frame-ancestors 'self'/, path);
    assert.equal(r.headers["x-content-type-options"], "nosniff", path);
    assert.equal(r.headers["x-powered-by"], undefined, path);
  }
});

test("yêu cầu gửi lên sai: trả 400/413 với câu báo ngắn, không lộ chi tiết lỗi máy chủ", async () => {
  const json = { "Content-Type": "application/json" };
  const broken = await send("POST", "/api/bang-vang", { headers: json, body: '{"token": "aa", "name": ' });
  assert.equal(broken.status, 400);
  assert.deepEqual(JSON.parse(broken.body), { error: "Dữ liệu gửi lên không đúng định dạng." });
  const big = await send("POST", "/api/chung-nhan", { headers: json, body: JSON.stringify({ name: "A".repeat(70000) }) });
  assert.equal(big.status, 413);
  assert.deepEqual(JSON.parse(big.body), { error: "Dữ liệu gửi lên quá lớn." });
  const badUri = await send("GET", "/chung-nhan/%E0%A4%A");
  assert.equal(badUri.status, 400, "đường dẫn mã hóa sai");
  for (const r of [broken, big, badUri]) assert.doesNotMatch(r.body, /SyntaxError|at \w+ \(|node_modules|[A-Z]:\\/);
});

test("sau Cloudflare: lấy IP thật của học sinh từ CF-Connecting-IP, nhưng chỉ khi yêu cầu đúng là từ Cloudflare đi vào", () => {
  for (const ip of ["173.245.48.1", "104.16.0.10", "162.159.1.2", "::ffff:172.64.1.1", "2606:4700:10::6816:1", "2a06:98c1::1"]) {
    assert.equal(isCloudflare(ip), true, ip);
  }
  for (const ip of ["127.0.0.1", "::1", "10.0.0.5", "192.168.1.20", "8.8.8.8", "113.161.1.1", "2001:db8::1", "", undefined, "abc"]) {
    assert.equal(isCloudflare(ip), false, String(ip));
  }
  const run = (ip, cf) => {
    const req = { ip, get: (h) => (h.toLowerCase() === "cf-connecting-ip" ? cf : undefined) };
    let passed = false;
    useRealClientIp(req, {}, () => { passed = true; });
    assert.ok(passed);
    return req.ip;
  };
  assert.equal(run("162.158.10.20", "113.161.5.6"), "113.161.5.6", "đi qua Cloudflare: IP thật của học sinh");
  assert.equal(run("162.158.10.20", "2402:800:1::5"), "2402:800:1::5");
  assert.equal(run("113.161.5.6", "1.2.3.4"), "113.161.5.6", "gọi thẳng máy chủ, tự ghi CF-Connecting-IP: bỏ qua");
  assert.equal(run("127.0.0.1", "1.2.3.4"), "127.0.0.1");
  assert.equal(run("162.158.10.20", "không phải IP"), "162.158.10.20", "tiêu đề không phải địa chỉ IP: bỏ qua");
  assert.equal(run("162.158.10.20", undefined), "162.158.10.20");
});
