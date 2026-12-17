// Tìm đoạn tài liệu cho AI ngoại tuyến: đúng mục, gõ không dấu vẫn tìm được, không vượt ngân sách ký tự.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readIndexHtml, extractKnowledge } from "../server/site.js";
import { fold, terms, buildIndex, search, formatPassages } from "../server/retrieval.js";

const index = buildIndex(extractKnowledge(readIndexHtml()));
const ids = (r) => new Set(r.chunks.map((c) => c.id));

test("bỏ dấu tiếng Việt và tách cặp âm tiết", () => {
  assert.equal(fold("Địa đạo Vịnh Mốc"), "dia dao vinh moc");
  const t = terms("Thành cổ Quảng Trị");
  assert.ok(t.includes("thanh co") && t.includes("quang tri") && t.includes("thanh"));
  assert.ok(!terms("là của và").some((x) => !x.includes(" ")), "bỏ từ phổ biến đứng một mình");
});

test("chỉ mục có đủ 15 mục của trang, câu hỏi ôn tập tách riêng", () => {
  assert.equal(index.sections.length, 15);
  assert.ok(index.sections.some((s) => s.id === "vinh-moc" && s.title.startsWith("Địa đạo Vịnh Mốc")));
  assert.ok(index.chunks.some((c) => c.quiz && c.text.includes("?")));
  assert.ok(index.chunks.every((c) => c.quiz || !/\?\s*$/m.test(c.text)));
});

test("tìm đúng di tích, kể cả khi gõ không dấu", () => {
  for (const q of ["Địa đạo Vịnh Mốc có mấy tầng?", "dia dao vinh moc co may tang"]) {
    const r = search(index, q);
    assert.equal(r.best.id, "vinh-moc", q);
    assert.ok(r.chunks.some((c) => c.id === "vinh-moc" && c.text.includes("22–23 m")), q);
  }
  assert.equal(search(index, "Cầu Hiền Lương và cuộc chiến màu cờ").best.id, "hien-luong");
});

test("câu hỏi so sánh lấy tài liệu của cả hai di tích", () => {
  const r = search(index, "So sánh vai trò của bến phà Gianh và Đường Trường Sơn.");
  assert.ok(ids(r).has("ben-pha-gianh") && ids(r).has("duong-truong-son"));
});

test("câu hỏi chung chung ưu tiên di tích học sinh đang xem", () => {
  const r = search(index, "Di tích này gắn với sự kiện lịch sử nào?", { monumentId: "hang-tam" });
  assert.equal(r.best.id, "hang-tam");
  assert.ok(r.chunks.filter((c) => c.id === "hang-tam").length >= 2);
});

test("không vượt ngân sách ký tự, câu ngoài chủ đề điểm thấp", () => {
  const r = search(index, "Lịch sử Quảng Trị", { budget: 2000, maxChunks: 10 });
  assert.ok(r.chunks.reduce((a, c) => a + c.text.length, 0) <= 2000 + 900);
  assert.ok(search(index, "Cho mình công thức nấu phở").bestScore < 9);
  assert.ok(search(index, "Địa đạo Vịnh Mốc có mấy tầng?").bestScore >= 9);
});

test("đoạn trích ghi mốc [#id] để AI dẫn liên kết", () => {
  const text = formatPassages(search(index, "Thành cổ Quảng Trị 81 ngày đêm").chunks);
  assert.match(text, /^\[#[\w-]+\] /m);
  assert.ok(text.includes("[#thanh-co] Thành cổ Quảng Trị"));
});
