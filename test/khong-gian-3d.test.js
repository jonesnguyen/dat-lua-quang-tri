// Không gian 3D của di tích (khong-gian-3d.html?id=<mã>, README mục Không gian 3D): dữ liệu phim và tên địa điểm,
// thuyết minh dùng lại MP3 của chặng 01, thư viện three.js trong assets/vendor, lối vào từ trang hành trình.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../server/site.js";
import { createApp } from "../server/index.js";
import { pool } from "../server/db.js";

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));
const SPACE_DIR = "assets/data/khong-gian";
const spaces = fs.readdirSync(path.join(ROOT, SPACE_DIR)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
const sites = json("assets/data/hanh-trinh/index.json").sites.map((s) => s.id);
const narration = json("assets/audio/thuyet-minh/index.json");
const TIMES = ["ngay", "chieu", "dem"];
const FX = ["phao", "b52", "phao-sang", "hoa-dang"]; // hiệu ứng phim mà web/khong-gian-3d.js hiểu
const vec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const importMap = () => JSON.parse(read("khong-gian-3d.html").match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;

test("mỗi không gian 3D ứng với một di tích có thẻ space3d, và ngược lại", () => {
  assert.ok(spaces.length >= 1);
  for (const id of sites) {
    const s = json(`assets/data/hanh-trinh/${id}.json`).space3d;
    assert.equal(Boolean(s), spaces.includes(id), `${id}: "space3d" trong hanh-trinh/${id}.json phải đi cùng ${SPACE_DIR}/${id}.json`);
    if (!s) continue;
    assert.ok(s.title && s.text, id);
    if (s.image) {
      assert.ok(fs.existsSync(path.join(ROOT, s.image)), s.image);
      assert.ok(s.alt, `${id}: ảnh thẻ 3D cần chữ thay thế`);
    }
  }
  for (const id of spaces) assert.ok(sites.includes(id), `${SPACE_DIR}/${id}.json: không có di tích này`);
  const js = read("web/journey.js");
  assert.ok(js.includes("data.space3d") && js.includes("khong-gian-3d.html?id="), "trang hành trình có lối vào không gian 3D");
});

test("phim: mỗi cảnh câu chuyện một chương theo thứ tự; thời kỳ, lúc trong ngày, hiệu ứng và góc máy hợp lệ", () => {
  for (const id of spaces) {
    const d = json(`${SPACE_DIR}/${id}.json`), scenes = json(`assets/data/hanh-trinh/${id}.json`).story.scenes;
    assert.equal(d.id, id);
    assert.ok(d.title && d.note && d.source, `${id}: cần tên, lời lưu ý "mô hình minh họa" và nguồn tư liệu`);
    assert.deepEqual(d.chapters.map((c) => c.scene), scenes.map((_, i) => i), `${id}: chương phim theo đúng thứ tự các cảnh`);
    for (const part of [d.intro, ...d.chapters, d.outro].filter(Boolean)) {
      if (part.era) assert.ok(d.eras[part.era], `${id}: thời kỳ ${part.era}`);
      if (part.time) assert.ok(TIMES.includes(part.time), `${id}: lúc ${part.time}`);
      for (const f of part.fx || []) assert.ok(FX.includes(f), `${id}: hiệu ứng ${f}`);
      assert.ok(part.path.length >= 1 && part.path.every((p) => vec(p, 6)), `${id}: góc máy là [x, y, z, nhìn x, nhìn y, nhìn z]`);
      assert.ok(part.path.every((p) => p[1] > 1), `${id}: ống kính phải ở trên mặt đất`);
    }
    assert.ok(vec(d.home.camera) && vec(d.home.target) && vec(d.walkStart.at) && vec(d.walkStart.look), id);
  }
});

test("tên địa điểm: mã không trùng, tọa độ đủ ba số, có lời tư liệu cho mọi thời kỳ được hiện", () => {
  for (const id of spaces) {
    const d = json(`${SPACE_DIR}/${id}.json`), eras = Object.keys(d.eras), seen = new Set();
    assert.ok(d.hotspots.length >= 4, id);
    for (const h of d.hotspots) {
      assert.match(h.id, /^[a-z0-9-]+$/, h.id);
      assert.ok(!seen.has(h.id), `${id}: trùng mã ${h.id}`);
      seen.add(h.id);
      assert.ok(h.label, h.id);
      assert.ok(vec(h.at) && vec(h.camera) && (h.target === undefined || vec(h.target)), `${id}/${h.id}: tọa độ`);
      const shown = h.eras || eras;
      assert.ok(shown.every((e) => eras.includes(e)), `${id}/${h.id}: thời kỳ lạ`);
      for (const e of shown) assert.ok(h.texts?.[e] || h.text, `${id}/${h.id}: thiếu lời cho thời kỳ ${e}`);
    }
  }
});

test("thuyết minh của phim dùng đúng bài MP3 của chặng 01 (lời khớp từng chữ)", () => {
  // Sửa lời một cảnh mà không làm lại MP3 thì phim sẽ đọc bằng giọng máy của trình duyệt: bài này báo trước.
  for (const id of spaces) {
    const d = json(`${SPACE_DIR}/${id}.json`), scenes = json(`assets/data/hanh-trinh/${id}.json`).story.scenes;
    for (const c of d.chapters) {
      const s = scenes[c.scene], rec = (narration[id] || []).find((n) => n.text === (s.say || s.text));
      assert.ok(rec, `${id}: cảnh ${c.scene} chưa có MP3 khớp lời`);
      assert.ok(fs.existsSync(path.join(ROOT, rec.audio.split("?")[0])), rec.audio);
    }
  }
});

test("mỗi địa điểm bấm vào đều có MP3 đọc sẵn (Vbee), lời khớp từng chữ", () => {
  // Sửa "say"/"says" của địa điểm mà chưa chạy "node scripts/tao-thuyet-minh.js --khong-gian" thì trang không đọc địa điểm đó: bài này báo trước.
  for (const id of spaces) {
    const manifest = json(`assets/audio/khong-gian/${id}.json`);
    for (const h of json(`${SPACE_DIR}/${id}.json`).hotspots) {
      const lines = [];
      if (h.say || h.text) lines.push([h.id, h.say || h.text]);
      for (const [era, t] of Object.entries(h.texts || {})) lines.push([`${h.id}@${era}`, h.says?.[era] || t]);
      assert.ok(lines.length, `${id}/${h.id}: không có lời`);
      for (const [key, text] of lines) {
        const rec = manifest[key];
        assert.ok(rec, `${id}/${key}: chưa có MP3`);
        assert.equal(rec.text, text.trim(), `${id}/${key}: lời đã đổi, chạy lại tao-thuyet-minh.js --khong-gian`);
        assert.ok(!/\d/.test(text), `${id}/${key}: lời đọc phải viết số thành chữ`);
        assert.ok(fs.existsSync(path.join(ROOT, rec.audio.split("?")[0])), rec.audio);
      }
    }
  }
});

test("three.js nằm trong assets/vendor theo phiên bản, kèm giấy phép MIT; importmap trỏ đúng tệp", () => {
  const map = importMap();
  const dir = map.three.replace(/^\.\//, "").replace(/three\.module\.js$/, "");
  const ver = dir.match(/^assets\/vendor\/three-(\d+)\.(\d+)\.(\d+)\/$/);
  assert.ok(ver, `thư mục thư viện mang số phiên bản (đổi phiên bản là đổi đường dẫn, khỏi lo bộ nhớ đệm): ${dir}`);
  assert.equal(map["three/addons/"], `./${dir}addons/`);
  for (const f of ["three.module.js", "three.core.js", "addons/controls/OrbitControls.js", "LICENSE"]) {
    assert.ok(fs.existsSync(path.join(ROOT, dir, f)), `${dir}${f}`);
  }
  assert.ok(read(`${dir}three.core.js`).includes(`REVISION = '${ver[2]}'`), "số phiên bản khớp tên thư mục");
  assert.match(read(`${dir}LICENSE`), /The MIT License/);
  for (const m of read("web/khong-gian-3d.js").matchAll(/^import .* from "([^"]+)";$/gm)) {
    assert.ok(m[1] === "three" || m[1].startsWith("three/addons/"), `chỉ nạp three.js qua importmap: ${m[1]}`);
  }
});

test("máy chủ phục vụ trang 3D (có mã phiên bản), thư viện và dữ liệu", async () => {
  const server = createApp().listen(0);
  after(() => { server.close(); return pool.end(); });
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const u of ["/khong-gian-3d?id=thanh-co", "/khong-gian-3d.html?id=thanh-co"]) {
    const res = await fetch(base + u);
    assert.equal(res.status, 200, u);
    const html = await res.text();
    assert.match(html, /<script type="module" src="web\/khong-gian-3d\.js\?v=[0-9a-f]{10}"><\/script>/, u);
    assert.match(html, /<link rel="stylesheet" href="web\/khong-gian-3d\.css\?v=[0-9a-f]{10}">/, u);
  }
  const map = importMap();
  for (const u of [map.three, `${map["three/addons/"]}controls/OrbitControls.js`, `./${map.three.slice(2).replace("three.module.js", "three.core.js")}`]) {
    const res = await fetch(new URL(u, `${base}/`));
    assert.equal(res.status, 200, u);
    assert.match(res.headers.get("content-type"), /javascript/, u);
  }
  for (const id of spaces) assert.equal((await fetch(`${base}/${SPACE_DIR}/${id}.json`)).status, 200, id);
});

test("Thành cổ năm 1972 có xe tăng chạy, trận địa pháo, súng cối, súng máy, máy bay, trực thăng, thuyền vượt sông, mỗi thứ một thẻ tư liệu ghi rõ là minh họa", () => {
  const js = read("web/khong-gian-3d.js"), d = json(`${SPACE_DIR}/thanh-co.json`);
  for (const fn of ["function tank(", "function fieldGun(", "function aaGun(", "function jetGeo(", "function bomberGeo(", "function wreckJet(", "function boatFleet(", "function tankColumn(", "function mortar(", "function hmg(", "function heliGeo(", "function blast(", "function gun(", "function tankColumnTour(", "function swimTour(", "function assaultTour(", "milTour(h.follow)", "function swimSquad(", "function splash(", "updateSwimmers(dt, time, live, all);", "buildMilitary(L);", "updateMilitary(dt, time);"]) {
    assert.ok(js.includes(fn), `web/khong-gian-3d.js thiếu ${fn}`);
  }
  for (const id of ["xe-tang", "tran-dia-phao", "may-bay", "vuot-song", "xung-phong"]) {
    const h = d.hotspots.find((x) => x.id === id);
    assert.ok(h, `thiếu thẻ ${id}`);
    assert.deepEqual(h.eras, ["1972"], id);
    assert.match(h.text, /minh họa/, `${id}: lời phải nói rõ mô hình là minh họa`);
  }
  // bấm thẻ "Xe tăng" thì ống kính bay theo đoàn ba xe đang chạy (tankColumnTour)
  assert.equal(d.hotspots.find((h) => h.id === "xe-tang").follow, "doan-xe-tang");
  // bấm thẻ "Vượt sông Thạch Hãn" thì ống kính đi theo một tốp bộ đội đang bơi qua sông (swimTour)
  assert.equal(d.hotspots.find((h) => h.id === "vuot-song").follow, "to-boi");
  // bấm thẻ "Bộ đội xung phong" thì ống kính đi theo một tổ xung kích trong thành (assaultTour)
  assert.equal(d.hotspots.find((h) => h.id === "xung-phong").follow, "xung-phong");
});

test("Thành cổ năm 1972 có tuyến giữ thành, hướng phản kích, đường tiếp viện; thẻ ghi nguồn riêng và nói rõ là minh họa", () => {
  const js = read("web/khong-gian-3d.js"), d = json(`${SPACE_DIR}/thanh-co.json`);
  for (const s of ["function buildFront(", "buildFront(L);", "h.source || DATA.source"]) assert.ok(js.includes(s), `web/khong-gian-3d.js thiếu ${s}`);
  for (const id of ["tuyen-giu-thanh", "huong-phan-kich"]) {
    const h = d.hotspots.find((x) => x.id === id);
    assert.ok(h, `thiếu thẻ ${id}`);
    assert.deepEqual(h.eras, ["1972"], id);
    assert.ok(h.source, `${id}: lời lấy ngoài tài liệu chung thì phải ghi nguồn riêng`);
    assert.match(h.text, /minh họa/, `${id}: lời phải nói rõ mô hình là minh họa`);
  }
});

test("Thành cổ năm 1972 có chừng hai trăm bộ đội: giữ tường, kíp pháo, đứng trên pháo đài góc, tổ xung kích xông lên; máy yếu ít người hơn", () => {
  const js = read("web/khong-gian-3d.js");
  for (const s of ["function placeSquad(", "function placeAssault(", "function assaultStep(", "function assaultGroup(", 'kind: "phao-dai"', "buildSquad();", "updateSquad(dt, elapsed);"]) {
    assert.ok(js.includes(s), `web/khong-gian-3d.js thiếu ${s}`);
  }
  // số người tối đa: người đứng chỗ cố định (SQUAD.max) cộng các tổ xung kích (ASSAULT: số người mỗi tổ × số tổ), lần lượt máy không có card đồ họa, máy yếu, máy thường
  const squad = js.match(/const SQUAD = SOFT \? \{ max: (\d+)[^}]*\} : LOW \? \{ max: (\d+)[^}]*\}\s*: \{ max: (\d+)/);
  const assault = js.match(/const ASSAULT = SOFT \? \{ per: (\d+), n: (\d+) \} : LOW \? \{ per: (\d+), n: (\d+) \} : \{ per: (\d+), n: (\d+) \}/);
  assert.ok(squad && assault, "không đọc được cấu hình SQUAD, ASSAULT");
  const [soft, low, full] = [1, 2, 3].map((i) => Number(squad[i]) + Number(assault[2 * i - 1]) * Number(assault[2 * i]));
  assert.ok(full >= 190 && full <= 240, `máy thường nên có chừng hai trăm người, đang là ${full}`);
  assert.ok(soft < low && low < full, "máy yếu phải ít người hơn");
});

