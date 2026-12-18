// Ô "Trường" có danh sách các trường THPT trong tỉnh (assets/data/truong-thpt.json, web/chon-truong.js):
// dữ liệu đúng khuôn, tìm không dấu ra đúng trường, trường đã sáp nhập tìm theo tên cũ, trang gắn đúng ô.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../server/site.js";
import { groupKey } from "../server/board-text.js";
import { createApp } from "../server/index.js";
import { pool } from "../server/db.js";

const data = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "data", "truong-thpt.json"), "utf8"));
const all = data.groups.flatMap((g) => g.schools);
const names = all.map((s) => s.name);
const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web", "chon-truong.js"), "utf8"), box);
const C = box.window.DLQT_CHON_TRUONG;
const list = C.prepare(data);
const found = (q) => Array.from(C.search(list, q), (r) => r.school.name);

test("danh sách trường: hai địa bàn, tên đúng khuôn, không trùng, xếp theo tên riêng", () => {
  assert.deepEqual(data.groups.map((g) => g.name), ["Quảng Bình cũ", "Quảng Trị cũ"]);
  assert.ok(all.length >= 50, `chỉ có ${all.length} trường`);
  const kinds = /^(?:THPT chuyên |THPT |THCS và THPT |PTDTNT THPT |TH, THCS và THPT |Phổ thông liên cấp |Liên cấp )\S/u;
  for (const s of all) {
    assert.match(s.name, kinds, s.name);
    assert.equal(s.name, s.name.normalize("NFC").replace(/\s+/g, " ").trim(), s.name);
    assert.ok(s.name.length <= 100, s.name); // ô Trường nhận tối đa 100 ký tự
    assert.match(s.place, /^(?:Xã|Phường) \p{Lu}/u, s.name);
    for (const old of s.formerly || []) assert.ok(!names.includes(old), `${s.name}: tên cũ ${old} vẫn là một trường`);
  }
  // Bảng vàng gom trường theo groupKey: hai trường khác nhau không được thành một
  assert.equal(new Set(all.map((s) => groupKey(s.name))).size, all.length);
  const coll = new Intl.Collator("vi", { sensitivity: "base" });
  const key = (n) => n.replace(/^(?:THPT chuyên|THPT|THCS và THPT|PTDTNT THPT|TH, THCS và THPT|Phổ thông liên cấp|Liên cấp Hội nhập Quốc tế)\s+/u, "");
  for (const g of data.groups) {
    const order = g.schools.map((s) => s.name);
    const sorted = [...order].sort((a, b) => coll.compare(key(a), key(b)) || coll.compare(a, b));
    assert.deepEqual(order, sorted, `${g.name}: chưa xếp theo tên riêng`);
  }
});

test("danh sách theo sắp xếp trường năm học 2026–2027: trường đã sáp nhập chỉ còn là tên cũ", () => {
  for (const n of ["THPT Minh Hóa", "THPT chuyên Võ Nguyên Giáp", "THPT chuyên Lê Quý Đôn", "THPT Đông Hà", "THPT Lê Lợi",
    "THPT Quảng Trị", "THCS và THPT Cửa Tùng", "PTDTNT THPT Nam Quảng Trị", "THPT Lê Quý Đôn", "THPT Đakrông"]) {
    assert.ok(names.includes(n), `thiếu ${n}`);
  }
  const merged = { "THPT Trần Thị Tâm": "THPT Hải Lăng", "THPT Nguyễn Huệ": "THPT Quảng Trị", "THPT Lê Thế Hiếu": "THPT Cam Lộ",
    "THPT Nguyễn Hữu Cảnh": "THPT Quảng Ninh", "THPT Phan Bội Châu": "THPT Lê Trực", "THPT Số 2 Lê Lợi": "THPT Lê Hồng Phong",
    "THPT Nguyễn Hữu Thận": "THPT Triệu Phong", "THPT Chu Văn An": "THPT Vĩnh Định", "THCS và THPT Bến Hải": "THPT Vĩnh Linh" };
  for (const [old, now] of Object.entries(merged)) {
    assert.ok(!names.includes(old), `${old} đã sáp nhập, không còn là một trường`);
    // "THPT Chu Văn An": THCS và THPT Chu Văn An (Đồng Hới) đúng tên nên đứng trước, THPT Vĩnh Định ngay sau
    assert.ok(found(old).slice(0, 2).includes(now), `gõ "${old}" phải ra ${now}: ${found(old).join(", ")}`);
  }
  for (const old of ["THPT Số 1 Lê Lợi", "THPT Thị xã Quảng Trị", "THPT Cửa Tùng"]) assert.ok(!names.includes(old), old);
});

