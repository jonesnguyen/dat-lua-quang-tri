// Kiểm tra dữ liệu Hành trình khám phá lịch sử: thêm di tích mới chỉ cần thêm một file JSON, test này bắt lỗi nhập liệu.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, readIndexHtml, extractMonuments, readJourneyQuestions } from "../server/site.js";
import { createApp } from "../server/index.js";
import { pool } from "../server/db.js";

const DIR = path.join(ROOT, "assets", "data", "hanh-trinh");
const read = (name) => JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8"));
const html = readIndexHtml();
const index = read("index.json");
const ids = index.sites.map((s) => s.id);

test("mục lục hành trình khớp các di tích trên trang chủ; mỗi di tích có nút hành trình", () => {
  assert.deepEqual(ids, extractMonuments(html).map((m) => m.id));
  const ctas = [...html.matchAll(/class="journey-cta" href="di-tich\.html\?id=([a-z-]+)" data-journey="([a-z-]+)"/g)];
  assert.deepEqual(ctas.map((m) => m[1]), ids);
  assert.ok(ctas.every((m) => m[1] === m[2]));
});

test("tuyến khám phá chỉ nối các di tích có thật", () => {
  assert.ok(index.routes.length > 0);
  assert.equal(new Set(index.routes.map((r) => r.id)).size, index.routes.length);
  for (const r of index.routes) {
    assert.ok(r.stops.length >= 2, r.id);
    assert.equal(new Set(r.stops).size, r.stops.length, r.id);
    for (const id of r.stops) assert.ok(ids.includes(id), `${r.id}: ${id}`);
  }
});

const checkMcq = (q, where) => {
  assert.ok(q.q || q.question, where);
  assert.ok(q.choices.length >= 2 && q.choices.length <= 6, where);
  assert.equal(new Set(q.choices).size, q.choices.length, `${where}: đáp án trùng`);
  assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length, `${where}: answer`);
  assert.ok(q.explain, `${where}: thiếu giải thích`);
};

for (const id of ids) {
  test(`dữ liệu hành trình: ${id}`, () => {
    const raw = fs.readFileSync(path.join(DIR, `${id}.json`), "utf8");
    const s = JSON.parse(raw);
    assert.equal(s.id, id);
    assert.ok(s.source, "thiếu nguồn tư liệu");
    assert.ok(!/<[a-z/]/i.test(raw), "dữ liệu không chứa HTML");
    assert.ok(s.hero.image || s.hero.figure);
    const images = [s.hero.image, ...s.story.scenes.map((x) => x.image)].filter(Boolean);
    for (const img of images) assert.ok(fs.existsSync(path.join(ROOT, img)), `thiếu ${img}`);
    assert.ok(s.story.scenes.length >= 3);
    if (s.story.video) assert.ok(fs.existsSync(path.join(ROOT, s.story.video)), `thiếu ${s.story.video}`);
    if (s.compare) {
      for (const side of ["then", "now"]) {
        const p = s.compare[side];
        assert.ok(p?.image && fs.existsSync(path.join(ROOT, p.image)), `compare.${side}: thiếu ảnh`);
        assert.ok(p.alt && p.source, `compare.${side}: phải có alt và source (nguồn ảnh)`);
      }
    }

    const years = s.timeline.map((t) => t.year);
    assert.deepEqual(years, [...years].sort((a, b) => a - b), "mốc thời gian phải tăng dần");
    const points = s.timeline.filter((t) => !t.end).map((t) => t.year);
    assert.ok(new Set(points).size >= 4, "cần ít nhất 4 mốc để xếp thứ tự");
    assert.equal(new Set(points).size, points.length, "hai mốc trùng thời điểm thì không xếp thứ tự được");

    checkMcq(s.mystery, `${id}/mystery`);
    assert.equal(s.mystery.clues.length, 3);
    for (const c of s.mystery.clues) {
      assert.ok(c.foundIn.length > 0, c.id);
      for (const ref of c.foundIn) {
        const [kind, n] = ref.split(":");
        const list = { story: s.story.scenes, timeline: s.timeline }[kind];
        assert.ok(list?.[Number(n)], `${c.id}: ${ref} không tồn tại`);
      }
    }
    assert.ok(s.quiz.level1.length >= 5 && s.quiz.level3.length >= 3);
    [...s.quiz.level1, ...s.quiz.level3].forEach((q, i) => checkMcq(q, `${id}/câu ${i + 1}`));
    assert.ok(s.quiz.pairs.length >= 4);
    for (const side of ["a", "b"]) assert.equal(new Set(s.quiz.pairs.map((p) => p[side])).size, s.quiz.pairs.length);
  });
}

test("câu trắc nghiệm nạp vào ngân hàng: đủ, đúng dạng, không trùng trong cùng di tích", () => {
  const qs = readJourneyQuestions();
  assert.ok(qs.length >= ids.length * 9);
  for (const q of qs) assert.ok(q.prompt && q.explanation && q.choices[q.answer_index]);
  assert.equal(new Set(qs.map((q) => `${q.monument_id}|${q.prompt}`)).size, qs.length);
});

test("máy chủ phục vụ các trang hành trình và mọi file chúng cần", async () => {
  const server = createApp().listen(0);
  after(() => { server.close(); pool.end(); });
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const page of ["di-tich", "nha-su-hoc-tre", "ma-qr"]) {
    assert.equal((await fetch(`${base}/${page}`)).status, 200);
    const res = await fetch(`${base}/${page}.html`);
    assert.equal(res.status, 200);
    for (const [, src] of (await res.text()).matchAll(/<(?:script|link|img)\s[^>]*(?:src|href)="((?!https?:|data:)[^"#?]+)"/g)) {
      assert.equal((await fetch(new URL(src, `${base}/`))).status, 200, `${page}: ${src}`);
    }
  }
  for (const id of ids) {
    const res = await fetch(`${base}/assets/data/hanh-trinh/${id}.json`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control"), /max-age=0/, "sửa nội dung phải thấy ngay");
  }
});