test("Trận địa pháo: mười ba khẩu xếp thành từng trận địa hai, ba khẩu; mỗi khẩu luôn đủ bốn chiến sĩ (người ngắm, nạp đạn, đứng quan sát bằng ống nhòm, ngồi chuẩn bị đạn)", () => {
  const js = read("web/khong-gian-3d.js"), d = json(`${SPACE_DIR}/thanh-co.json`);
  const guns = js.match(/ {2}guns: \[([\s\S]*?)\], \/\/ mỗi trận địa/);
  assert.ok(guns, "không đọc được MIL.guns");
  assert.equal((guns[1].match(/\{ x: -?\d+, z: -?\d+ \}/g) || []).length, 13, "số ụ pháo mặt đất");
  assert.match(js, /MIL\.guns\.forEach\(\(g\) => crew\([^\n]*"phao", \[(\[[^\]]+\], ){3}\[[^\]]+\]\]\)\);/, "mỗi khẩu bốn chỗ cho kíp pháo (milCrewSpots)");
  for (const s of ['ROLE = { phao: ["quay", "nap", "quan-sat", "ngoi-dan"]', 'per = { phao: 4,', 'c.kind === "phao" ? TG', "slice(0, SQUAD.max + TG.length)", '"quan-sat"(t, spd, run, time = 0)', '"ngoi-dan"(t, spd, run, time = 0)', "function binoGeo("]) {
    assert.ok(js.includes(s), `web/khong-gian-3d.js thiếu ${s}`);
  }
  const h = d.hotspots.find((x) => x.id === "tran-dia-phao");
  assert.match(h.text, /mười ba ụ pháo mặt đất/);
  assert.match(h.text, /bốn chiến sĩ/);
});

