import { test } from "node:test";
import assert from "node:assert/strict";
import { readIndexHtml, extractMonuments, extractKnowledge, stripTags } from "../server/site.js";

const html = readIndexHtml();

test("đọc được 7 di tích, 3 phía Bắc và 4 phía Nam", () => {
  const m = extractMonuments(html);
  assert.equal(m.length, 7);
  assert.equal(m.filter((x) => x.region === "bac").length, 3);
  assert.ok(m.some((x) => x.id === "thanh-co" && x.name.includes("Thành cổ")));
});

test("nguồn kiến thức không chứa ảnh base64 hay mã script, có mốc mục", () => {
  const k = extractKnowledge(html);
  assert.ok(!k.includes("base64"));
  assert.ok(!k.includes("QUANG_TRI_BOUNDARY"));
  assert.ok(k.includes("[#thanh-co]"));
  assert.ok(k.length > 10000 && k.length < 200000);
});

test("stripTags giải mã ký tự HTML", () => {
  assert.equal(stripTags("<b>Hiền&nbsp;Lương &amp; Bến Hải</b>"), "Hiền Lương & Bến Hải");
});