test("tìm trường: không dấu, chữ hoa, gõ đủ chữ \"Trường Trung học phổ thông\" đều ra đúng trường", () => {
  for (const q of ["minh hoa", "MINH HÓA", "Minh Hoá", "thpt minh hoa", "Trường THPT Minh Hóa", "trường trung học phổ thông minh hóa", "cấp 3 minh hóa"]) {
    assert.equal(found(q)[0], "THPT Minh Hóa", q);
  }
  assert.deepEqual(found("chuyên"), ["THPT chuyên Võ Nguyên Giáp", "THPT chuyên Lê Quý Đôn"]);
  for (const q of ["dân tộc nội trú", "DTNT", "pt dtnt", "PTDTNT"]) assert.equal(found(q).length, 2, q);
  assert.deepEqual(found("le loi").slice(0, 2), ["THPT Lê Lợi", "THPT Lê Hồng Phong"], "đúng tên đứng trước, tên cũ đứng sau");
  // Chữ gõ vào phải trùng đầu một chữ trong tên: "inh" không khớp "Minh", "Vinh", "Ninh"
  assert.deepEqual(found("inh"), []);
  assert.deepEqual(found("xyz"), []);
  // Tên nơi đặt trường: cả cụm, không ghép lẻ chữ ("Đồng Hới" không ra trường ở Nam Đông Hà có chữ "Hội nhập")
  const dh = found("đồng hới");
  assert.equal(dh[0], "THPT Đồng Hới");
  assert.ok(dh.includes("THPT Phan Đình Phùng") && !dh.some((n) => /iSchool/.test(n)), dh.join(", "));
  // Ô còn trống: cả danh sách, đúng thứ tự trong file
  assert.deepEqual(found(""), names);
});

test("tô đậm chỗ khớp, không chèn được mã HTML", () => {
  assert.equal(C.highlight("THPT Minh Hóa", C.queryTokens("minh hoa")), "THPT <mark>Minh</mark> <mark>Hóa</mark>");
  assert.equal(C.highlight("<b>Đông</b> Hà", ["dong"]), "&lt;b&gt;<mark>Đông</mark>&lt;/b&gt; Hà");
  assert.equal(C.highlight("THPT Đông Hà", ["ha"]), "THPT Đông <mark>Hà</mark>", "chỉ khớp đầu chữ");
});

test("trang Nhà sử học trẻ gắn danh sách vào cả hai ô Trường; máy chủ trả file danh sách", async () => {
  const page = fs.readFileSync(path.join(ROOT, "nha-su-hoc-tre.html"), "utf8");
  assert.match(page, /<script src="web\/chon-truong\.js" defer><\/script>/);
  const js = fs.readFileSync(path.join(ROOT, "web", "nha-su-hoc-tre.js"), "utf8");
  assert.match(js, /<input id="bv-truong"[^>]*\sdata-chon-truong[\s>]/, "ô Trường của Bảng vàng");
  assert.match(js, /field\("school",[^)]*data-chon-truong/, "ô Trường của Chứng nhận");

  const server = createApp().listen(0);
  after(() => { server.close(); pool.end(); });
  await new Promise((r) => server.once("listening", r));
  const res = await fetch(`http://127.0.0.1:${server.address().port}/assets/data/truong-thpt.json`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /application\/json/);
  assert.match(res.headers.get("cache-control"), /max-age=0/, "sửa danh sách phải thấy ngay");
  assert.equal((await res.json()).groups.length, 2);
});