test("Chọn 1972 là thấy hàng nghìn chiến sĩ cầm súng (không cần nhập vai): dáng đúc sẵn vẽ bằng InstancedMesh, máy yếu ít người hơn", () => {
  const js = read("web/khong-gian-3d.js");
  for (const s of ["function armyKit(", "function placeArmy(", "function updateArmy(", "buildSquad(); buildArmy();", "updateArmy(dt);"]) assert.ok(js.includes(s), `web/khong-gian-3d.js thiếu ${s}`);
  // đại quân dựng lúc khởi động, không chờ bấm Nhập vai: updateArmy chỉ cần lớp 1972 đang hiện
  assert.match(js, /function updateArmy\([^)]*\) \{\s*const A = army;\s*if \(!A \|\| \(!force && !eraGroups\[1972\]\.visible\)\) return;/);
  const m = js.match(/const ARMY = SOFT \? \{ inside: (\d+), trench: (\d+), strip: (\d+)[^}]*\} : LOW \? \{ inside: (\d+), trench: (\d+), strip: (\d+)[^}]*\}\s*: \{ inside: (\d+), trench: (\d+), strip: (\d+)/);
  assert.ok(m, "không đọc được cấu hình ARMY");
  const [soft, low, full] = [1, 4, 7].map((i) => Number(m[i]) + Number(m[i + 1]) + Number(m[i + 2]));
  assert.ok(full >= 1500, `máy thường phải có hàng nghìn chiến sĩ, đang là ${full}`);
  assert.ok(soft < low && low < full, "máy yếu phải ít người hơn");
});

test("Nút Mưa: bật thì có hạt mưa, mặt nước gợn, vật ướt đi, tiếng mưa và sấm chớp; phim thuyết minh luôn chiếu trời khô", () => {
  const html = read("khong-gian-3d.html"), js = read("web/khong-gian-3d.js");
  assert.match(html, /<button[^>]*id="kg-rain"[^>]*aria-pressed="false"/, "thiếu nút Mưa (aria-pressed)");
  for (const s of ["function buildRain(", "buildRain();", "function updateRain(", "updateRain(dt, elapsed);", "function setRain(", "function rainyPreset(", "function applyWet(", "function addRipples(", "function rain(v)", "function thunder(", "sound.rain(on);"]) {
    assert.ok(js.includes(s), `web/khong-gian-3d.js thiếu ${s}`);
  }
  assert.match(js, /\$\("#kg-rain"\)\.addEventListener\("click"/, "nút Mưa chưa gắn sự kiện bấm");
  const at = js.indexOf("function filmStart("), film = at < 0 ? "" : js.slice(at, js.indexOf("\n}", at));
  assert.match(film, /setRain\(false, false\)/, "phim thuyết minh phải chiếu cảnh không mưa");
});

test("Thẻ tư liệu có nút thu gọn để xem mô hình trên điện thoại mà lời đọc vẫn tiếp tục; nút × mới dừng đọc", () => {
  const html = read("khong-gian-3d.html"), js = read("web/khong-gian-3d.js"), css = read("web/khong-gian-3d.css");
  const aside = html.match(/<aside[^>]*id="kg-info"[\s\S]*?<\/aside>/)?.[0] || "";
  assert.match(aside, /<button[^>]*id="kg-info-fold"[^>]*aria-expanded="true"[^>]*aria-controls="kg-info-body"/, "thẻ tư liệu thiếu nút thu gọn (aria-expanded, aria-controls)");
  assert.match(aside, /id="kg-info-x"/, "thẻ tư liệu thiếu nút đóng");
  const at = js.indexOf("function setInfoFold("), fold = at < 0 ? "" : js.slice(at, js.indexOf("\n}", at));
  assert.ok(fold, "web/khong-gian-3d.js thiếu setInfoFold");
  assert.doesNotMatch(fold, /hsStop|\.pause\(/, "thu gọn thẻ không được dừng lời đọc");
  assert.match(js, /function closeInfo\(\) \{ hsStop\(\);/, "nút × vẫn phải dừng đọc");
  assert.match(css, /\.kg-info\.is-folded #kg-info-body/, "thẻ thu gọn phải ẩn phần lời");
});
