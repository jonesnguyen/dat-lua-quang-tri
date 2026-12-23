// Không gian 3D của di tích: khong-gian-3d.html?id=thanh-co
// - Mô hình dựng hoàn toàn bằng mã (three.js, lưu trong assets/vendor), không dùng tệp mô hình nào bên ngoài: tường thành,
//   pháo đài góc, bốn cổng, hào nước, phố phường, cây cối, sông Thạch Hãn; ba thời kỳ (thời Nguyễn, 1972, hôm nay), ngày và đêm.
//   Năm 1972 có xe tăng cháy, ụ pháo, pháo cao xạ bám theo máy bay lượn vòng, xác máy bay rơi, thuyền chở bộ đội vượt sông; hôm nay có ghe neo ven sông.
// - Phim có thuyết minh dùng lại các bài MP3 của chặng 01 (assets/audio/thuyet-minh/index.json) khi lời khớp với câu chuyện
//   trong assets/data/hanh-trinh/<mã>.json; không khớp thì đọc bằng giọng tiếng Việt của máy, không có giọng thì chạy chữ.
// - Xem hết một cảnh phim thì ghi nhận như ở trang hành trình ("story:<số cảnh>") và nhặt manh mối nằm ở cảnh đó.
// - Góc máy của phim, tên địa điểm và tư liệu: assets/data/khong-gian/<mã>.json. Tọa độ tính bằng mét, Cổng Tiền ở phía +z.
// - Nút "Nhập vai": điều khiển nhân vật chú bộ đội (cũng dựng bằng mã) đi trong thành, máy quay đứng sau lưng như game nhập vai.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const params = new URLSearchParams(location.search);
const ID = /^[a-z0-9-]{2,60}$/.test(params.get("id") || "") ? params.get("id") : "thanh-co";
const J = window.DLQT_JOURNEY;
const COARSE = matchMedia("(pointer: coarse)").matches;
// Trình duyệt chưa dùng được card đồ họa thì vẽ 3D bằng phần mềm (SwiftShader, llvmpipe…): rất chậm, dùng bản nhẹ nhất.
const SOFT = (() => {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    const d = gl.getExtension("WEBGL_debug_renderer_info"), name = String(gl.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch { return false; }
})();
const LOW = SOFT || COARSE || Math.min(screen.width, screen.height) < 720 || (navigator.deviceMemory || 8) <= 4;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
window.KG_STARTED = true;

// ---------- Kích thước (1 đơn vị = 1 m). Cạnh thành 540 m (chu vi 2.160 m), tường cao 5 m (tài liệu: hơn 4 m) ----------
const H = 270, T = 8, WALL_H = 5, GATE_W = 18;
const BAST = { b: 42, f: 16, d: 50 }; // pháo đài góc: lùi trên tường, cạnh sườn, mũi nhô ra
const MOAT_IN = 8, MOAT_OUT = 40, WATER_Y = -0.9;
const PLAN = { x0: -1000, z0: -900, size: 1800 };
const PLAN_N = LOW ? 1024 : 2048;
const RIVER = [[-780, -3200], [-700, -900], [-620, -300], [-660, 200], [-760, 700], [-700, 1300], [-560, 3200]];
const RIVER_HALF = 80;
const WIND = { x: 1.6, z: -0.6 };

function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(i, j, seed) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, seed = 0, wrap = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const w = (v) => (wrap ? ((v % wrap) + wrap) % wrap : v);
  const a = hash2(w(xi), w(yi), seed), b = hash2(w(xi + 1), w(yi), seed);
  const c = hash2(w(xi), w(yi + 1), seed), d = hash2(w(xi + 1), w(yi + 1), seed);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4, seed = 0, wrap = 0) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let o = 0; o < oct; o++) { s += amp * vnoise(x * f, y * f, seed + o * 31, wrap ? wrap * f : 0); n += amp; amp *= 0.5; f *= 2; }
  return s / n;
}

// ---------- Mặt bằng: đường viền tường có bốn pháo đài góc, cổng ở giữa mỗi cạnh ----------
function outline() {
  const { b, f, d } = BAST;
  const corner = (sx, sz, rev) => {
    const p = [[sx * (H - b), sz * H], [sx * (H - b), sz * (H + f)], [sx * (H + d), sz * (H + d)], [sx * (H + f), sz * (H - b)], [sx * H, sz * (H - b)]];
    return rev ? p.reverse() : p;
  };
  return [...corner(1, 1, false), ...corner(1, -1, true), ...corner(-1, -1, false), ...corner(-1, 1, true)];
}
const OUTLINE = outline();
const polyArea = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const AREA_SIGN = polyArea(OUTLINE) < 0 ? 1 : -1;
function inward(a, c) {
  const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz) || 1;
  return [AREA_SIGN * dz / l, -AREA_SIGN * dx / l];
}
/** Dời đường khép kín vào trong t mét (t âm: ra ngoài), góc nối kiểu vát nhọn có giới hạn. */
function offsetLoop(pts, t) {
  const n = pts.length;
  return pts.map((c, i) => {
    const p = pts[(i - 1 + n) % n], q = pts[(i + 1) % n];
    const n1 = inward(p, c), n2 = inward(c, q);
    let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = t / Math.max(mx * n2[0] + mz * n2[1], 0.35);
    return [c[0] + mx * k, c[1] + mz * k];
  });
}
/** Dời đường khép kín ra ngoài d mét: góc lồi bo tròn (bờ ngoài hào kiểu Vauban vòng quanh mũi pháo đài), góc lõm lấy giao điểm. */
function offsetOut(pts, d) {
  const n = pts.length, out = [];
  pts.forEach((c, i) => {
    const p = pts[(i - 1 + n) % n], q = pts[(i + 1) % n], a = inward(p, c), b = inward(c, q);
    const n1 = [-a[0], -a[1]], n2 = [-b[0], -b[1]];
    if ((q[0] - c[0]) * n1[0] + (q[1] - c[1]) * n1[1] < 0) {
      const a0 = Math.atan2(n1[1], n1[0]);
      let da = Math.atan2(n2[1], n2[0]) - a0;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const steps = Math.max(1, Math.ceil(Math.abs(da) / 0.17));
      for (let k = 0; k <= steps; k++) { const t = a0 + (da * k) / steps; out.push([c[0] + Math.cos(t) * d, c[1] + Math.sin(t) * d]); }
    } else {
      let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
      const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
      const k = d / Math.max(mx * n2[0] + mz * n2[1], 0.2);
      out.push([c[0] + mx * k, c[1] + mz * k]);
    }
  });
  return out;
}
/** Điểm trên đường viền tường ở khoảng cách s (mét, đo dọc tường), kèm hướng vào trong thành. */
function loopPoint(s) {
  const P = LOOP.pts, n = P.length;
  s = ((s % LOOP.len) + LOOP.len) % LOOP.len;
  let i = 0;
  while (i < n - 1 && LOOP.cum[i + 1] < s) i++;
  const a = P[i], b = P[(i + 1) % n], t = (s - LOOP.cum[i]) / (LOOP.cum[i + 1] - LOOP.cum[i] || 1), [ix, iz] = inward(a, b);
  return { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), ix, iz, gap: LOOP.gap[i] };
}
/** Đường viền chia ở hai mép mỗi cổng: gap[i] = true nghĩa là cạnh i → i+1 là chỗ trống của cổng. */
function wallLoop() {
  const pts = [], gap = [], gates = [];
  OUTLINE.forEach((a, i) => {
    const c = OUTLINE[(i + 1) % OUTLINE.length];
    pts.push(a); gap.push(false);
    const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
    if (Math.abs(Math.abs(mx) + Math.abs(mz) - H) < 1e-6 && (Math.abs(mx) < 1e-6 || Math.abs(mz) < 1e-6)) {
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]), ux = (c[0] - a[0]) / len, uz = (c[1] - a[1]) / len;
      pts.push([mx - ux * GATE_W / 2, mz - uz * GATE_W / 2]); gap.push(true);
      pts.push([mx + ux * GATE_W / 2, mz + uz * GATE_W / 2]); gap.push(false);
      const [ix, iz] = inward(a, c);
      gates.push({ x: mx, z: mz, ax: ux, az: uz, ox: -ix, oz: -iz, side: mz > 0.5 ? "tien" : mz < -0.5 ? "hau" : mx > 0 ? "ta" : "huu" });
    }
  });
  const cum = [0];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  gates.forEach((g) => {
    const i = pts.findIndex((p, k) => gap[k] && Math.hypot((p[0] + pts[(k + 1) % pts.length][0]) / 2 - g.x, (p[1] + pts[(k + 1) % pts.length][1]) / 2 - g.z) < 1);
    g.s = (cum[i] + cum[i + 1]) / 2;
  });
  return { pts, gap, cum, len: cum[pts.length], gates };
}
const LOOP = wallLoop();
const GATES = LOOP.gates;
const EDGES = OUTLINE.map((a, i) => [a, OUTLINE[(i + 1) % OUTLINE.length]]);
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
function inPoly(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** Khoảng cách có dấu tới mặt ngoài tường (dương: ở ngoài thành). */
function sdOutline(x, z) {
  if (Math.abs(x) > 640 || Math.abs(z) > 640) return Math.max(Math.abs(x), Math.abs(z)) - 330;
  let d = Infinity;
  for (const [a, b] of EDGES) d = Math.min(d, segDist(x, z, a[0], a[1], b[0], b[1]));
  return inPoly(x, z, OUTLINE) ? -d : d;
}
function riverDist(x, z) {
  let d = Infinity;
  for (let i = 0; i < RIVER.length - 1; i++) d = Math.min(d, segDist(x, z, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]));
  return d;
}
const RIVER_CUM = RIVER.reduce((c, p, i) => (i ? [...c, c[i - 1] + Math.hypot(p[0] - RIVER[i - 1][0], p[1] - RIVER[i - 1][1])] : [0]), []);
function riverAt(u) {
  let i = 0;
  while (i < RIVER.length - 2 && RIVER_CUM[i + 1] < u) i++;
  const a = RIVER[i], b = RIVER[i + 1], L = RIVER_CUM[i + 1] - RIVER_CUM[i];
  const t = clamp((u - RIVER_CUM[i]) / L, 0, 1);
  const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
  return { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), tx, tz };
}
function riverX(z) {
  for (let i = 0; i < RIVER.length - 1; i++) {
    const a = RIVER[i], b = RIVER[i + 1];
    if (z >= a[1] && z <= b[1]) return lerp(a[0], b[0], (z - a[1]) / (b[1] - a[1]));
  }
  return RIVER[0][0];
}
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function offsetConvex(pts, d) { // dời đường lồi ra ngoài d mét
  const area = polyArea(pts) < 0 ? -1 : 1, n = pts.length;
  return pts.map((c, i) => {
    const p = pts[(i - 1 + n) % n], q = pts[(i + 1) % n];
    const nn = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); return [area * dz / l, -area * dx / l]; };
    const n1 = nn(p, c), n2 = nn(c, q);
    let mx = n1[0] + n2[0], mz = n1[1] + n2[1]; const ml = Math.hypot(mx, mz); mx /= ml; mz /= ml;
    const k = d / Math.max(mx * n2[0] + mz * n2[1], 0.5);
    return [c[0] + mx * k, c[1] + mz * k];
  });
}

/** Mặt đất: phẳng, hạ xuống ở hào và sông, mép bản đồ hạ dần cho liền với nền xa. */
function groundH(x, z) {
  let y = 0;
  const s = sdOutline(x, z);
  if (s > MOAT_IN && s < MOAT_OUT) y = -3.2 * smooth(0, 4, Math.min(s - MOAT_IN, MOAT_OUT - s));
  const dr = riverDist(x, z);
  if (dr < RIVER_HALF + 14) y = Math.min(y, 0.2 - 4.4 * smooth(0, 22, RIVER_HALF + 14 - dr));
  const edge = Math.min(x - PLAN.x0, PLAN.x0 + PLAN.size - x, z - PLAN.z0, PLAN.z0 + PLAN.size - z);
  if (edge < 70) y = lerp(-1.5, y, smooth(0, 70, edge));
  return y;
}

// ---------- Đài tưởng niệm trung tâm và trục Cổng Tiền (hôm nay), dựng theo ảnh chụp thực tế ----------
// Gò cỏ tròn chân 17 m, cao 4,8 m; sân thượng có bồn nước, nhà bia mái vàng, tháp đồng; hầm chính quay về Cổng Tiền.
const MEM = { R0: 17, R1: 15.4, RT: 6.6, HM: 4.8, cut: 1.8, portal: 8.4, side: 11.6 };
MEM.stairs = [-1, 1].map((s) => { // hai cầu thang thẳng: chân ở quảng trường (góc 50°), đỉnh ở mép sân thượng (góc 62°), tính từ trục Cổng Tiền
  const a0 = (s * 50 * Math.PI) / 180, a1 = (s * 62 * Math.PI) / 180;
  const A = [Math.sin(a0) * MEM.R0, Math.cos(a0) * MEM.R0], E = [Math.sin(a1) * MEM.RT, Math.cos(a1) * MEM.RT];
  const len = Math.hypot(E[0] - A[0], E[1] - A[1]);
  return { A, E, len, dx: (E[0] - A[0]) / len, dz: (E[1] - A[1]) / len, w: 2.4 };
});
// lối cắt vào gò (gốc o, hướng d, đoạn [a0, a1] dọc theo d, nửa bề rộng hw): hầm chính, hai hầm phụ chếch về phía sau, hai cầu thang
MEM.cuts = [
  { o: [0, 0], d: [0, 1], a0: MEM.portal, a1: MEM.R0 + 1, hw: MEM.cut },
  ...[-1, 1].map((s) => { const b = (s * 100 * Math.PI) / 180; return { o: [0, 0], d: [Math.sin(b), Math.cos(b)], a0: MEM.side, a1: MEM.R0 + 1, hw: 1.3 }; }),
  ...MEM.stairs.map((s) => ({ o: s.A, d: [s.dx, s.dz], a0: -1, a1: s.len + 0.3, hw: s.w / 2 + 0.28 })),
];
const PLANTERS = [[104, 120], [126, 142], [148, 164], [170, 186], [192, 206]]; // bồn cây giữa trục Cổng Tiền (z đầu, z cuối)
const BEDS = [[30, 58], [64, 118], [124, 178], [184, 210]]; // bồn hoa hai bên mép trục, tâm cách tim đường 13,45 m
const MUSEUM = [ // các nhà mái ngói đỏ cạnh sân sau Cổng Tiền, nhà hai tầng tường hồng
  { x: 50, z: 236, w: 40, d: 12, h: 4.6, wall: "plaster", roof: "roofRed" },
  { x: 34, z: 221, w: 10, d: 16, h: 4.6, wall: "plaster", roof: "roofRed" },
  { x: 58, z: 197, w: 24, d: 14, h: 4.4, wall: "plaster", roof: "roofRed" },
  { x: 86, z: 150, w: 24, d: 15, h: 7.2, wall: "pink", roof: "roof" },
];
function moundH(r) {
  if (r <= MEM.RT) return MEM.HM;
  if (r >= MEM.R1) return 0.5;
  return 0.5 + (MEM.HM - 0.5) * (1 - (r - MEM.RT) / (MEM.R1 - MEM.RT));
}
function inCuts(x, z, cuts, pad = 0) {
  return cuts.some((c) => {
    const px = x - c.o[0], pz = z - c.o[1], u = px * c.d[0] + pz * c.d[1], v = -px * c.d[1] + pz * c.d[0];
    return u > c.a0 - pad && u < c.a1 + pad && Math.abs(v) < c.hw + pad;
  });
}
/** Chỗ đứng khi đi bộ hôm nay: null là đất thường; { block: true } là không đi qua được (gò cỏ, bồn nước, bồn cây, bồn hoa);
 *  { h } là độ cao mặt đứng (bậc thang, sân thượng, lòng hầm chính). */
function walkSurface(x, z) {
  if (state.era !== "nay") return null;
  if (Math.abs(x) < 1.1 && PLANTERS.some(([a, b]) => z > a - 0.2 && z < b + 0.2)) return { block: true };
  if (Math.abs(Math.abs(x) - 13.45) < 1.3 && BEDS.some(([a, b]) => z > a && z < b)) return { block: true };
  const r = Math.hypot(x, z);
  if (r > MEM.R0 + 0.2) return null;
  for (const s of MEM.stairs) {
    const px = x - s.A[0], pz = z - s.A[1], u = px * s.dx + pz * s.dz, v = -px * s.dz + pz * s.dx;
    if (Math.abs(v) < s.w / 2 - 0.15 && u > -0.5 && u < s.len + 0.8) return { h: clamp(u / s.len, 0, 1) * MEM.HM };
  }
  if (r < MEM.RT - 0.25) return r < 4.25 ? { block: true } : { h: MEM.HM };
  if (Math.abs(x) < MEM.cut - 0.3 && z > MEM.portal + 0.4) return { h: 0 };
  return { block: true };
}

// ---------- Đường sá, nhà cửa, cây cối: sinh một lần, dùng chung cho tranh mặt bằng và mô hình ----------
const ROADS = (() => {
  const ring = offsetConvex(hull(OUTLINE), MOAT_OUT + 24);
  const ringZ = Math.max(...ring.map((p) => p[1])), ringX = Math.max(...ring.map((p) => p[0]));
  const east = RIVER.map(([x, z]) => [x + RIVER_HALF + 34, z]).filter(([, z]) => z > -1400 && z < 1400);
  const rx = (z) => riverX(z) + RIVER_HALF + 34;
  const r = [
    { pts: [...ring, ring[0]], w: 12, kind: "ring" },
    { pts: [[0, -ringZ], [0, PLAN.z0 - 40]], w: 12 },
    { pts: [[0, ringZ], [0, PLAN.z0 + PLAN.size + 40]], w: 12 },
    { pts: [[ringX, 0], [PLAN.x0 + PLAN.size + 40, 0]], w: 12 },
    { pts: [[-ringX, 0], [rx(0), 0]], w: 12 },
    { pts: east, w: 10, kind: "river" },
    { pts: [[-440, PLAN.z0 - 40], [-440, PLAN.z0 + PLAN.size + 40]], w: 8 },
    { pts: [[470, PLAN.z0 - 40], [470, PLAN.z0 + PLAN.size + 40]], w: 8 },
    { pts: [[650, PLAN.z0 - 40], [650, PLAN.z0 + PLAN.size + 40]], w: 8 },
    { pts: [[rx(-470), -470], [PLAN.x0 + PLAN.size + 40, -470]], w: 9, kind: "bridge-road" },
    { pts: [[rx(470), 470], [PLAN.x0 + PLAN.size + 40, 470]], w: 8 },
    { pts: [[-440, -660], [PLAN.x0 + PLAN.size + 40, -660]], w: 8 },
    { pts: [[-440, 660], [PLAN.x0 + PLAN.size + 40, 660]], w: 8 },
  ];
  return r;
})();
function roadInfo(x, z) {
  let best = { d: Infinity, w: 0, a: 0 };
  for (const rd of ROADS) for (let i = 0; i < rd.pts.length - 1; i++) {
    const [a, b] = [rd.pts[i], rd.pts[i + 1]];
    const d = segDist(x, z, a[0], a[1], b[0], b[1]) - rd.w / 2;
    if (d < best.d) best = { d, w: rd.w, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }
  return best;
}
const inPlan = (x, z, m = 0) => x > PLAN.x0 + m && x < PLAN.x0 + PLAN.size - m && z > PLAN.z0 + m && z < PLAN.z0 + PLAN.size - m;

function buildLayout() {
  const r = rng(1837);
  const L = { houses: [], treesNay: [], treesNguyen: [], villages: [], huts: [], bamboo: [], stumps: [], bare: [], craters: [], ruinsIn: [], bunkers: [], smoke: [], lights: [], palms: [], cypress: [], lamps: [] };
  // Nhà phố hôm nay (năm 1972 thành đống đổ nát ở cùng chỗ)
  const cap = SOFT ? 760 : LOW ? 1300 : 3000; // phố quanh thành dày như ảnh chụp từ trên cao
  for (let gx = PLAN.x0 + 40; gx < PLAN.x0 + PLAN.size - 40; gx += 14) {
    for (let gz = PLAN.z0 + 40; gz < PLAN.z0 + PLAN.size - 40; gz += 14) {
      const x = gx + (r() - 0.5) * 7, z = gz + (r() - 0.5) * 7;
      if (sdOutline(x, z) < MOAT_OUT + 20 || riverDist(x, z) < RIVER_HALF + 30) continue;
      const rd = roadInfo(x, z);
      if (rd.d < 4) continue;
      let p = rd.d < 40 ? 0.95 : 0.4;
      if (x < riverX(z)) p *= 0.5;
      if (Math.hypot(x, z) > 1150) p *= 0.6;
      if (r() > p) continue;
      const floors = 1 + Math.floor(r() * r() * 4.2);
      L.houses.push({ x, z, w: 6.5 + r() * 3.5, d: 8 + r() * 4.5, h: floors * 3.3 + 0.4, rot: rd.a + (r() - 0.5) * 0.08, roof: r() < 0.55, c: r(), rc: r(), keep: r() });
    }
  }
  while (L.houses.length > cap) L.houses.splice(Math.floor(r() * L.houses.length), 1);
  L.houses.forEach((h) => { if (r() < 0.32) L.lights.push([h.x + (r() - 0.5) * 4, h.h * 0.6, h.z + (r() - 0.5) * 4]); });
  // Đèn đường dọc đường vòng và trục chính
  for (const rd of ROADS.slice(0, 5)) for (let i = 0; i < rd.pts.length - 1; i++) {
    const [a, b] = [rd.pts[i], rd.pts[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 0; t < len; t += 34) {
      const x = lerp(a[0], b[0], t / len), z = lerp(a[1], b[1], t / len);
      if (inPlan(x, z, 30) && sdOutline(x, z) > MOAT_OUT + 6) L.lights.push([x, 7, z]);
    }
  }
  const tree = (list, x, z, s = 1) => list.push({ x, z, s: s * (0.75 + r() * 0.6), c: r(), k: r() });
  // Cây trong thành hôm nay (theo ảnh chụp từ trên cao): hai hàng dọc chân tường, hàng dừa phía tây và phía nam, khóm dừa
  // cạnh sân sau Cổng Tiền, hàng cây hai bên ba trục phụ, hàng tùng tháp hai bên trục Cổng Tiền, các khóm trên bãi cỏ
  const keepOut = (x, z, pad = 0) => Math.abs(x) < 9 + pad || Math.abs(z) < 9 + pad || (z > 0 && Math.abs(x) < 21 + pad) || Math.hypot(x, z) < 36 + pad
    || (Math.abs(x) < 27 + pad && z > 205) || MUSEUM.some((b) => Math.abs(x - b.x) < b.w / 2 + 6 + pad && Math.abs(z - b.z) < b.d / 2 + 6 + pad);
  const palm = (x, z) => L.palms.push({ x, z, s: 0.85 + r() * 0.35, c: r(), lx: (r() - 0.5) * 0.14, lz: (r() - 0.5) * 0.14 });
  const ring1 = offsetLoop(OUTLINE, T + 18), ring2 = offsetLoop(OUTLINE, T + 27);
  for (const ring of [ring1, ring2]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 4; t < len; t += 9) {
        const x = lerp(a[0], b[0], t / len) + (r() - 0.5) * 3, z = lerp(a[1], b[1], t / len) + (r() - 0.5) * 3;
        if (keepOut(x, z) || r() > 0.88) continue;
        if (ring === ring2 && (x < -H + 50 || z > H - 50) && r() < 0.85) palm(x, z); else tree(L.treesNay, x, z, 1.15);
      }
    }
  }
  for (let k = 0; k < 34; k++) { const x = -26 - r() * 44, z = 198 + r() * 50; if (!keepOut(x, z, -3)) palm(x, z); }
  for (let k = 0; k < 10; k++) palm(112 + r() * 30, 134 + r() * 40);
  for (let t = 40; t < H - T - 20; t += 12) for (const side of [-9.5, 9.5]) {
    if (r() < 0.85) tree(L.treesNay, side, -t);
    for (const sgn of [-1, 1]) if (r() < 0.85) tree(L.treesNay, sgn * t, side);
  }
  for (let z = 34; z <= 208; z += 6.5) for (const sx of [-1, 1]) L.cypress.push({ x: sx * 17, z, s: 0.9 + r() * 0.25, c: r() });
  for (let i = 0; i < 16; i++) { const a = ((i + 0.5) / 16) * Math.PI * 2, x = Math.sin(a) * 31, z = Math.cos(a) * 31; if (Math.min(Math.abs(x), Math.abs(z)) > 8) L.cypress.push({ x, z, s: 0.62, c: r() }); }
  // cột đèn: trong bồn hoa hai bên trục Cổng Tiền, quanh quảng trường, dọc ba trục phụ
  for (const z of [40, 66, 92, 144, 170, 196]) for (const sx of [-1, 1]) L.lamps.push([sx * 13.45, z]);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 + Math.PI / 16, x = Math.sin(a) * 27.6, z = Math.cos(a) * 27.6; if (Math.min(Math.abs(x), Math.abs(z)) > 7) L.lamps.push([x, z]); }
  for (let t = 40; t < H - T - 16; t += 30) for (const sd of [-1, 1]) { L.lamps.push([sd * 5.2, -t]); L.lamps.push([t, sd * 6.2]); L.lamps.push([-t, sd * 6.2]); }
  const blocked = (x, z) => keepOut(x, z);
  for (let k = 0; k < 70; k++) {
    const cx = (r() - 0.5) * 2 * (H - 60), cz = (r() - 0.5) * 2 * (H - 60), n = 3 + Math.floor(r() * 9);
    for (let j = 0; j < n; j++) {
      const x = cx + (r() - 0.5) * 34, z = cz + (r() - 0.5) * 34;
      if (sdOutline(x, z) > -(T + 34) || blocked(x, z)) continue;
      tree(L.treesNay, x, z);
    }
  }
  // Cây ngoài thành: dọc đường, ven sông
  for (const rd of ROADS) for (let i = 0; i < rd.pts.length - 1; i++) {
    const [a, b] = [rd.pts[i], rd.pts[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    for (let t = 8; t < len; t += 22) for (const sd of [-1, 1]) {
      const off = rd.w / 2 + 3;
      const x = lerp(a[0], b[0], t / len) + nx * off * sd, z = lerp(a[1], b[1], t / len) + nz * off * sd;
      if (!inPlan(x, z, 30) || sdOutline(x, z) < MOAT_OUT + 4 || riverDist(x, z) < RIVER_HALF + 8 || r() > 0.55) continue;
      tree(L.treesNay, x, z, 0.9);
    }
  }
  for (let u = 0; u < RIVER_CUM[RIVER_CUM.length - 1]; u += 13) {
    const p = riverAt(u);
    for (const sd of [-1, 1]) {
      const off = RIVER_HALF + 12 + r() * 14;
      const x = p.x - p.tz * off * sd, z = p.z + p.tx * off * sd;
      if (inPlan(x, z, 30) && r() < 0.6) tree(L.treesNay, x, z, 1.05);
    }
  }
  // Thời Nguyễn: làng quanh thành, ruộng lúa (vẽ trên mặt bằng), lũy tre
  for (let k = 0; k < 400 && L.villages.length < 24; k++) {
    const x = PLAN.x0 + 90 + r() * (PLAN.size - 180), z = PLAN.z0 + 90 + r() * (PLAN.size - 180);
    if (sdOutline(x, z) < MOAT_OUT + 70 || riverDist(x, z) < RIVER_HALF + 45) continue;
    if (L.villages.some((v) => Math.hypot(v.x - x, v.z - z) < 170)) continue;
    L.villages.push({ x, z, r: 40 + r() * 16 });
  }
  for (const v of L.villages) {
    const n = 6 + Math.floor(r() * 7);
    for (let j = 0; j < n; j++) {
      const a = r() * Math.PI * 2, d = r() * v.r * 0.8;
      L.huts.push({ x: v.x + Math.cos(a) * d, z: v.z + Math.sin(a) * d, w: 4.5 + r() * 2.5, d: 6.5 + r() * 2.5, rot: r() * Math.PI, c: r() });
    }
    for (let j = 0; j < 16; j++) { const a = r() * 6.283, d = v.r * (0.4 + r() * 0.8); tree(L.treesNguyen, v.x + Math.cos(a) * d, v.z + Math.sin(a) * d, 0.95); }
    for (let j = 0; j < 12; j++) { const a = (j / 12) * 6.283 + r() * 0.3, d = v.r + 6 + r() * 6; L.bamboo.push({ x: v.x + Math.cos(a) * d, z: v.z + Math.sin(a) * d, s: 0.8 + r() * 0.5 }); }
  }
  for (let k = 0; k < 220; k++) {
    const x = (r() - 0.5) * 2 * (H - 50), z = (r() - 0.5) * 2 * (H - 50);
    if (sdOutline(x, z) > -(T + 26) || Math.abs(x) < 12 || Math.abs(z) < 12 || (Math.abs(x) < 70 && z > -100 && z < 30)) continue;
    if (Math.abs(Math.abs(x) - 150) < 40 && Math.abs(Math.abs(z) - 150) < 40) continue;
    tree(L.treesNguyen, x, z, 0.9);
  }
  // Năm 1972: hố bom, gốc cây cháy, công sự, nhà đổ, các cột khói
  for (let k = 0; k < 1700; k++) {
    const inside = k < 720;
    const x = inside ? (r() - 0.5) * 2 * (H + 40) : (r() - 0.5) * 2 * 860, z = inside ? (r() - 0.5) * 2 * (H + 40) : (r() - 0.5) * 2 * 860;
    if (!inPlan(x, z, 40) || riverDist(x, z) < RIVER_HALF + 6) continue;
    const s = sdOutline(x, z);
    if (s > MOAT_IN - 2 && s < MOAT_OUT + 3) continue;
    if (!inside && r() > 0.35 + 0.65 * smooth(900, 300, Math.hypot(x, z))) continue;
    L.craters.push({ x, z, r: 2.2 + r() * r() * 7.5 });
  }
  for (let k = 0; k < 520; k++) {
    const x = (r() - 0.5) * 2 * 760, z = (r() - 0.5) * 2 * 760;
    if (!inPlan(x, z, 30) || riverDist(x, z) < RIVER_HALF + 8) continue;
    const s = sdOutline(x, z);
    if (s > -(T + 14) && s < MOAT_OUT + 5) continue;
    (r() < 0.7 ? L.stumps : L.bare).push({ x, z, s: 0.7 + r() * 0.7, rot: r() * 6.283, tilt: (r() - 0.5) * 0.4 });
  }
  const shells = [[-150, -160], [-90, -200], [150, 170], [190, 110], [-170, 140], [-120, 190], [160, -150], [110, -190], [-200, -60], [210, -40], [60, 120], [-60, -110], [90, 60], [-110, 70]];
  shells.forEach(([x, z]) => L.ruinsIn.push({ x, z, w: 16 + r() * 18, d: 9 + r() * 8, rot: (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.1, seed: Math.floor(r() * 1e6) }));
  const bring = offsetLoop(OUTLINE, T + 22);
  for (let k = 0; k < 34; k++) {
    const p = bring[Math.floor(r() * bring.length)], q = bring[(bring.indexOf(p) + 1) % bring.length], t = r();
    L.bunkers.push({ x: lerp(p[0], q[0], t), z: lerp(p[1], q[1], t), s: 0.8 + r() * 0.6 });
  }
  for (let k = 0; k < 12; k++) L.bunkers.push({ x: (r() - 0.5) * 120, z: (r() - 0.5) * 120, s: 0.8 + r() * 0.5 });
  L.smoke = [[-150, -160], [150, 170], [40, 40], [-210, 60], [180, -120], [-60, 220], [420, 260], [-380, -300], [300, -420], [-470, 380]].map(([x, z], i) => ({ x, z, fire: i % 2 === 0, k: r() }));
  // chừa chỗ cho xe pháo, xác máy bay và đường xe tăng chạy (năm 1972); xác máy bay còn bốc khói
  const spots = milSpots(), near = (x, z, pad = 0) => spots.some(([sx, sz, sr]) => Math.hypot(x - sx, z - sz) < sr + pad);
  L.craters = L.craters.filter((c) => !near(c.x, c.z, c.r) && routeDist(c.x, c.z) > c.r + 4);
  for (const k of ["stumps", "bare", "bunkers"]) L[k] = L[k].filter((t) => !near(t.x, t.z) && routeDist(t.x, t.z) > 6);
  bigCraters = L.craters.filter((c) => c.r >= 5.5);
  L.smoke.push({ x: MIL.wreck.x + 1, z: MIL.wreck.z + 4, fire: false, k: r() });
  return L;
}

// ---------- Ống kính và trình vẽ ----------
const canvasEl = $("#kg-canvas");
const loadTxt = $("#kg-load-txt");
function noGL(msg) {
  $("#kg-load-txt").innerHTML = "";
  $("#kg-start").hidden = true;
  $(".kg-track").hidden = true;
  $("#kg-note").innerHTML = `<span class="kg-nogl">${msg || "Máy hoặc trình duyệt này chưa mở được đồ họa 3D (WebGL)."} Bạn vẫn có thể <a href="di-tich.html?id=${esc(ID)}">xem hành trình của di tích</a> với câu chuyện và thuyết minh.</span>`;
}
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: !SOFT && (!LOW || devicePixelRatio < 2), powerPreference: "high-performance" });
} catch (err) {
  noGL();
  throw err;
}
let pixelRatio = SOFT ? 0.6 : Math.min(devicePixelRatio || 1, LOW ? 1.5 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = !SOFT;
renderer.shadowMap.type = THREE.PCFShadowMap;
const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 14000);
camera.position.set(1500, 820, 2000);
const controls = new OrbitControls(camera, canvasEl);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = 1.47;
controls.minDistance = 12;
controls.maxDistance = 2600;
controls.screenSpacePanning = false;
controls.autoRotateSpeed = 0.35;
controls.addEventListener("change", () => {
  const t = controls.target;
  t.x = clamp(t.x, -1100, 900); t.z = clamp(t.z, -1000, 1000); t.y = clamp(t.y, -2, 120);
});

const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x5b6b3e, 0.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.8;
sun.shadow.camera.near = 50;
sun.shadow.camera.far = 3600;
scene.add(sun, sun.target);
const flashLight = new THREE.PointLight(0xffa860, 0, 700, 1.2);
const flareLight = new THREE.PointLight(0xfff2d0, 0, 900, 1.1);
scene.add(flashLight, flareLight);

// ---------- Kết cấu vẽ bằng canvas ----------
function makeCanvas(w, h = w) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }
function tex(c, srgb = true, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = ANISO;
  return t;
}
function brickTex() {
  const N = 512, [c, g] = makeCanvas(N), [cb, gb] = makeCanvas(N), r = rng(11);
  g.fillStyle = "#8c7c6b"; g.fillRect(0, 0, N, N);
  gb.fillStyle = "#3a3a3a"; gb.fillRect(0, 0, N, N);
  const rows = 16, cols = 8, bh = N / rows, bw = N / cols;
  for (let y = 0; y < rows; y++) for (let x = -1; x <= cols; x++) {
    const ox = x * bw + (y % 2 ? bw / 2 : 0), v = 0.74 + r() * 0.36, red = 0.92 + r() * 0.18;
    g.fillStyle = `rgb(${(160 * v * red) | 0},${(98 * v) | 0},${(74 * v) | 0})`;
    g.fillRect(ox + 2.5, y * bh + 2.5, bw - 5, bh - 5);
    const gv = (185 + r() * 50) | 0;
    gb.fillStyle = `rgb(${gv},${gv},${gv})`;
    gb.fillRect(ox + 2.5, y * bh + 2.5, bw - 5, bh - 5);
  }
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = r() < 0.6 ? `rgba(28,22,18,${r() * 0.1})` : `rgba(210,200,180,${r() * 0.07})`;
    g.beginPath(); g.arc(r() * N, r() * N, 1 + r() * 12, 0, 7); g.fill();
  }
  return { map: tex(c, true, 1), bump: tex(cb, false, 1) };
}
/** Đá xám phong hóa của cổng thành hôm nay: khối đá xếp lớp, vệt nước mưa sẫm chảy dọc (một ô 4 m). */
function stoneTex() {
  const N = 512, [c, g] = makeCanvas(N), r = rng(23);
  g.fillStyle = "#77766f"; g.fillRect(0, 0, N, N);
  const rows = 8, bh = N / rows;
  for (let y = 0; y < rows; y++) {
    let x = -r() * 70;
    while (x < N) {
      const w = 70 + r() * 80, v = 0.82 + r() * 0.3;
      g.fillStyle = `rgb(${(150 * v) | 0},${(149 * v) | 0},${(141 * v) | 0})`;
      g.fillRect(x + 2, y * bh + 2, w - 4, bh - 4);
      x += w;
    }
  }
  for (let i = 0; i < 80; i++) {
    const x = r() * N, w = 3 + r() * 26, y0 = r() * N * 0.7, h = 60 + r() * 320, gr = g.createLinearGradient(0, y0, 0, y0 + h);
    gr.addColorStop(0, "rgba(28,30,28,0)"); gr.addColorStop(0.35, `rgba(28,30,28,${0.12 + r() * 0.28})`); gr.addColorStop(1, "rgba(28,30,28,0)");
    g.fillStyle = gr; g.fillRect(x, y0, w, h);
  }
  for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.5 ? `rgba(20,24,20,${r() * 0.12})` : `rgba(230,228,220,${r() * 0.08})`; g.beginPath(); g.arc(r() * N, r() * N, 1 + r() * 7, 0, 7); g.fill(); }
  return tex(c, true, 1);
}
/** Vữa xám ấm trát tường Cổng Tiền (một ô 4 m), theo ảnh chụp cổng hôm nay: loang màu, vệt nước mưa chảy dọc, mốc đen, vết rạn, lỗ sứt. */
function plasterTex() {
  const N = 512, [c, g] = makeCanvas(N), img = g.createImageData(N, N), r = rng(61);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const m = fbm((x / N) * 5, (y / N) * 5, 4, 31, 5), f = fbm((x / N) * 28, (y / N) * 28, 2, 33, 28), k = 150 + (m - 0.5) * 56 + (f - 0.5) * 22, i = (y * N + x) * 4;
    img.data[i] = k * 1.03; img.data[i + 1] = k; img.data[i + 2] = k * 0.9; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 46; i++) { // vệt nước mưa: sẫm, mờ dần xuống dưới
    const x = r() * N, w = 3 + r() * 20, y0 = r() * N * 0.6, h = 90 + r() * 330, gr = g.createLinearGradient(0, y0, 0, y0 + h);
    gr.addColorStop(0, "rgba(34,32,26,0)"); gr.addColorStop(0.3, `rgba(34,32,26,${0.04 + r() * 0.13})`); gr.addColorStop(1, "rgba(34,32,26,0)");
    g.fillStyle = gr; g.fillRect(x, y0, w, h);
  }
  for (let i = 0; i < 520; i++) { g.fillStyle = r() < 0.55 ? `rgba(24,26,20,${r() * 0.14})` : `rgba(236,232,220,${r() * 0.1})`; g.beginPath(); g.arc(r() * N, r() * N, 1 + r() * 9, 0, 7); g.fill(); }
  g.lineCap = "round";
  for (let i = 0; i < 16; i++) { // vết rạn
    let x = r() * N, y = r() * N, a = r() * 6.28;
    g.strokeStyle = `rgba(26,24,20,${0.3 + r() * 0.3})`; g.lineWidth = 0.8 + r() * 1.1; g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 12; j++) { a += (r() - 0.5) * 1.1; x += Math.cos(a) * (6 + r() * 14); y += Math.sin(a) * (6 + r() * 14); g.lineTo(x, y); }
    g.stroke();
  }
  for (let i = 0; i < 46; i++) { // lỗ sứt do đạn, mảnh bom
    const x = r() * N, y = r() * N, rad = 1.6 + r() * 3.6;
    g.fillStyle = "rgba(220,214,200,.55)"; g.beginPath(); g.arc(x - 0.8, y - 0.8, rad + 1.2, 0, 7); g.fill();
    g.fillStyle = "rgba(38,34,28,.75)"; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  return tex(c, true, 1);
}
/** Mảng chạm chữ vạn hai bên vòm Cổng Tiền (rộng 1 m, cao 3,5 m): nét sâu sẫm, nét nổi sáng lệch một chút cho có khối. */
function reliefTex() {
  const W = 64, H = 224, [c, g] = makeCanvas(W, H), r = rng(67);
  g.fillStyle = "#8d887c"; g.fillRect(0, 0, W, H);
  const s = 32, a = s * 0.36;
  const draw = (dx, color, w) => {
    g.strokeStyle = color; g.lineWidth = w; g.lineCap = "square";
    for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) {
      const cx = x + s / 2 + dx, cy = y + s / 2 + dx;
      g.beginPath();
      g.moveTo(cx - a, cy); g.lineTo(cx + a, cy); g.moveTo(cx, cy - a); g.lineTo(cx, cy + a);
      g.moveTo(cx, cy - a); g.lineTo(cx + a, cy - a); g.moveTo(cx + a, cy); g.lineTo(cx + a, cy + a);
      g.moveTo(cx, cy + a); g.lineTo(cx - a, cy + a); g.moveTo(cx - a, cy); g.lineTo(cx - a, cy - a);
      g.stroke();
    }
  };
  draw(1.6, "rgba(226,222,210,.7)", 3); draw(0, "#4a473f", 3);
  for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(30,28,24,${r() * 0.14})`; g.beginPath(); g.arc(r() * W, r() * H, 1 + r() * 4, 0, 7); g.fill(); }
  return tex(c, true, 1);
}
/** Tường gạch cổ trên mặt thành (một ô 4 m, viên gạch 25 × 12,5 cm). kind "nay": gạch đỏ phủ rêu, dây leo bám; kind "ruin": gạch bạc màu
 *  loang mảng vữa vôi trắng, vết khói, những viên đã bật ra (năm 1972). Trả về ảnh màu và ảnh độ nhám. */
function mossBrickTex(kind) {
  const ruin = kind === "ruin", N = 512, [c, g] = makeCanvas(N), [cb, gb] = makeCanvas(N), r = rng(ruin ? 83 : 79);
  const rows = 32, cols = 16, bh = N / rows, bw = N / cols;
  g.fillStyle = ruin ? "#5a544c" : "#3d332b"; g.fillRect(0, 0, N, N);
  gb.fillStyle = "#2b2b2b"; gb.fillRect(0, 0, N, N);
  for (let y = 0; y < rows; y++) for (let x = -1; x <= cols; x++) {
    if (r() < (ruin ? 0.05 : 0.025)) continue; // viên bật ra: để lõm
    const ox = x * bw + (y % 2 ? bw / 2 : 0) + (r() - 0.5) * 1.6, oy = y * bh + (r() - 0.5) * 0.8, v = 0.68 + r() * 0.6, burnt = r() < 0.12 ? 0.72 : 1;
    const cr = ruin ? 142 : 160, cg = ruin ? 112 : 94, cbb = ruin ? 98 : 72;
    g.fillStyle = `rgb(${(cr * v * burnt) | 0},${(cg * v * burnt * (0.92 + r() * 0.16)) | 0},${(cbb * v * burnt) | 0})`;
    g.fillRect(ox + 1, oy + 1, bw - 2, bh - 2);
    const gv = (170 + r() * 70) | 0;
    gb.fillStyle = `rgb(${gv},${gv},${gv})`; gb.fillRect(ox + 1, oy + 1, bw - 2, bh - 2);
  }
  if (ruin) {
    for (let i = 0; i < 14; i++) { // mảng vữa vôi còn sót, bạc trắng
      const cx = r() * N, cy = r() * N, rad = 18 + r() * 56;
      for (let k = 0; k < 7; k++) {
        g.fillStyle = `rgba(${196 + ((r() * 18) | 0)},${188 + ((r() * 18) | 0)},${172 + ((r() * 18) | 0)},${0.05 + r() * 0.11})`;
        g.beginPath(); g.ellipse(cx + (r() - 0.5) * rad, cy + (r() - 0.5) * rad * 0.8, rad * (0.3 + r() * 0.4), rad * (0.2 + r() * 0.3), r() * 3, 0, 7); g.fill();
      }
    }
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(18,15,12,${0.08 + r() * 0.2})`; g.beginPath(); g.ellipse(r() * N, r() * N, 6 + r() * 26, 4 + r() * 18, r() * 3, 0, 7); g.fill(); }
  } else {
    for (let i = 0; i < 300; i++) { // rêu, địa y
      g.fillStyle = r() < 0.75 ? `rgba(${58 + ((r() * 24) | 0)},${92 + ((r() * 30) | 0)},${38 + ((r() * 18) | 0)},${0.12 + r() * 0.34})` : `rgba(150,160,120,${0.08 + r() * 0.16})`;
      g.beginPath(); g.ellipse(r() * N, r() * N, 3 + r() * 20, 2 + r() * 12, r() * 3, 0, 7); g.fill();
    }
    for (let i = 0; i < 26; i++) { // vệt rêu đen chảy dọc
      const x = r() * N, w = 4 + r() * 16, y0 = r() * N, h = 50 + r() * 200, gr = g.createLinearGradient(0, y0, 0, y0 + h);
      gr.addColorStop(0, "rgba(24,30,18,0)"); gr.addColorStop(0.4, `rgba(24,30,18,${0.2 + r() * 0.25})`); gr.addColorStop(1, "rgba(24,30,18,0)");
      g.fillStyle = gr; g.fillRect(x, y0, w, h);
    }
  }
  for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.6 ? `rgba(20,16,12,${r() * 0.1})` : `rgba(220,206,180,${r() * 0.06})`; g.beginPath(); g.arc(r() * N, r() * N, 1 + r() * 5, 0, 7); g.fill(); }
  // góc ảnh (24 px) là mặt trên tường: đất phủ bụi gạch (1972) hay cỏ rêu (hôm nay); mặt trên tường lấy màu ở đây
  g.fillStyle = ruin ? "#8a7d6c" : "#5b7a36"; g.fillRect(0, 0, 24, 24);
  for (let i = 0; i < 60; i++) { g.fillStyle = ruin ? `rgba(${60 + ((r() * 90) | 0)},${52 + ((r() * 80) | 0)},${44 + ((r() * 70) | 0)},.5)` : `rgba(${50 + ((r() * 40) | 0)},${90 + ((r() * 50) | 0)},${30 + ((r() * 30) | 0)},.5)`; g.fillRect(r() * 24, r() * 24, 1 + r() * 3, 1 + r() * 3); }
  gb.fillStyle = "#8a8a8a"; gb.fillRect(0, 0, 24, 24);
  return { map: tex(c, true, 1), bump: tex(cb, false, 1) };
}
/** Vân lá cho tán cây: chấm sáng tối nhỏ, nhân với màu của từng cây. */
function leafTex() {
  const N = 256, [c, g] = makeCanvas(N), r = rng(97);
  g.fillStyle = "#c2c2c2"; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 4200; i++) {
    const v = (r() < 0.5 ? 150 + r() * 36 : 205 + r() * 50) | 0;
    g.fillStyle = `rgba(${v},${v},${v},${0.35 + r() * 0.4})`;
    g.beginPath(); g.ellipse(r() * N, r() * N, 1 + r() * 3.2, 0.8 + r() * 2, r() * 3, 0, 7); g.fill();
  }
  return tex(c, true, 1);
}
/** Mặt tiền nhà phố, một gian rộng 3,4 m cao 3,3 m (một tầng): cửa sổ kính xanh khung sáng, bệ cửa, vệt nước chảy; góc ảnh để trống làm mái bằng. */
function facadeTex() {
  const N = 128, [c, g] = makeCanvas(N), r = rng(101);
  g.fillStyle = "#f2f2ee"; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(80,76,66,${r() * 0.05})`; g.beginPath(); g.arc(r() * N, r() * N, 2 + r() * 9, 0, 7); g.fill(); }
  const x0 = 38, y0 = 30, w = 52, h = 64;
  g.fillStyle = "rgba(60,56,48,.28)"; g.fillRect(x0 - 3, y0 + h + 3, w + 6, 6); // bóng dưới bệ
  g.fillStyle = "#d8d6cc"; g.fillRect(x0 - 4, y0 - 4, w + 8, h + 8);       // khung
  g.fillStyle = "#4f6678"; g.fillRect(x0, y0, w, h);                        // kính
  const gr = g.createLinearGradient(x0, y0, x0 + w, y0 + h); gr.addColorStop(0, "rgba(190,210,225,.45)"); gr.addColorStop(0.5, "rgba(190,210,225,0)"); g.fillStyle = gr; g.fillRect(x0, y0, w, h);
  g.fillStyle = "#e6e4da"; g.fillRect(x0 + w / 2 - 1.5, y0, 3, h); g.fillRect(x0, y0 + h * 0.38, w, 3); // chấn song cửa
  g.fillStyle = "#c9c6ba"; g.fillRect(x0 - 7, y0 + h + 3, w + 14, 4);         // bệ cửa
  const sg = g.createLinearGradient(0, y0 + h + 7, 0, N); sg.addColorStop(0, "rgba(70,64,52,.22)"); sg.addColorStop(1, "rgba(70,64,52,0)"); g.fillStyle = sg; g.fillRect(x0 - 2, y0 + h + 7, w + 4, N);
  return tex(c, true, 1);
}
/** Gạch lát, một ô 2 m: đá xám (các trục đường) hoặc gạch đỏ (quảng trường, sân thượng của đài). */
function paveTex(kind) {
  const N = 256, red = kind === "red", [c, g] = makeCanvas(N), r = rng(red ? 31 : 37);
  g.fillStyle = red ? "#8d5848" : "#6a6c69"; g.fillRect(0, 0, N, N);
  const rows = red ? 10 : 8, cols = red ? 5 : 4, bh = N / rows, bw = N / cols;
  for (let y = 0; y < rows; y++) for (let x = -1; x <= cols; x++) {
    const ox = x * bw + (y % 2 ? bw / 2 : 0), v = 0.86 + r() * 0.24;
    g.fillStyle = red ? `rgb(${(200 * v) | 0},${(124 * v) | 0},${(100 * v) | 0})` : `rgb(${(152 * v) | 0},${(154 * v) | 0},${(151 * v) | 0})`;
    g.fillRect(ox + 1.5, y * bh + 1.5, bw - 3, bh - 3);
  }
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.06})`; g.beginPath(); g.arc(r() * N, r() * N, 1 + r() * 6, 0, 7); g.fill(); }
  return tex(c, true, 1);
}
/** Bồn hoa: lá xanh sẫm điểm hoa đỏ, cam, vàng (một ô 1 m). */
function flowerTex() {
  const N = 128, [c, g] = makeCanvas(N), r = rng(43), fl = ["#d8342a", "#e8562a", "#f08a24", "#c92a3a", "#f2b632"];
  g.fillStyle = "#3f7d2f"; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 260; i++) { g.fillStyle = r() < 0.5 ? "#4f9139" : "#2f6526"; g.beginPath(); g.arc(r() * N, r() * N, 2 + r() * 5, 0, 7); g.fill(); }
  for (let i = 0; i < 140; i++) { g.fillStyle = fl[(r() * fl.length) | 0]; g.beginPath(); g.arc(r() * N, r() * N, 1.2 + r() * 2.4, 0, 7); g.fill(); }
  return tex(c, true, 1);
}
/** Mặt hào hôm nay phủ bèo, rêu loang lổ (gần trắng, nhân với màu nước; một ô 70 m). */
function algaeTex() {
  const N = 256, [c, g] = makeCanvas(N), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = fbm((x / N) * 6, (y / N) * 6, 4, 21, 6), w = smooth(0.4, 0.62, v), k = 192 + w * 46, i = (y * N + x) * 4;
    img.data[i] = k * 0.95; img.data[i + 1] = k; img.data[i + 2] = k * 0.84; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, true, 1 / 70);
}
function noiseTex(N = 256, scale = 16, seed = 3) {
  const [c, g] = makeCanvas(N), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = fbm((x / N) * scale, (y / N) * scale, 4, seed, scale) * 255;
    const i = (y * N + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, false);
}
function waterNormalTex() {
  const N = 256, S = 8, [c, g] = makeCanvas(N), img = g.createImageData(N, N), hgt = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    hgt[y * N + x] = fbm(u * S, v * S, 4, 7, S) * 1.5 + 0.06 * Math.sin((u * 3 + v * 2) * Math.PI * 2) + 0.04 * Math.sin((u * -2 + v * 5) * Math.PI * 2);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const hx = hgt[y * N + ((x + 1) % N)] - hgt[y * N + ((x - 1 + N) % N)];
    const hy = hgt[((y + 1) % N) * N + x] - hgt[((y - 1 + N) % N) * N + x];
    let nx = -hx * 4, ny = -hy * 4, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * N + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, false, 1 / 45);
}
/** Ô ruộng lặp lại cho nền xa ngoài bản đồ (gần trắng, nhân với màu nền xa của từng lúc). */
function fieldsTex() {
  const N = 512, [c, g] = makeCanvas(N), r = rng(41);
  g.fillStyle = "#e6e6e6"; g.fillRect(0, 0, N, N);
  for (let bx = 0; bx < N; bx += 64) for (let bz = 0; bz < N; bz += 64) {
    const cw = 14 + r() * 12, cd = 10 + r() * 9;
    for (let x = 0; x < 64; x += cw) for (let z = 0; z < 64; z += cd) {
      const v = (196 + r() * 59) | 0;
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(bx + x, bz + z, cw - 1.2, cd - 1.2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 900, 1 / 900); t.anisotropy = ANISO;
  return t;
}
function tileTex() {
  const N = 256, [c, g] = makeCanvas(N);
  for (let x = 0; x < N; x += 16) {
    const gr = g.createLinearGradient(x, 0, x + 16, 0);
    gr.addColorStop(0, "#6f6f6f"); gr.addColorStop(0.5, "#e6e6e6"); gr.addColorStop(1, "#6f6f6f");
    g.fillStyle = gr; g.fillRect(x, 0, 16, N);
  }
  g.fillStyle = "rgba(0,0,0,.35)";
  for (let y = 0; y < N; y += 21) g.fillRect(0, y, N, 2.5);
  return tex(c, true, 0.5);
}
function spriteTex(kind) {
  const N = kind === "smoke" ? 128 : 64, [c, g] = makeCanvas(N), r = rng(kind === "smoke" ? 5 : 9);
  if (kind === "smoke") {
    for (let i = 0; i < 26; i++) {
      const x = N / 2 + (r() - 0.5) * N * 0.36, y = N / 2 + (r() - 0.5) * N * 0.36, rad = N * (0.12 + r() * 0.2);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(255,255,255,${0.2 + r() * 0.2})`); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, N, N);
    }
  } else {
    const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.18, "rgba(255,255,255,.85)");
    gr.addColorStop(0.45, "rgba(255,255,255,.22)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, N, N);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// ---------- Tranh mặt bằng cho từng thời kỳ (đường, sân, ruộng, hố bom…), phủ lên mặt đất ----------
function paintPlan(era, L) {
  const N = PLAN_N, [c, g] = makeCanvas(N), k = N / PLAN.size, W = PLAN.size;
  g.setTransform(k, 0, 0, k, -PLAN.x0 * k, -PLAN.z0 * k);
  const r = rng(era === "1972" ? 72 : era === "nguyen" ? 18 : 26);
  const path = (pts, close) => { g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); if (close) g.closePath(); };
  const fill = (pts, color) => { path(pts, true); g.fillStyle = color; g.fill(); };
  const stroke = (pts, color, w, close = false, dash = null) => {
    path(pts, close); g.strokeStyle = color; g.lineWidth = w; g.lineJoin = g.lineCap = "round";
    g.setLineDash(dash || []); g.stroke(); g.setLineDash([]);
  };
  const blot = (colors, n, r0, r1, alpha, area) => {
    for (let i = 0; i < n; i++) {
      const [x0, z0, w0] = area || [PLAN.x0, PLAN.z0, W];
      g.fillStyle = colors[(r() * colors.length) | 0];
      g.globalAlpha = alpha * (0.35 + r() * 0.65);
      g.beginPath(); g.ellipse(x0 + r() * w0, z0 + r() * w0, r0 + r() * (r1 - r0), r0 + r() * (r1 - r0), r() * 3, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  };
  const ring = (outer, inner, color) => { g.beginPath(); path(outer, true); const p = [...inner].reverse(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); g.closePath(); g.fillStyle = color; g.fill("evenodd"); };
  const lot = (h, pad, color) => { g.save(); g.translate(h.x, h.z); g.rotate(h.rot); g.fillStyle = color; g.fillRect(-h.w / 2 - pad, -h.d / 2 - pad, h.w + pad * 2, h.d + pad * 2); g.restore(); };
  const inner = offsetLoop(OUTLINE, T), innerFoot = offsetLoop(OUTLINE, T + 12);
  const moatO = offsetOut(OUTLINE, MOAT_OUT), moatI = offsetOut(OUTLINE, MOAT_IN);
  const base = { nay: "#5c8a3b", nguyen: "#6c9944", 1972: "#72665a" }[era];
  g.fillStyle = base; g.fillRect(PLAN.x0, PLAN.z0, W, W);
  if (era === "nay") blot(["#4f7d33", "#6a9a45", "#7aa34f", "#557f3a", "#8a9a5a"], 2600, 8, 46, 0.35);
  if (era === "nguyen") {
    blot(["#5f8f3c", "#78a44a", "#86a955"], 1400, 10, 50, 0.3);
    // ruộng lúa: ô chữ nhật nhiều màu, bờ ruộng sẫm
    const paddy = ["#86b04f", "#9cbf5c", "#77a447", "#b5c46a", "#6a9a40", "#7e9c78", "#a9bd5e"];
    for (let bx = PLAN.x0; bx < PLAN.x0 + W; bx += 120) for (let bz = PLAN.z0; bz < PLAN.z0 + W; bz += 120) {
      const a = (r() - 0.5) * 0.25, cw = 28 + r() * 16, cd = 20 + r() * 12;
      g.save(); g.translate(bx + 60, bz + 60); g.rotate(a);
      for (let x = -64; x < 64; x += cw) for (let z = -64; z < 64; z += cd) {
        g.fillStyle = paddy[(r() * paddy.length) | 0]; g.fillRect(x, z, cw - 0.8, cd - 0.8);
      }
      g.restore();
    }
    for (const v of L.villages) {
      g.fillStyle = "#4b7633"; g.beginPath(); g.arc(v.x, v.z, v.r + 10, 0, 7); g.fill();
      blot(["#3f6a2b", "#55823a"], 30, 4, 12, 0.6, [v.x - v.r, v.z - v.r, v.r * 2]);
      g.strokeStyle = "#3a6127"; g.lineWidth = 7; g.beginPath(); g.arc(v.x, v.z, v.r + 9, 0, 7); g.stroke();
      for (const h of L.huts) if (Math.hypot(h.x - v.x, h.z - v.z) < v.r + 2) lot(h, 2.5, "#a8936c");
    }
  }
  if (era === "1972") blot(["#54483b", "#8a7b66", "#3d342b", "#7d786f", "#2c241d", "#a39682", "#9d9484"], 3200, 6, 40, 0.45);
  // đường
  for (const rd of ROADS) {
    if (era === "nguyen") { if (rd.kind === "ring" || rd.w >= 12 || rd.kind === "river") stroke(rd.pts, "#b39d78", rd.kind === "ring" ? 6 : 5, false); continue; }
    if (era === "1972") { stroke(rd.pts, "#6d6457", rd.w, false); stroke(rd.pts, "#4b443b", rd.w * 0.55, false, [14, 9]); continue; }
    stroke(rd.pts, "#8c877c", rd.w + 3); stroke(rd.pts, "#56544f", rd.w);
    if (rd.w >= 12) stroke(rd.pts, "rgba(240,236,220,.8)", 0.35, false, [4, 6]);
  }
  // nhà cửa
  if (era === "nay") for (const h of L.houses) lot(h, 2.2, "#b8b0a2");
  if (era === "1972") for (const h of L.houses) if (h.keep < 0.82) { lot(h, 4, "#6f665c"); blot(["#857a6c", "#4c443b"], 8, 0.6, 2.5, 0.8, [h.x - 6, h.z - 6, 12]); }
  // sông: bãi ven sông, lòng sông (nước phủ lên)
  stroke(RIVER, era === "1972" ? "#6d5c48" : "#c8b791", (RIVER_HALF + 22) * 2);
  stroke(RIVER, era === "1972" ? "#3d3a30" : "#2f4a45", (RIVER_HALF + 4) * 2);
  // hào nước, bờ hào
  ring(moatO, moatI, era === "1972" ? "#3e3a30" : "#2f4640");
  stroke(moatO, era === "nguyen" ? "#8a7658" : era === "1972" ? "#5e5244" : "#a59a88", 3, true);
  stroke(moatI, era === "nguyen" ? "#8a7658" : era === "1972" ? "#5e5244" : "#a59a88", 3, true);
  // trong thành
  g.save(); path(inner, true); g.clip();
  if (era === "nay") {
    g.fillStyle = "#679b43"; g.fillRect(-H, -H, 2 * H, 2 * H);
    blot(["#5b8f3a", "#74a84d", "#81b056", "#5f8a3c"], 700, 6, 30, 0.35, [-H, -H, 2 * H]);
    stroke(innerFoot, "rgba(40,60,25,.25)", 10, true);
    // lối đi trên các bãi cỏ
    const pathC = "#c8c2b2";
    g.strokeStyle = pathC; g.lineWidth = 3; g.lineCap = "round";
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const near = sx > 0 && sz > 0; // góc có các nhà trưng bày
      g.beginPath(); g.moveTo(sx * (sz > 0 ? 22 : 18), sz * 120); g.quadraticCurveTo(sx * 120, sz * 120, sx * 150, sz * 24); g.stroke();
      g.beginPath(); g.ellipse(sx * (near ? 170 : 150), sz * (near ? 100 : 160), near ? 40 : 52, 36, sx * sz * 0.3, 0, 7); g.stroke();
      if (!near) { g.beginPath(); g.moveTo(sx * 60, sz * 230); g.quadraticCurveTo(sx * 150, sz * 200, sx * 228, sz * 70); g.stroke(); }
    }
    stroke([[14.6, 150], [74, 150]], pathC, 4); stroke([[22, 197], [46, 197]], pathC, 4);
    // ba trục phụ lát đá; trục Cổng Tiền rộng 24 m, sân rộng sau cổng, giữa lát gạch đỏ đoạn gần đài, bồn hoa hai bên, bồn cây giữa
    g.fillStyle = "#a3a49f"; g.fillRect(-4, -H, 8, H - 24); g.fillRect(24, -5, H - 24, 10); g.fillRect(-H, -5, H - 24, 10);
    g.fillStyle = "#8f908b"; g.fillRect(-12, 22, 24, 194); g.fillRect(-22, 214, 44, H - 214);
    g.fillStyle = "#b8775f"; g.fillRect(-4.5, 22, 9, 74);
    g.fillStyle = "#3c6a2c";
    for (const [a, b] of BEDS) { g.fillRect(12.3, a, 2.3, b - a); g.fillRect(-14.6, a, 2.3, b - a); }
    for (const [a, b] of PLANTERS) g.fillRect(-0.8, a, 1.6, b - a);
    // quảng trường tròn lát gạch đỏ, gò cỏ và sân thượng ở giữa
    g.fillStyle = "#b9785f"; g.beginPath(); g.arc(0, 0, 26.5, 0, 7); g.fill();
    g.fillStyle = "#77a63d"; g.beginPath(); g.arc(0, 0, MEM.R0, 0, 7); g.fill();
    g.fillStyle = "#c98f78"; g.beginPath(); g.arc(0, 0, MEM.RT, 0, 7); g.fill();
    // nền các nhà trưng bày
    g.fillStyle = "#c9c0ae";
    for (const b of MUSEUM) g.fillRect(b.x - b.w / 2 - 4, b.z - b.d / 2 - 4, b.w + 8, b.d + 8);
  } else if (era === "nguyen") {
    g.fillStyle = "#74a048"; g.fillRect(-H, -H, 2 * H, 2 * H);
    blot(["#6a9642", "#80aa52", "#5f8b3c"], 500, 6, 26, 0.35, [-H, -H, 2 * H]);
    stroke([[0, -H], [0, H]], "#c4ae86", 8); stroke([[-H, 0], [H, 0]], "#c4ae86", 8);
    g.fillStyle = "#b8a47e"; g.fillRect(-58, -72, 116, 84); g.fillRect(-14, 12, 28, 40);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { g.fillStyle = "#b5a27f"; g.fillRect(sx * 150 - 34, sz * 150 - 32, 68, 64); }
    g.fillStyle = "#b5a27f"; g.fillRect(-205, -20, 50, 40);
  } else {
    blot(["#4a3f33", "#7c6d58", "#2f271f", "#8c7d68", "#a09682"], 600, 4, 24, 0.5, [-H, -H, 2 * H]);
    stroke([[0, -H], [0, H]], "#6b6050", 7, false, [12, 10]); stroke([[-H, 0], [H, 0]], "#6b6050", 7, false, [12, 10]);
    // giao thông hào: đường gấp khúc chạy dọc chân tường và quanh trung tâm
    const zig = (pts) => { stroke(pts, "#7d6a55", 3.6); stroke(pts, "#211912", 2.1); };
    const t1 = offsetLoop(OUTLINE, T + 34);
    for (let i = 0; i < t1.length; i += 2) {
      const a = t1[i], b = t1[(i + 1) % t1.length], pts = [];
      for (let t = 0; t <= 1.001; t += 0.1) { const o = (Math.round(t * 10) % 2 ? 4 : -4); const [nx, nz] = inward(a, b); pts.push([lerp(a[0], b[0], t) + nx * o, lerp(a[1], b[1], t) + nz * o]); }
      zig(pts);
    }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283, pts = []; for (let j = 0; j <= 8; j++) { const rr = 70 + (j % 2 ? 7 : -7); const aa = a + j * 0.09; pts.push([Math.cos(aa) * rr, Math.sin(aa) * rr]); } zig(pts); }
    for (const s of L.ruinsIn) lot({ ...s, w: s.w + 6, d: s.d + 6 }, 0, "#5d554b");
  }
  g.restore();
  // dải cỏ hay đất giữa tường và hào
  ring(moatI, OUTLINE, era === "1972" ? "#695c4d" : era === "nguyen" ? "#719a47" : "#62903f");
  if (era === "1972") {
    for (const cr of L.craters) {
      const gr = g.createRadialGradient(cr.x, cr.z, 0, cr.x, cr.z, cr.r * 1.3);
      gr.addColorStop(0, "rgba(28,21,16,.95)"); gr.addColorStop(0.45, "rgba(52,41,31,.9)");
      gr.addColorStop(0.72, "rgba(186,170,146,.88)"); gr.addColorStop(1, "rgba(120,104,86,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(cr.x, cr.z, cr.r * 1.3, 0, 7); g.fill();
    }
    blot(["rgba(15,12,10,1)"], 160, 6, 22, 0.3);
  }
  // mép tranh nhạt dần sang màu nền xa cho khỏi lộ đường viền vuông của bản đồ
  const farC = era === "1972" ? "84,70,55" : era === "nguyen" ? "112,147,68" : "83,117,55"; // màu nền xa nhân với ô ruộng (khoảng 0,9)
  for (const [x0, z0, x1, z1] of [[PLAN.x0, 0, PLAN.x0 + 170, 0], [PLAN.x0 + W, 0, PLAN.x0 + W - 170, 0], [0, PLAN.z0, 0, PLAN.z0 + 170], [0, PLAN.z0 + W, 0, PLAN.z0 + W - 170]]) {
    const gr = g.createLinearGradient(x0, z0, x1, z1);
    gr.addColorStop(0, `rgba(${farC},1)`); gr.addColorStop(1, `rgba(${farC},0)`);
    g.fillStyle = gr; g.fillRect(PLAN.x0, PLAN.z0, W, W);
  }
  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------- Dựng hình: gom hình theo vật liệu rồi gộp lại cho ít lệnh vẽ ----------
class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; }
  tri(a, b, c, hint, ua = [0, 0], ub = [1, 0], uc = [0, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(...a, ...b, ...c); this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz); this.u.push(...ua, ...ub, ...uc);
  }
  quad(a, b, c, d, hint, ua = [0, 0], ub = [1, 0], uc = [1, 1], ud = [0, 1]) { this.tri(a, b, c, hint, ua, ub, uc); this.tri(a, c, d, hint, ua, uc, ud); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2));
    return g;
  }
}
function mergeGeos(list) {
  const geos = list.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of geos) { if (!g.attributes.normal) g.computeVertexNormals(); total += g.attributes.position.count; }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  let o = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}
class Bucket {
  constructor() { this.m = new Map(); }
  add(key, geo, matrix) { if (matrix) geo.applyMatrix4(matrix); if (!this.m.has(key)) this.m.set(key, []); this.m.get(key).push(geo); }
  meshes(mats, group, { cast = true } = {}) {
    for (const [key, list] of this.m) {
      const mesh = new THREE.Mesh(mergeGeos(list), mats[key]);
      mesh.castShadow = cast && key !== "water"; mesh.receiveShadow = true; mesh.name = key;
      group.add(mesh);
    }
  }
}
const M4 = () => new THREE.Matrix4();
const at = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => M4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** Đặt lại tọa độ ảnh theo mét thật (mặt nằm lấy x, z; mặt đứng lấy chiều ngang và y), s mét một ô; gọi sau khi đã dời, xoay hình. */
function uvWorld(g, s = 2) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i) / s, p.getZ(i) / s);
    else if (ax >= az) uv.setXY(i, p.getZ(i) / s, p.getY(i) / s);
    else uv.setXY(i, p.getX(i) / s, p.getY(i) / s);
  }
  uv.needsUpdate = true;
  return g;
}
/** Mặt tròn quanh tâm từ bán kính r0 đến r1, cao h(r). Đỉnh rơi vào lối cắt được dồn ra mép lối (mép thẳng, khít với tường),
 *  tam giác bắc ngang lối thì bỏ. */
function polarSurface(b, r0, r1, nr, na, h, cuts, uvs = 2) {
  const P = [], S = [];
  for (let i = 0; i <= nr; i++) for (let j = 0; j < na; j++) {
    const r = lerp(r0, r1, i / nr), a = ((j + 0.5) / na) * Math.PI * 2;
    let x = Math.sin(a) * r, z = Math.cos(a) * r, tag = -1;
    for (let k = 0; k < cuts.length; k++) {
      const c = cuts[k], px = x - c.o[0], pz = z - c.o[1], u = px * c.d[0] + pz * c.d[1], v = -px * c.d[1] + pz * c.d[0];
      if (u > c.a0 && u < c.a1 && Math.abs(v) < c.hw) {
        const vv = v < 0 ? -c.hw : c.hw;
        x = c.o[0] + c.d[0] * u - c.d[1] * vv; z = c.o[1] + c.d[1] * u + c.d[0] * vv; tag = k * 2 + (v < 0 ? 0 : 1);
        break;
      }
    }
    P.push([x, h(Math.hypot(x, z)), z]); S.push(tag);
  }
  const id = (i, j) => i * na + (j % na);
  for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) {
    const q = [id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i + 1, j)];
    for (const [a, c, d] of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) {
      const t = [S[a], S[c], S[d]].filter((s) => s >= 0);
      if (t.some((s) => s >> 1 === t[0] >> 1 && s !== t[0])) continue; // bắc ngang lối cắt
      if (t.length === 3 && t[0] === t[1] && t[1] === t[2]) continue; // dẹt, nằm hẳn trên mép lối
      const A = P[a], C = P[c], D = P[d];
      b.tri(A, C, D, [0, 1, 0], [A[0] / uvs, A[2] / uvs], [C[0] / uvs, C[2] / uvs], [D[0] / uvs, D[2] / uvs]);
    }
  }
}
/** Vành tròn đặc (bờ viền, thành bồn) từ góc a0 đến a1, chừa các lối cắt. uvS: số mét một ô kết cấu (0 là không đặt). */
function arcBand(b, rIn, rOut, y0, y1, na, cuts = [], a0 = 0, a1 = Math.PI * 2, uvS = 0) {
  const P = (r, a, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
  for (let j = 0; j < na; j++) {
    const s0 = lerp(a0, a1, j / na), s1 = lerp(a0, a1, (j + 1) / na), sm = (s0 + s1) / 2, rm = (rIn + rOut) / 2;
    if (cuts.length && inCuts(Math.sin(sm) * rm, Math.cos(sm) * rm, cuts, 0.05)) continue;
    const nx = Math.sin(sm), nz = Math.cos(sm);
    const side = (r, sg) => {
      const q = [P(r, s0, y0), P(r, s1, y0), P(r, s1, y1), P(r, s0, y1)];
      const uv = uvS ? [[s0 * r, y0], [s1 * r, y0], [s1 * r, y1], [s0 * r, y1]].map(([u, v]) => [u / uvS, v / uvS]) : [];
      b.quad(...q, [nx * sg, 0, nz * sg], ...uv);
    };
    side(rOut, 1);
    if (rIn > 0) side(rIn, -1);
    const t = [P(rIn, s0, y1), P(rIn, s1, y1), P(rOut, s1, y1), P(rOut, s0, y1)];
    b.quad(...t, [0, 1, 0], ...(uvS ? t.map((p) => [p[0] / uvS, p[2] / uvS]) : []));
  }
}
/** Tường thẳng dọc lối cắt c: mặt trong ở độ lệch side (âm là bên trái), dày t ra ngoài, chân y = -0,1, đỉnh top(u, điểm mép ngoài). */
function slopedWall(b, c, side, t, u0, u1, top, n = 12) {
  const [ox, oz] = c.o, [dx, dz] = c.d, nx = -dz, nz = dx, sg = Math.sign(side), vIn = side, vOut = side + sg * t;
  const P = (u, v, y) => [ox + dx * u + nx * v, y, oz + dz * u + nz * v];
  const ht = (u) => top(u, P(u, vOut, 0));
  for (let i = 0; i < n; i++) {
    const ua = lerp(u0, u1, i / n), ub = lerp(u0, u1, (i + 1) / n), ha = ht(ua), hb = ht(ub);
    b.quad(P(ua, vIn, -0.1), P(ub, vIn, -0.1), P(ub, vIn, hb), P(ua, vIn, ha), [-nx * sg, 0, -nz * sg]);
    b.quad(P(ua, vOut, -0.1), P(ub, vOut, -0.1), P(ub, vOut, hb), P(ua, vOut, ha), [nx * sg, 0, nz * sg]);
    b.quad(P(ua, vIn, ha), P(ub, vIn, hb), P(ub, vOut, hb), P(ua, vOut, ha), [0, 1, 0]);
  }
  for (const [u, s] of [[u0, -1], [u1, 1]]) { const h = ht(u); b.quad(P(u, vIn, -0.1), P(u, vOut, -0.1), P(u, vOut, h), P(u, vIn, h), [dx * s, 0, dz * s]); }
}

/** Mái bốn mái kiểu Việt: bốn góc chân mái hơi cong lên. w dọc trục x, d dọc trục z. */
function hipRoof(w, d, h, over = 0.6, up = 0.3) {
  if (w < d) { const g = hipRoof(d, w, h, over, up); g.applyMatrix4(M4().makeRotationY(Math.PI / 2)); return g; }
  const W = w / 2 + over, D = d / 2 + over, rd = (w - d) / 2;
  const c = [[-W, up, -D], [W, up, -D], [W, up, D], [-W, up, D]], m = [[0, 0, -D], [W, 0, 0], [0, 0, D], [-W, 0, 0]];
  const r0 = [-rd, h, 0], r1 = [rd, h, 0], b = new Builder();
  const uv = (p) => [p[0] * 0.5, (p[1] + Math.abs(p[2])) * 0.5], uvs = (p) => [p[2] * 0.5, (p[1] + Math.abs(p[0])) * 0.5];
  const t = (a, bb, cc, hint, f = uv) => b.tri(a, bb, cc, hint, f(a), f(bb), f(cc));
  t(c[3], m[2], r0, [0, 1, 1]); t(m[2], r1, r0, [0, 1, 1]); t(m[2], c[2], r1, [0, 1, 1]);
  t(c[1], m[0], r1, [0, 1, -1]); t(m[0], r0, r1, [0, 1, -1]); t(m[0], c[0], r0, [0, 1, -1]);
  t(c[2], m[1], r1, [1, 1, 0], uvs); t(m[1], c[1], r1, [1, 1, 0], uvs);
  t(c[0], m[3], r0, [-1, 1, 0], uvs); t(m[3], c[3], r0, [-1, 1, 0], uvs);
  return b.geo();
}

/** Tường dựng từng đoạn dọc đường viền; height(s0, s1, i) trả [cao đầu, cao cuối] hoặc null (đoạn sụp hẳn). */
function wallBand(b, outer, innerPts, { height, base = -0.8, chunk = 6, gaps = LOOP.gap, cum = LOOP.cum, tile = 4, topUV = null }) {
  const n = outer.length;
  for (let i = 0; i < n; i++) {
    if (gaps[i]) continue;
    const A = outer[i], B = outer[(i + 1) % n], Ai = innerPts[i], Bi = innerPts[(i + 1) % n];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]), steps = Math.max(1, Math.round(len / chunk));
    const [ix, iz] = inward(A, B), out = [-ix, 0, -iz], inn = [ix, 0, iz], dir = [(B[0] - A[0]) / len, 0, (B[1] - A[1]) / len];
    for (let j = 0; j < steps; j++) {
      const t0 = j / steps, t1 = (j + 1) / steps, s0 = cum[i] + len * t0, s1 = cum[i] + len * t1;
      const hh = height(s0, s1, i);
      if (!hh) continue;
      const [h0, h1] = hh;
      const a0 = [lerp(A[0], B[0], t0), lerp(A[1], B[1], t0)], a1 = [lerp(A[0], B[0], t1), lerp(A[1], B[1], t1)];
      const b0 = [lerp(Ai[0], Bi[0], t0), lerp(Ai[1], Bi[1], t0)], b1 = [lerp(Ai[0], Bi[0], t1), lerp(Ai[1], Bi[1], t1)];
      const P = (p, y) => [p[0], y, p[1]];
      const th = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
      const U = (s, y) => [s / tile, y / tile];
      b.quad(P(a0, base), P(a1, base), P(a1, h1), P(a0, h0), out, U(s0, base), U(s1, base), U(s1, h1), U(s0, h0));
      b.quad(P(b1, base), P(b0, base), P(b0, h0), P(b1, h1), inn, U(s1, base), U(s0, base), U(s0, h0), U(s1, h1));
      b.quad(P(a0, h0), P(a1, h1), P(b1, h1), P(b0, h0), [0, 1, 0], ...(topUV ? [topUV, topUV, topUV, topUV] : [U(s0, 0), U(s1, 0), U(s1, th), U(s0, th)]));
      b.quad(P(a0, base), P(b0, base), P(b0, h0), P(a0, h0), [-dir[0], 0, -dir[2]], U(0, base), U(th, base), U(th, h0), U(0, h0));
      b.quad(P(a1, base), P(b1, base), P(b1, h1), P(a1, h1), dir, U(0, base), U(th, base), U(th, h1), U(0, h1));
    }
  }
}
/** Dốc đất phía trong tường, từ mặt thành xuống đất. */
function rampBand(b, topPts, footPts, height, tile = 6) {
  const n = topPts.length;
  for (let i = 0; i < n; i++) {
    if (LOOP.gap[i] || LOOP.gap[(i - 1 + n) % n] || LOOP.gap[(i + 1) % n]) continue;
    const A = topPts[i], B = topPts[(i + 1) % n], Af = footPts[i], Bf = footPts[(i + 1) % n];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]), steps = Math.max(1, Math.round(len / 8));
    for (let j = 0; j < steps; j++) {
      const t0 = j / steps, t1 = (j + 1) / steps, s0 = LOOP.cum[i] + len * t0, s1 = LOOP.cum[i] + len * t1;
      const hh = height(s0, s1, i);
      if (!hh) continue;
      const p = (P, Q, t, y) => [lerp(P[0], Q[0], t), y, lerp(P[1], Q[1], t)];
      b.quad(p(A, B, t0, hh[0]), p(A, B, t1, hh[1]), p(Af, Bf, t1, 0), p(Af, Bf, t0, 0), [0, 1, 0], [s0 / tile, 0], [s1 / tile, 0], [s1 / tile, 2], [s0 / tile, 2]);
    }
  }
}
const gateDist = (s) => Math.min(...GATES.map((g) => { const d = Math.abs(s - g.s); return Math.min(d, LOOP.len - d); }));

/** Khối cổng: tường dày có vòm cửa, nhìn ra ngoài theo hướng (ox, oz). */
function gateBody(variant) {
  const w = GATE_W + 8, hh = variant === "1972" ? 5.6 : 7.8, depth = T + 4, aw = 2.6, ah = 4.4;
  const s = new THREE.Shape();
  s.moveTo(-w / 2, -0.8); s.lineTo(w / 2, -0.8); s.lineTo(w / 2, hh); s.lineTo(-w / 2, hh); s.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-aw, -0.7); hole.lineTo(aw, -0.7); hole.lineTo(aw, ah); hole.absarc(0, ah, aw, 0, Math.PI, false); hole.lineTo(-aw, -0.7);
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 12 });
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  if (variant === "1972") {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > hh - 0.01) p.setY(i, hh - 2.4 * (0.5 + 0.5 * Math.sin(p.getX(i) * 1.3 + p.getZ(i) * 0.7)) - (Math.abs(p.getX(i)) < 4 ? 1.2 : 0));
    g.computeVertexNormals();
  }
  return { geo: g, hh, depth };
}
function gateMatrix(gate, lift = 0) {
  const X = new THREE.Vector3(gate.ax, 0, gate.az), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3().crossVectors(X, Y);
  const outward = Z.x * gate.ox + Z.z * gate.oz > 0, depth = T + 4;
  const o = outward ? 2 - depth : 2; // gốc khung ở mặt trong (khối đi ra ngoài) hoặc mặt ngoài (khối đi vào trong)
  return M4().makeBasis(X, Y, Z).setPosition(gate.x + gate.ox * o, lift, gate.z + gate.oz * o);
}
/** Cổng Tiền theo ảnh chụp cổng trùng tu (và ảnh cổng trước 1972): khối cổng trát vữa xám, hai trụ ốp có mảng chạm chữ vạn, vòm cuốn
 *  có viền nổi, gờ phào dưới lầu; trên có vọng lâu vuông nhỏ mở cửa vòm, mái ngói men vàng cong bốn góc. Hai bên là tường cùng cao với
 *  tường thành, có mũ tường. Dựng cho cả thời Nguyễn (vữa vôi sáng) và hôm nay; tọa độ theo khung của khối cổng (z từ 0 đến T + 4). */
const GATE = { aw: 2.4, spring: 2.9, cw: 5.4, yc: WALL_H + 1.35 };
function archHole(aw, spring) {
  const hole = new THREE.Path();
  hole.moveTo(-aw, -0.7); hole.lineTo(aw, -0.7); hole.lineTo(aw, spring); hole.absarc(0, spring, aw, 0, Math.PI, false); hole.lineTo(-aw, -0.7);
  return hole;
}
function gateSlab(yw, yc, cw, aw, spring) {
  const w = GATE_W + 8, s = new THREE.Shape();
  s.moveTo(-w / 2, -0.8); s.lineTo(w / 2, -0.8); s.lineTo(w / 2, yw); s.lineTo(cw, yw); s.lineTo(cw, yc); s.lineTo(-cw, yc); s.lineTo(-cw, yw); s.lineTo(-w / 2, yw); s.closePath();
  s.holes.push(archHole(aw, spring));
  const g = new THREE.ExtrudeGeometry(s, { depth: T + 4, bevelEnabled: false, curveSegments: 14 });
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  return g;
}
function plasterGate(bk, gate) {
  const { aw, spring, cw, yc } = GATE, yw = WALL_H, w = GATE_W + 8, D = T + 4, m = gateMatrix(gate), put = (key, geo) => bk.add(key, geo, m);
  put("wallPlaster", gateSlab(yw, yc, cw, aw, spring));
  for (const sx of [-1, 1]) {
    put("wallPlaster", box(w / 2 - cw + 0.4, 0.4, D + 0.8).translate(sx * (cw + (w / 2 - cw) / 2 - 0.2), yw + 0.2, D / 2)); // mũ tường hai bên
    put("wallPlaster", box(1.5, yc + 0.6, D + 0.7).translate(sx * 4.55, (yc - 0.6) / 2, D / 2)); // trụ ốp
    put("wallPlaster", box(1.9, 0.7, D + 1.0).translate(sx * 4.55, 0.25, D / 2));
    put("wallPlaster", box(1.9, 0.26, D + 1.0).translate(sx * 4.55, yc - 0.13, D / 2));
    put("relief", box(0.95, 3.3, D + 0.12).translate(sx * (aw + 0.28 + 0.475), 2.15, D / 2)); // mảng chạm chữ vạn cạnh vòm
  }
  put("wallPlaster", box(2 * cw + 0.9, 0.42, D + 0.9).translate(0, yc + 0.21, D / 2)); // gờ phào đỉnh cổng
  const R = aw + 0.34, ring = new THREE.Shape(); // viền nổi quanh vòm cuốn, mặt trong và mặt ngoài
  ring.moveTo(-R, -0.7); ring.lineTo(R, -0.7); ring.lineTo(R, spring); ring.absarc(0, spring, R, 0, Math.PI, false); ring.lineTo(-R, -0.7);
  ring.holes.push(archHole(aw, spring));
  const rg = new THREE.ExtrudeGeometry(ring, { depth: 0.2, bevelEnabled: false, curveSegments: 14 });
  for (let i = 0; i < rg.attributes.uv.count; i++) rg.attributes.uv.setXY(i, rg.attributes.uv.getX(i) / 4, rg.attributes.uv.getY(i) / 4);
  put("wallPlaster", rg.clone().translate(0, 0, -0.16)); put("wallPlaster", rg.translate(0, 0, D - 0.04));
  // vọng lâu: thân vuông 3,6 m, cửa vòm bốn mặt, gờ, mái ngói men vàng cong bốn góc, mấu đỉnh
  const y0 = yc + 0.42, cz = D / 2, bw = 3.6;
  put("wallPlaster", box(bw, 2.1, bw).translate(0, y0 + 1.05, cz));
  put("wallPlaster", box(bw + 0.3, 0.22, bw + 0.3).translate(0, y0 + 2.2, cz));
  const win = new THREE.Shape();
  win.moveTo(-0.55, 0); win.lineTo(0.55, 0); win.lineTo(0.55, 0.65); win.absarc(0, 0.65, 0.55, 0, Math.PI, false); win.lineTo(-0.55, 0);
  const wg = new THREE.ShapeGeometry(win, 12);
  for (const [ry, dx, dz] of [[0, 0, 1], [Math.PI, 0, -1], [Math.PI / 2, 1, 0], [-Math.PI / 2, -1, 0]])
    put("tunnel", wg.clone().rotateY(ry).translate(dx * (bw / 2 + 0.015), y0 + 0.45, cz + dz * (bw / 2 + 0.015)));
  put("glazed", hipRoof(bw + 0.4, bw + 0.4, 1.1, 0.75, 0.45).translate(0, y0 + 2.31, cz));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put("bronze", new THREE.ConeGeometry(0.1, 0.5, 5).translate(sx * (bw / 2 + 0.2 + 0.75), y0 + 2.31 + 0.45 + 0.2, cz + sz * (bw / 2 + 0.2 + 0.75)));
  put("glazed", box(0.6, 0.3, 0.6).translate(0, y0 + 2.31 + 1.1 + 0.12, cz));
}
/** Cổng Hậu chưa trùng tu (ảnh chụp cổng gạch cổ): khối gạch đỏ phủ rêu, vòm cuốn, đỉnh phủ đất cỏ mọc bụi, cánh cửa sắt gỉ hé mở, mảng đá chạm ở chân. */
function brickGate(bk, gate) {
  const aw = 2.3, spring = 2.4, cw = 6.2, yw = WALL_H, yc = WALL_H + 1.1, D = T + 4, m = gateMatrix(gate), put = (key, geo) => bk.add(key, geo, m);
  put("brick", gateSlab(yw, yc, cw, aw, spring));
  put("moss", box(2 * cw - 0.6, 0.55, D - 1.2).translate(0, yc + 0.2, D / 2));
  put("moss", box(GATE_W + 7, 0.4, D - 1.6).translate(0, yw + 0.1, D / 2));
  const r = rng(977);
  for (let i = 0; i < 9; i++) {
    const x = (r() - 0.5) * 2 * (cw - 1), big = Math.abs(x) < cw - 0.8, s = 0.45 + r() * 0.55;
    put("hedge", new THREE.IcosahedronGeometry(s, 1).scale(1.3, 0.8, 1.1).translate(x, (big ? yc + 0.55 : yw + 0.35) + s * 0.3, D / 2 + (r() - 0.5) * 5));
  }
  const L = 2.2, th = 1.0;
  for (const [sx, ph] of [[1, th], [-1, -th]]) { // hai cánh cửa sắt gỉ mở về một phía
    const x = sx * (aw - Math.cos(th) * L / 2 - 0.05), z = D / 2 - 0.9 + Math.sin(th) * L / 2;
    put("rust", box(L, spring + 0.6, 0.1).translate(0, (spring + 0.6) / 2, 0).rotateY(ph).translate(x, 0, z));
  }
  for (const sx of [-1, 1]) for (const z of [0.1, D - 0.1]) put("gateStone", uvWorld(box(1.9, 1.0, 0.3).translate(sx * 3.55, 0.35, z), 1.2));
}
function bridge(bk, gate, variant) {
  const len = 42, cx = gate.x + gate.ox * (4 + len / 2), cz = gate.z + gate.oz * (4 + len / 2);
  const rot = Math.atan2(gate.ox, gate.oz);
  const key = variant === "nguyen" ? "stone" : variant === "1972" ? "ruin" : "bridge";
  if (variant === "1972") {
    bk.add(key, box(8, 1, 15), at(cx, 0.4, cz, rot).multiply(M4().makeTranslation(0, 0, -13.5)));
    bk.add(key, box(8, 1, 14), at(cx, -0.6, cz, rot).multiply(M4().makeTranslation(0, 0, 12)).multiply(M4().makeRotationX(0.12)));
    return;
  }
  // cầu đá có lan can chấn song (ảnh cầu trước Cổng Tiền): mặt lát phiến xám, lan can thấp có song con tiện, trụ vuông có mũ mỗi 6 m
  const m = at(cx, 0, cz, rot), put = (k, geo) => bk.add(k, geo, m);
  put(key, box(8, 1, len).translate(0, 0.4, 0));
  const top = new Builder(), y = 0.905, U = (x, z) => [x / 2, z / 2];
  top.quad([-4, y, -len / 2], [4, y, -len / 2], [4, y, len / 2], [-4, y, len / 2], [0, 1, 0], U(-4, -len / 2), U(4, -len / 2), U(4, len / 2), U(-4, len / 2));
  put("paveGray", top.geo());
  for (const sx of [-1, 1]) {
    const x = sx * 3.72, bal = [];
    for (let z = -len / 2 + 0.3; z <= len / 2 - 0.2; z += 0.52) bal.push(box(0.13, 0.5, 0.13).translate(x, 0.9 + 0.42 + 0.25, z));
    put(key, box(0.56, 0.42, len).translate(x, 0.9 + 0.21, 0));
    put(key, mergeGeos(bal));
    put(key, box(0.52, 0.2, len).translate(x, 0.9 + 0.42 + 0.5 + 0.1, 0));
    for (let z = -len / 2 + 0.3; z <= len / 2; z += (len - 0.6) / 7) {
      put(key, box(0.66, 1.5, 0.66).translate(x, 0.9 + 0.75, z));
      put(key, box(0.86, 0.16, 0.86).translate(x, 0.9 + 1.58, z));
    }
  }
  for (const z of [-10, 10]) put(key, box(6, 3.4, 1.6).translate(0, -1.6, z));
}

/** Tháp sắt khung chéo (ảnh tư liệu 1972): bốn chân thu dần từ b0 lên b1 mét, sàn trên đỉnh; cabin có lan can và thùng canh, không thì thùng nước hình trụ. */
function latticeTower(bk, x, z, h, b0, b1, cabin) {
  const list = [], legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]], gy = groundH(x, z) - 0.3, hh = h + 0.3;
  const P = (sx, sz, t) => [x + (sx * lerp(b0, b1, t)) / 2, gy + hh * t, z + (sz * lerp(b0, b1, t)) / 2];
  for (const [sx, sz] of legs) list.push(rod(P(sx, sz, 0), P(sx, sz, 1), 0.1, 5));
  const n = Math.max(2, Math.round(h / 2.2));
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    for (let k = 0; k < 4; k++) {
      const [ax, az] = legs[k], [bx, bz] = legs[(k + 1) % 4];
      list.push(rod(P(ax, az, t0), P(bx, bz, t1), 0.045, 4), rod(P(bx, bz, t0), P(ax, az, t1), 0.045, 4), rod(P(ax, az, t1), P(bx, bz, t1), 0.06, 4));
    }
  }
  const top = gy + hh, w = b1 + 0.9;
  list.push(box(w, 0.14, w).translate(x, top, z));
  if (cabin) {
    for (const [sx, sz] of legs) list.push(rod([x + (sx * w) / 2, top, z + (sz * w) / 2], [x + (sx * w) / 2, top + 1, z + (sz * w) / 2], 0.035, 4));
    for (let k = 0; k < 4; k++) { const [ax, az] = legs[k], [bx, bz] = legs[(k + 1) % 4]; list.push(rod([x + (ax * w) / 2, top + 1, z + (az * w) / 2], [x + (bx * w) / 2, top + 1, z + (bz * w) / 2], 0.035, 4)); }
    bk.add("steel", mergeGeos(list));
    bk.add("olive", box(1.7, 1.35, 1.35).translate(x - 0.2, top + 0.82, z + 0.1));
    bk.add("steel", box(1.9, 0.1, 1.55).translate(x - 0.2, top + 1.55, z + 0.1));
  } else {
    bk.add("steel", mergeGeos(list));
    bk.add("concrete", new THREE.CylinderGeometry(1.35, 1.35, 1.9, 14).translate(x, top + 1.05, z));
    bk.add("steel", new THREE.ConeGeometry(1.5, 0.7, 14).translate(x, top + 2.35, z));
  }
}

// ---------- Vật liệu ----------
let TX = {};
const mats = {};
function makeMats() {
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
  const brick = (color) => std({ map: TX.brick.map, bumpMap: TX.brick.bump, bumpScale: 2.2, color });
  const common = {
    stone: std({ color: 0xd8d2c6, roughness: 0.8 }),
    bridge: std({ color: 0xa5a297, roughness: 0.88 }),
    wood: std({ color: 0x7a2f22, roughness: 0.7 }),
    roof: std({ map: TX.tile, color: 0x5a4a40, roughness: 0.75 }),
    roofRed: std({ map: TX.tile, color: 0xb0502e, roughness: 0.7 }),
    thatch: std({ color: 0x9b8352, roughness: 1 }),
    plaster: std({ color: 0xe8dfcc }),
    concrete: std({ color: 0xa9a49b }),
    ruin: std({ color: 0x6c625a, bumpMap: TX.noise, bumpScale: 3 }),
    dark: std({ color: 0x2e2b29 }),
    sand: std({ color: 0x8a7a58, roughness: 1 }),
    grass: std({ color: 0x5f8f3c, bumpMap: TX.noise, bumpScale: 2 }),
    earth: std({ color: 0x5a4a3a, bumpMap: TX.noise, bumpScale: 3 }),
    metal: std({ color: 0x3b3a36, roughness: 0.6, metalness: 0.4 }),
    // khu đài tưởng niệm và trục Cổng Tiền hôm nay (màu lấy theo ảnh chụp)
    white: std({ color: 0xecebe4, roughness: 0.6 }),
    lawn: std({ color: 0x7aa83f, bumpMap: TX.noise, bumpScale: 1.4, roughness: 0.95 }),
    hedge: std({ color: 0x3b6a2b, bumpMap: TX.noise, bumpScale: 4, roughness: 1 }),
    flowers: std({ map: TX.flowers, roughness: 0.9 }),
    paveRed: std({ map: TX.paveRed, roughness: 0.82, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
    paveGray: std({ map: TX.paveGray, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    stair: std({ color: 0xb5634c, roughness: 0.8 }),
    gateStone: std({ map: TX.stone, roughness: 0.92 }),
    lacquer: std({ color: 0xa3271f, roughness: 0.45 }),
    glazed: std({ map: TX.tile, color: 0xe3a52c, roughness: 0.4 }),
    bronze: std({ color: 0x8e5a3a, roughness: 0.4, metalness: 0.6 }),
    budRed: std({ color: 0xb0302a, roughness: 0.45, metalness: 0.3 }),
    pool: std({ color: 0x3d9cc8, roughness: 0.1, metalness: 0.05 }),
    tunnel: std({ color: 0x17120f, roughness: 1 }),
    lamp: std({ color: 0x2c473d, roughness: 0.45, metalness: 0.5 }),
    pink: std({ color: 0xdc958c, roughness: 0.85 }),
    olive: std({ color: 0x4d5434, roughness: 0.8, metalness: 0.15 }),
    burnt: std({ color: 0x2c2723, roughness: 1, bumpMap: TX.noise, bumpScale: 1.2 }),
    steel: std({ color: 0x55575a, roughness: 0.5, metalness: 0.5 }),
    tire: std({ color: 0x1d1c1b, roughness: 0.95 }),
    crate: std({ color: 0x5c5a3b }),
    brass: std({ color: 0xa88a45, roughness: 0.4, metalness: 0.7 }),
    sandbag: std({ color: 0x9a8a66, roughness: 1, bumpMap: TX.noise, bumpScale: 1.5 }),
    // vữa trát cổng, mảng chạm, cửa sắt gỉ, đất cỏ phủ đỉnh cổng cũ, tôn lợp nhà bị bom (theo ảnh tư liệu và ảnh hiện nay)
    relief: std({ map: TX.relief, roughness: 0.9 }),
    rust: std({ color: 0x6b3d24, roughness: 0.8, metalness: 0.35, bumpMap: TX.noise, bumpScale: 2 }),
    moss: std({ color: 0x5d7a34, roughness: 1, bumpMap: TX.noise, bumpScale: 3 }),
    tin: std({ color: 0x8c8d86, roughness: 0.6, metalness: 0.45, side: THREE.DoubleSide }),
  };
  const plaster = (color) => std({ map: TX.plaster, color, roughness: 0.95 });
  Object.assign(mats, {
    nguyen: { ...common, brick: brick(0xffffff), rampart: common.grass, wallPlaster: plaster(0xf3ead6) },
    1972: { ...common, brick: std({ map: TX.brickRuin.map, bumpMap: TX.brickRuin.bump, bumpScale: 1.4, color: 0xe9dfd2 }), rampart: common.earth, stone: std({ color: 0x77706a }), wallPlaster: plaster(0xd2c9ba) },
    nay: { ...common, brick: std({ map: TX.brickNay.map, bumpMap: TX.brickNay.bump, bumpScale: 1.3, color: 0xe9e4da }), rampart: common.grass, wallPlaster: plaster(0xffffff) },
  });
}

// ---------- Các nhóm theo thời kỳ ----------
const eraGroups = { nguyen: new THREE.Group(), 1972: new THREE.Group(), nay: new THREE.Group() };
const nightGroups = { nguyen: new THREE.Group(), 1972: new THREE.Group(), nay: new THREE.Group() };
Object.entries(eraGroups).forEach(([k, g]) => { g.name = `era-${k}`; g.visible = false; g.add(nightGroups[k]); nightGroups[k].visible = false; scene.add(g); });
let groundMats = {}, waterMat, moatMat, farMat, hillMat;
/** Thêm vân nhỏ theo tọa độ thật lên mặt đất, chỉ thấy khi lại gần (tranh mặt bằng gần 1 m mỗi điểm ảnh nên nhìn gần bị nhòe). */
function addDetail(mat, amount) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: TX.noise };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vWXZ;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D detailMap;\nvarying vec2 vWXZ;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        { float k = (1.0 - smoothstep(30.0, 380.0, length(vViewPosition))) * ${amount.toFixed(3)};
          float dn = texture2D(detailMap, vWXZ * 0.11).r * 0.6 + texture2D(detailMap, vWXZ * 0.027).r * 0.4;
          diffuseColor.rgb *= 1.0 + (dn - 0.5) * 2.0 * k; }`);
  };
  mat.customProgramCacheKey = () => `chi-tiet-${amount}`;
}

/** Mưa rơi xuống mặt nước (sông, hào): vòng gợn lan ra từ các giọt, vẽ thẳng trong shader nên không tốn đối tượng nào. */
const RIP = { uRain: { value: 0 }, uTime: { value: 0 } };
function addRipples(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRain = RIP.uRain; sh.uniforms.uTime = RIP.uTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      uniform float uRain; uniform float uTime; varying vec3 vRW;
      float rpH(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      // Mỗi ô lưới (cạnh cell mét) có một giọt rơi, rơi lại ở chỗ khác sau mỗi chu kỳ; trả về độ dốc (d/dx, d/dz) của vòng gợn.
      vec2 rpRing(vec2 xz, float cell, float speed) {
        vec2 p = xz / cell, id = floor(p), f = fract(p) - 0.5;
        float h0 = rpH(id), ph = uTime * speed * (0.75 + 0.5 * h0) + h0 * 9.0, cyc = floor(ph), t = ph - cyc;
        float a = rpH(id + cyc * 3.17), b = rpH(id + cyc * 5.71 + 11.0), g = rpH(id - cyc * 2.3 + 31.0);
        vec2 d = f - (vec2(a, b) - 0.5) * 0.34;
        float r = length(d), k = r - t * 0.36, env = exp(-k * k / 0.0036) * (1.0 - t) * (1.0 - t);
        return step(g, uRain * 0.85) * cos(k * 62.0) * env * 0.45 * d / max(r, 0.002);
      }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      if (uRain > 0.0) {
        float vd = length(vViewPosition);
        // gần thì vòng nhỏ dày, xa thì vòng to thưa; quá xa thì tắt hẳn để mặt nước không lấp lánh nhiễu
        vec2 rg = rpRing(vRW.xz, 0.7, 1.3) * (1.0 - smoothstep(14.0, 55.0, vd))
                + rpRing(vRW.xz + 17.0, 2.2, 1.0) * smoothstep(5.0, 22.0, vd) * (1.0 - smoothstep(90.0, 240.0, vd))
                + rpRing(vRW.xz + 41.0, 7.0, 0.8) * smoothstep(70.0, 170.0, vd) * (1.0 - smoothstep(420.0, 950.0, vd));
        normal = normalize(normal + (viewMatrix * vec4(-rg.x, 0.0, -rg.y, 0.0)).xyz);
      }`);
  };
  mat.customProgramCacheKey = () => "goi-mua";
}

function buildGround(L) {
  const seg = LOW ? 240 : 320;
  const make = (craters) => {
    const g = new THREE.PlaneGeometry(PLAN.size, PLAN.size, seg, seg);
    g.rotateX(-Math.PI / 2);
    g.translate(PLAN.x0 + PLAN.size / 2, 0, PLAN.z0 + PLAN.size / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, groundH(p.getX(i), p.getZ(i)));
    if (craters) {
      const step = PLAN.size / seg, row = seg + 1;
      for (const c of craters) {
        if (c.r < 5.5) continue;
        const R = c.r * 1.4, i0 = Math.max(0, Math.floor((c.x - R - PLAN.x0) / step)), i1 = Math.min(seg, Math.ceil((c.x + R - PLAN.x0) / step));
        const j0 = Math.max(0, Math.floor((c.z - R - PLAN.z0) / step)), j1 = Math.min(seg, Math.ceil((c.z + R - PLAN.z0) / step));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const k = j * row + i, q = Math.hypot(p.getX(k) - c.x, p.getZ(k) - c.z) / c.r;
          if (q < 1) p.setY(k, p.getY(k) - c.r * 0.28 * (1 - q * q));
          else if (q < 1.4) p.setY(k, p.getY(k) + c.r * 0.06 * Math.sin(((q - 1) / 0.4) * Math.PI));
        }
      }
    }
    g.computeVertexNormals();
    return g;
  };
  const flat = make(null), war = make(L.craters);
  for (const era of ["nguyen", "1972", "nay"]) {
    groundMats[era] = new THREE.MeshStandardMaterial({ map: TX.plan[era], bumpMap: TX.groundBump, bumpScale: era === "1972" ? 3 : 1.6, roughness: 0.96, metalness: 0 });
    addDetail(groundMats[era], era === "1972" ? 0.34 : 0.24);
    const m = new THREE.Mesh(era === "1972" ? war : flat, groundMats[era]);
    m.receiveShadow = true; m.name = "mat-dat";
    eraGroups[era].add(m);
  }
  // nền xa ngoài bản đồ, có lỗ đúng chỗ mặt đất chi tiết
  const s = new THREE.Shape([[-12000, -12000], [12000, -12000], [12000, 12000], [-12000, 12000]].map(([x, z]) => new THREE.Vector2(x, -z)));
  const e = 2, hole = new THREE.Path([[PLAN.x0 + e, PLAN.z0 + e], [PLAN.x0 + PLAN.size - e, PLAN.z0 + e], [PLAN.x0 + PLAN.size - e, PLAN.z0 + PLAN.size - e], [PLAN.x0 + e, PLAN.z0 + PLAN.size - e]].map(([x, z]) => new THREE.Vector2(x, -z)));
  s.holes.push(hole);
  const far = new THREE.ShapeGeometry(s);
  far.rotateX(-Math.PI / 2);
  farMat = new THREE.MeshStandardMaterial({ color: 0x5a7f3c, map: fieldsTex(), roughness: 1 });
  const fm = new THREE.Mesh(far, farMat);
  fm.position.y = -1.6; fm.receiveShadow = false;
  scene.add(fm);
  // dãy núi xa phía tây (chân dãy Trường Sơn): ba lớp sống núi, lớp càng xa càng chìm trong sương
  const ridges = new Builder();
  for (const [R, h0, amp, seed] of [[4700, 40, 170, 3], [5700, 70, 320, 7], [6700, 120, 480, 11]]) {
    const n = 140, a0 = Math.PI * 0.6, a1 = Math.PI * 1.36;
    const crest = (k) => {
      const a = lerp(a0, a1, k / n), e = Math.sin((k / n) * Math.PI);
      return [Math.cos(a) * R, h0 * e + amp * e * Math.pow(fbm(k / 9, seed * 1.7, 4, seed), 1.6) * 1.8, Math.sin(a) * R];
    };
    for (let k = 0; k < n; k++) {
      const p = crest(k), q = crest(k + 1), f = 0.86;
      ridges.quad([p[0] * f, -2, p[2] * f], [q[0] * f, -2, q[2] * f], q, p, [-p[0], R * 0.4, -p[2]]);
    }
  }
  hillMat = new THREE.MeshBasicMaterial({ color: 0x46644e }); // màu theo từng lúc trong ngày (PRESETS.hill)
  const hm = new THREE.Mesh(ridges.geo(), hillMat);
  hm.name = "nui-xa";
  scene.add(hm);
}
function buildWater() {
  const moat = new THREE.Shape(offsetOut(OUTLINE, MOAT_OUT).map(([x, z]) => new THREE.Vector2(x, -z)));
  moat.holes.push(new THREE.Path(offsetOut(OUTLINE, MOAT_IN).map(([x, z]) => new THREE.Vector2(x, -z))));
  const moatGeo = new THREE.ShapeGeometry(moat);
  moatGeo.rotateX(-Math.PI / 2);
  // sông: dải nước dọc đường giữa dòng
  const b = new Builder(), w = RIVER_HALF + 12, RV = [[-980, -11000], ...RIVER, [-260, 11000]]; // sông chảy tiếp ra tới chân trời
  const side = RV.map((p, i) => {
    const a = RV[Math.max(0, i - 1)], c = RV[Math.min(RV.length - 1, i + 1)];
    const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
    return [[p[0] - (dz / l) * w, p[1] + (dx / l) * w], [p[0] + (dz / l) * w, p[1] - (dx / l) * w]];
  });
  for (let i = 0; i < side.length - 1; i++) {
    const [a0, a1] = side[i], [b0, b1] = side[i + 1], P = (p) => [p[0], 0, p[1]], U = (p) => [p[0], -p[1]];
    b.quad(P(a0), P(b0), P(b1), P(a1), [0, 1, 0], U(a0), U(b0), U(b1), U(a1));
  }
  waterMat = new THREE.MeshStandardMaterial({ color: 0x4a675f, roughness: 0.2, metalness: 0, normalMap: TX.water, normalScale: new THREE.Vector2(0.3, 0.3) });
  addRipples(waterMat);
  const water = new THREE.Mesh(b.geo(), waterMat);
  water.position.y = WATER_Y; water.receiveShadow = true; water.name = "nuoc";
  scene.add(water);
  // mặt hào: hôm nay phủ bèo, rêu xanh nhạt như ảnh chụp từ trên cao; thời Nguyễn và năm 1972 cùng màu nước sông
  moatMat = new THREE.MeshStandardMaterial({ color: 0x80875b, map: TX.algae, roughness: 0.55, metalness: 0, normalMap: TX.water, normalScale: new THREE.Vector2(0.12, 0.12) }); // nước hào ngả nâu rêu như ảnh chụp trên cao
  addRipples(moatMat);
  for (const era of ["nguyen", "1972", "nay"]) {
    const m = new THREE.Mesh(moatGeo, era === "nay" ? moatMat : waterMat);
    m.position.y = WATER_Y; m.receiveShadow = true; m.name = "hao";
    eraGroups[era].add(m);
  }
}

function buildWalls() {
  const pts = LOOP.pts, innerT = offsetLoop(pts, T), foot = offsetLoop(pts, T + 12), paraIn = offsetLoop(pts, 1.1);
  const B = { nguyen: new Bucket(), 1972: new Bucket(), nay: new Bucket() };
  // Thời Nguyễn: tường liền, có lỗ châu mai trên mặt thành, dốc đất phía trong
  {
    const b = new Builder();
    wallBand(b, pts, innerT, { height: () => [WALL_H, WALL_H] });
    wallBand(b, pts, paraIn, { base: WALL_H - 0.05, chunk: 2.5, height: (s0) => { const hgt = Math.floor(s0 / 2.5 + 0.01) % 2 ? WALL_H + 0.55 : WALL_H + 1.35; return [hgt, hgt]; } });
    B.nguyen.add("brick", b.geo());
    const rb = new Builder(); rampBand(rb, innerT, foot, () => [WALL_H - 0.1, WALL_H - 0.1]); B.nguyen.add("rampart", rb.geo());
  }
  // 1972: tường vỡ từng đoạn, nhiều chỗ sụp hẳn
  {
    // đỉnh tường lởm chởm liền một dải, nhiều đoạn sụp hẳn; gạch vụn rải hai bên chân tường
    const top = (s) => clamp(fbm(s / 16, 5.1, 3, 17) * (WALL_H + 2.2) - 1.1 + (hash2(Math.round(s * 2.2), 7, 3) - 0.5) * 1.1, 0.35, WALL_H - 0.15);
    const height = (s0, s1) => (fbm(s0 / 48, 2.7, 3, 13) < 0.37 && gateDist(s0) > 28 ? null : [top(s0), top(s1)]);
    const b = new Builder(); wallBand(b, pts, innerT, { height, chunk: 2.2, topUV: [0.02, 0.98] });
    B[1972].add("brick", b.geo());
    const r = rng(1972), spots = milSpots();
    L.clutter = []; L.pillars = []; // gạch vụn trong thành, tôn, chân tháp thép (clutter) và trụ gạch trên mặt tường (pillars): bộ đội đứng, chạy né ra (freeIn, pillarNear)
    for (let i = 0; i < (LOW ? 520 : 1000); i++) {
      const p = loopPoint(r() * LOOP.len);
      if (p.gap) continue;
      const off = r() < 0.5 ? -(1 + r() * 6) : T + 12 + r() * 9, sz = 0.5 + r() * r() * 2.6;
      const x = p.x + p.ix * off, z = p.z + p.iz * off;
      const g = box(sz * (0.8 + r() * 0.8), sz * (0.4 + r() * 0.5), sz * (0.7 + r() * 0.6));
      g.applyMatrix4(M4().makeRotationFromEuler(new THREE.Euler(r() * 0.8, r() * 6.3, r() * 0.8)));
      const key = r() < 0.7 ? "brick" : "ruin"; // bốc số xong mới bỏ, để các khối khác giữ nguyên chỗ
      if (spots.some(([sx, sz2, rad]) => Math.hypot(x - sx, z - sz2) < rad + sz * 1.3 + 1)) continue; // chừa ụ pháo, ổ súng máy, xác xe (milSpots)
      if (off > 0) L.clutter.push({ x, z, r: sz * 0.9 });
      g.applyMatrix4(at(x, groundH(x, z) + sz * 0.15, z));
      B[1972].add(key, uvWorld(g, 3));
    }
    // trụ gạch nham nhở nhô lên trên mặt tường vỡ, mảng tôn xoắn, tháp sắt canh có thùng trên đỉnh và tháp nước nhỏ (ảnh tư liệu 1972)
    const r2 = rng(5151);
    for (let i = 0; i < (LOW ? 60 : 130); i++) {
      const s = r2() * LOOP.len, p = loopPoint(s), hh = height(s, s);
      const w = 0.8 + r2() * 0.9, d = 0.8 + r2() * 0.7, h = 0.9 + r2() * r2() * 3, off = 0.3 + r2() * 1.1, ry = (r2() - 0.5) * 0.5, tx = (r2() - 0.5) * 0.12;
      if (p.gap || !hh || gateDist(s) < 22) continue;
      const g = box(w, h, d).translate(0, h / 2 - 0.15, 0);
      g.applyMatrix4(M4().makeRotationFromEuler(new THREE.Euler(tx, ry, 0)).setPosition(p.x + p.ix * off, hh[0], p.z + p.iz * off));
      B[1972].add("brick", uvWorld(g, 3));
      L.pillars.push({ x: p.x + p.ix * off, z: p.z + p.iz * off, r: Math.hypot(w, d) / 2 });
    }
    const free = (x, z, pad = 6) => !milSpots().some(([sx, sz2, rad]) => Math.hypot(x - sx, z - sz2) < rad + pad);
    for (let i = 0, n = 0; i < 400 && n < (LOW ? 40 : 90); i++) {
      const x = (r2() - 0.5) * 2 * (H - 14), z = (r2() - 0.5) * 2 * (H - 14), y = groundH(x, z);
      if (!free(x, z, 3)) continue;
      n++;
      const g = box(1.8 + r2() * 1.6, 0.035, 0.8 + r2() * 0.7);
      g.applyMatrix4(M4().makeRotationFromEuler(new THREE.Euler((r2() - 0.5) * 0.9, r2() * 6.28, (r2() - 0.5) * 0.9)).setPosition(x, y + 0.35 + r2() * 0.5, z));
      g.computeBoundingBox();
      L.clutter.push({ x, z, r: Math.max(g.boundingBox.max.x - g.boundingBox.min.x, g.boundingBox.max.z - g.boundingBox.min.z) / 2 });
      B[1972].add("tin", g);
    }
    latticeTower(B[1972], -95, 70, 13, 3.3, 2.0, true);
    latticeTower(B[1972], -58, 22, 8.5, 2.2, 1.7, false);
    L.clutter.push({ x: -95, z: 70, r: 3.3 * 0.75 }, { x: -58, z: 22, r: 2.2 * 0.75 }); // chân hai tháp thép (hai dòng trên)
    const rb = new Builder(); rampBand(rb, innerT, foot, (s0, s1) => [1.2 + fbm(s0 / 40, 3, 2, 5) * 2.4, 1.2 + fbm(s1 / 40, 3, 2, 5) * 2.4]); B[1972].add("rampart", rb.geo());
  }
  // Hôm nay: tường gạch mỏng còn lại dọc hào (gần cổng cao hơn), phía trong là lũy đất phủ cỏ thoải xuống, như ảnh chụp từ trên cao
  {
    const thin = offsetLoop(pts, 1.4);
    const h = (s0, s1) => {
      const f = (s) => { const g = gateDist(s); if (g < 34) return WALL_H; return 1.9 + fbm(s / 26, 1.3, 3, 9) * 1.4; };
      return [f(s0), f(s1)];
    };
    // hai bên Cổng Tiền, đoạn tường đã trùng tu: vữa xám cao bằng tường thành; còn lại là gạch cổ phủ rêu
    const tienS = GATES.find((g) => g.side === "tien").s, nearTien = (s) => { const d = Math.abs(s - tienS); return Math.min(d, LOOP.len - d) < 30; };
    const b = new Builder(), bp = new Builder();
    wallBand(b, pts, thin, { height: (s0, s1) => (nearTien((s0 + s1) / 2) ? null : h(s0, s1)), topUV: [0.02, 0.98] });
    wallBand(bp, pts, thin, { height: (s0, s1) => (nearTien((s0 + s1) / 2) ? [WALL_H, WALL_H] : null) });
    B.nay.add("brick", b.geo()); B.nay.add("wallPlaster", bp.geo());
    const rb = new Builder(); rampBand(rb, thin, foot, () => [1.7, 1.7]); B.nay.add("rampart", rb.geo());
  }
  // Cổng, cầu qua hào
  for (const gate of GATES) {
    plasterGate(B.nguyen, gate); // thời Nguyễn: cổng trát vữa vôi, vọng lâu nhỏ, như hình dạng cổng trùng tu hôm nay
    bridge(B.nguyen, gate, "nguyen");
    const w = gateBody("1972");
    B[1972].add("brick", w.geo, gateMatrix(gate));
    bridge(B[1972], gate, "1972");
    if (gate.side === "tien") plasterGate(B.nay, gate); // Cổng Tiền trùng tu
    else if (gate.side === "hau") brickGate(B.nay, gate); // Cổng Hậu còn nguyên gạch cổ
    else {
      const m = gateMatrix(gate);
      for (const x of [-GATE_W / 2 - 1.5, GATE_W / 2 + 1.5]) B.nay.add("brick", box(3, 4.2, T + 2).translate(x, 2.1, (T + 4) / 2), m.clone());
    }
    bridge(B.nay, gate, "nay");
  }
  return B;
}

/** Đài tưởng niệm trung tâm hôm nay, dựng theo ảnh chụp: gò cỏ tròn có vạch bát quái, dải hoa và bờ viền trắng ở chân gò,
 *  hầm chính quay về Cổng Tiền, hai hầm phụ, hai cầu thang gạch đỏ lên sân thượng; trên sân thượng có lan can, bồn nước tròn,
 *  nhà bia mái ngói vàng và tháp đồng có đĩa sen, đầu búp sen đỏ. Trước hầm chính có hạc đồng, chậu sứ, tùng tầng. */
function buildMemorial(nay) {
  const { R0, R1, RT, HM } = MEM;
  const withUV = (key, geo, m, s = 2) => { if (m) geo.applyMatrix4(m); nay.add(key, uvWorld(geo, s)); };
  // gò cỏ, dải hoa chân gò, bờ viền trắng
  const grass = new Builder(); polarSurface(grass, RT, R1, 18, 120, moundH, MEM.cuts); nay.add("lawn", grass.geo());
  const strip = new Builder(); polarSurface(strip, R1, R0 - 0.15, 2, 200, () => 0.5, MEM.cuts, 1); nay.add("flowers", strip.geo());
  const curb = new Builder(); arcBand(curb, R0 - 0.15, R0 + 0.15, -0.1, 0.56, 240, MEM.cuts); nay.add("white", curb.geo());
  // vạch trắng bát quái trên cỏ: tám tia từ sân thượng xuống chân gò, một vòng tám cạnh
  const lines = new Builder();
  const strokeG = (pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      if (inCuts((ax + bx) / 2, (az + bz) / 2, MEM.cuts, 0.3)) continue;
      const l = Math.hypot(bx - ax, bz - az), nx = (-(bz - az) / l) * 0.09, nz = ((bx - ax) / l) * 0.09;
      const ya = moundH(Math.hypot(ax, az)) + 0.05, yb = moundH(Math.hypot(bx, bz)) + 0.05;
      lines.quad([ax - nx, ya, az - nz], [bx - nx, yb, bz - nz], [bx + nx, yb, bz + nz], [ax + nx, ya, az + nz], [0, 1, 0]);
    }
  };
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2, b = ((k + 1.5) / 8) * Math.PI * 2, ray = [], oct = [];
    for (let i = 0; i <= 12; i++) { const r = lerp(RT + 0.1, R1 - 0.1, i / 12); ray.push([Math.sin(a) * r, Math.cos(a) * r]); }
    for (let i = 0; i <= 10; i++) { const t = i / 10; oct.push([lerp(Math.sin(a), Math.sin(b), t) * 12.2, lerp(Math.cos(a), Math.cos(b), t) * 12.2]); }
    strokeG(ray); strokeG(oct);
  }
  nay.add("white", lines.geo());
  // tường trắng hai bên lối vào các hầm và hai bên cầu thang (đỉnh tường bám mặt cỏ)
  const walls = new Builder();
  for (const c of MEM.cuts.slice(0, 3)) for (const s of [-1, 1]) slopedWall(walls, c, s * c.hw, 0.3, c.a0 - 0.3, R0 + 0.15, (u, p) => moundH(Math.hypot(p[0], p[2])) + 0.08, 14);
  for (const st of MEM.stairs) {
    const c = { o: st.A, d: [st.dx, st.dz] };
    for (const s of [-1, 1]) slopedWall(walls, c, (s * st.w) / 2, 0.28, -0.35, st.len + 0.3, (u, p) => Math.max(clamp(u / st.len, 0, 1) * HM + 0.32, moundH(Math.hypot(p[0], p[2])) + 0.06), 16);
  }
  nay.add("white", walls.geo());
  // cửa vòm các hầm, lòng hầm tối, nền lát gạch đỏ
  const frame = (c) => M4().makeBasis(new THREE.Vector3(c.d[1], 0, -c.d[0]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(c.d[0], 0, c.d[1]));
  const portal = (c, hw, spring) => {
    const W = c.hw + 0.3, Hp = moundH(c.a0) + 0.12, s = new THREE.Shape(), hole = new THREE.Path();
    s.moveTo(-W, -0.1); s.lineTo(W, -0.1); s.lineTo(W, Hp); s.lineTo(-W, Hp); s.closePath();
    hole.moveTo(-hw, -0.05); hole.lineTo(hw, -0.05); hole.lineTo(hw, spring); hole.absarc(0, spring, hw, 0, Math.PI, false); hole.lineTo(-hw, -0.05);
    s.holes.push(hole);
    const m = frame(c).setPosition(c.o[0] + c.d[0] * c.a0, 0, c.o[1] + c.d[1] * c.a0), len = R0 + 0.4 - c.a0;
    nay.add("white", new THREE.ExtrudeGeometry(s, { depth: 0.7, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, -0.7), m.clone());
    nay.add("tunnel", box(hw * 2 + 0.4, spring + hw + 0.3, 0.12).translate(0, (spring + hw + 0.3) / 2, -0.85), m.clone());
    withUV("paveRed", box(c.hw * 2, 0.04, len + 0.9).translate(0, 0.08, (len - 0.9) / 2), m);
  };
  portal(MEM.cuts[0], 1.35, 2.0);
  portal(MEM.cuts[1], 0.8, 1.25);
  portal(MEM.cuts[2], 0.8, 1.25);
  // hai cầu thang gạch đỏ, mỗi cầu thang 30 bậc
  for (const st of MEM.stairs) {
    const m = M4().makeBasis(new THREE.Vector3(st.dz, 0, -st.dx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(st.dx, 0, st.dz)).setPosition(st.A[0], 0, st.A[1]);
    const n = 30, run = st.len / n, rise = HM / n;
    for (let i = 0; i < n; i++) nay.add("stair", box(st.w, (i + 1) * rise, run + 0.02).translate(0, ((i + 1) * rise) / 2, (i + 0.5) * run), m.clone());
  }
  // sân thượng lát gạch hồng, lan can thấp chừa lối lên ở hai đầu cầu thang
  withUV("paveRed", new THREE.CylinderGeometry(RT, RT, 0.4, 72).translate(0, HM - 0.2, 0));
  const stairAng = MEM.stairs.map((s) => Math.atan2(s.E[0], s.E[1])), NP = 44, posts = [], pr = RT - 0.15;
  for (let i = 0; i < NP; i++) { const a = (i / NP) * Math.PI * 2; posts.push(stairAng.some((sa) => Math.abs(Math.atan2(Math.sin(a - sa), Math.cos(a - sa))) < 0.2) ? null : a); }
  posts.forEach((a, i) => {
    if (a == null) return;
    nay.add("wood", box(0.16, 0.8, 0.16).translate(Math.sin(a) * pr, HM + 0.4, Math.cos(a) * pr));
    const b0 = posts[(i + 1) % NP];
    if (b0 == null) return;
    const b = i + 1 === NP ? b0 + Math.PI * 2 : b0, am = (a + b) / 2, half = (b - a) / 2;
    nay.add("wood", box(2 * pr * Math.sin(half), 0.1, 0.16), at(Math.sin(am) * pr * Math.cos(half), HM + 0.78, Math.cos(am) * pr * Math.cos(half), am));
  });
  // bồn nước tròn, chừa lối lên nhà bia phía trước
  const rim = new Builder(); arcBand(rim, 3.45, 4.0, HM - 0.05, HM + 0.95, 64, [], 0.23, Math.PI * 2 - 0.23, 4); nay.add("gateStone", rim.geo());
  nay.add("pool", new THREE.CircleGeometry(3.45, 48).rotateX(-Math.PI / 2).translate(0, HM + 0.7, 0));
  // nhà bia trên bệ giữa bồn: bốn cột son, mái ngói vàng, đôi rồng trên bờ nóc, bàn thờ ở giữa; bậc lên từ sân thượng
  const pz = 0.9, py = HM + 1.0;
  withUV("gateStone", box(3.0, 0.7, 3.0).translate(0, py - 0.35, pz), null, 4);
  for (const x of [-1.15, 1.15]) for (const z of [pz - 1.15, pz + 1.15]) nay.add("lacquer", new THREE.CylinderGeometry(0.1, 0.11, 2.2, 10).translate(x, py + 1.1, z));
  nay.add("lacquer", box(2.7, 0.22, 2.7).translate(0, py + 2.25, pz));
  nay.add("glazed", hipRoof(2.7, 2.3, 1.15, 0.6, 0.3).translate(0, py + 2.36, pz));
  withUV("gateStone", box(1.0, 0.2, 0.14).translate(0, py + 3.6, pz), null, 4);
  for (const s of [-1, 1]) withUV("gateStone", box(0.18, 0.42, 0.14).translate(s * 0.55, py + 3.72, pz), null, 4);
  nay.add("lacquer", box(1.1, 0.85, 0.6).translate(0, py + 0.42, pz - 0.5));
  for (let i = 0; i < 4; i++) withUV("gateStone", box(1.3, (i + 1) * 0.25, 0.55).translate(0, HM + ((i + 1) * 0.25) / 2, pz + 1.5 + (3 - i) * 0.55 + 0.275), null, 4);
  // tháp đồng phía sau nhà bia: chân đế, thân có đốt, đĩa sen, búp sen đỏ trên đỉnh
  const lathe = (pts, seg = 16) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const tz = -2.2, y0 = HM + 0.3, y1 = y0 + 1.42, y2 = y1 + 4.2, y3 = y2 + 0.4, y4 = y3 + 4.6;
  nay.add("bronze", lathe([[0, 0], [0.95, 0], [0.95, 0.3], [0.72, 0.42], [0.62, 1.3], [0.5, 1.42], [0, 1.42]]).translate(0, y0, tz));
  nay.add("bronze", new THREE.CylinderGeometry(0.34, 0.42, y2 - y1, 14).translate(0, (y1 + y2) / 2, tz));
  nay.add("bronze", lathe([[0, 0], [0.4, 0], [1.1, 0.18], [1.75, 0.42], [1.82, 0.5], [1.5, 0.48], [0.9, 0.42], [0.36, 0.5], [0, 0.5]], 12).translate(0, y2 - 0.1, tz));
  nay.add("bronze", new THREE.CylinderGeometry(0.3, 0.34, y4 - y3, 14).translate(0, (y3 + y4) / 2, tz));
  for (let i = 0; i < 5; i++) nay.add("bronze", new THREE.CylinderGeometry(0.4, 0.4, 0.14, 14).translate(0, y3 + 0.6 + i * 0.85, tz));
  nay.add("bronze", lathe([[0, 0], [0.22, 0], [0.5, 0.22], [0.52, 0.32], [0, 0.32]], 12).translate(0, y4, tz));
  nay.add("budRed", lathe([[0, 0], [0.42, 0.08], [0.5, 0.35], [0.38, 0.75], [0.16, 1.0], [0, 1.08]], 12).translate(0, y4 + 0.3, tz));
  nay.add("budRed", new THREE.ConeGeometry(0.05, 0.7, 6).translate(0, y4 + 1.68, tz));
  // cây cảnh chân gò: tùng tháp xen bụi tròn; tùng tầng, hạc đồng trên lưng rùa, chậu sứ trắng hai bên hầm chính
  const cone = new THREE.ConeGeometry(0.5, 1.7, 8).translate(0, 1.35, 0), bush = new THREE.IcosahedronGeometry(0.62, 1).scale(1, 0.8, 1).translate(0, 0.95, 0);
  for (let i = 0; i < 30; i++) {
    const a = ((i + 0.5) / 30) * Math.PI * 2, x = Math.sin(a) * (R0 - 0.85), z = Math.cos(a) * (R0 - 0.85);
    if (!inCuts(x, z, MEM.cuts, 0.7)) nay.add("hedge", (i % 2 ? bush : cone).clone().translate(x, 0, z));
  }
  const tung = mergeGeos([new THREE.CylinderGeometry(0.07, 0.1, 2.6, 6).translate(0, 1.3, 0), ...[[0.95, 0.85], [0.8, 1.4], [0.66, 1.9], [0.5, 2.35], [0.32, 2.75]].map(([rr, y]) => new THREE.SphereGeometry(rr, 10, 6).scale(1, 0.38, 1).translate(0, y, 0))]);
  for (const sx of [-1, 1]) nay.add("hedge", tung.clone().translate(sx * 3.5, 0.5, 16.1));
  const crane = mergeGeos([
    new THREE.SphereGeometry(0.55, 12, 6).scale(1, 0.32, 1.3).translate(0, 0.18, 0),
    new THREE.SphereGeometry(0.16, 8, 6).translate(0, 0.2, 0.78),
    new THREE.CylinderGeometry(0.035, 0.035, 1.15, 5).translate(-0.1, 0.85, 0),
    new THREE.CylinderGeometry(0.035, 0.035, 1.15, 5).translate(0.1, 0.85, 0),
    new THREE.SphereGeometry(0.32, 12, 8).scale(0.75, 0.7, 1.35).translate(0, 1.55, -0.05),
    new THREE.CylinderGeometry(0.06, 0.08, 0.95, 6).rotateX(0.35).translate(0, 2.1, 0.22),
    new THREE.SphereGeometry(0.11, 8, 6).translate(0, 2.55, 0.38),
    new THREE.ConeGeometry(0.04, 0.45, 6).rotateX(Math.PI / 2 + 0.4).translate(0, 2.5, 0.6),
  ]);
  const urn = mergeGeos([box(0.62, 0.45, 0.62).translate(0, 0.225, 0), lathe([[0, 0], [0.26, 0], [0.3, 0.08], [0.22, 0.18], [0.34, 0.45], [0.37, 0.62], [0.26, 0.86], [0.21, 0.93], [0.27, 0.99], [0.22, 1.02], [0, 1.02]]).translate(0, 0.45, 0)]);
  for (const sx of [-1, 1]) { nay.add("bronze", crane.clone().translate(sx * 5.4, 0.07, 18.6)); nay.add("white", urn.clone().translate(sx * 2.75, 0.07, 18.1)); }
}
/** Mặt lát và đồ trên các trục hôm nay: quảng trường tròn, trục Cổng Tiền (lát đá xám, giữa lát gạch đỏ đoạn gần đài,
 *  bồn cây giữa đường, bồn hoa hai bên mép, sân rộng sau cổng), ba trục phụ, cột đèn. */
function buildAxis(nay, L) {
  const flat = (key, x0, z0, x1, z1, y, s = 2) => {
    const b = new Builder(), P = (x, z) => [x, y, z], U = (x, z) => [x / s, z / s];
    b.quad(P(x0, z0), P(x1, z0), P(x1, z1), P(x0, z1), [0, 1, 0], U(x0, z0), U(x1, z0), U(x1, z1), U(x0, z1));
    nay.add(key, b.geo());
  };
  nay.add("paveRed", uvWorld(new THREE.CircleGeometry(26.5, 120).rotateX(-Math.PI / 2).translate(0, 0.07, 0), 2));
  const E = H - T + 0.5;
  flat("paveGray", -12, 22, 12, 214, 0.06); flat("paveGray", -22, 214, 22, E, 0.06); flat("paveRed", -4.5, 24, 4.5, 96, 0.08);
  flat("paveGray", -4, -E, 4, -25, 0.06); flat("paveGray", 25, -5, E, 5, 0.06); flat("paveGray", -E, -5, -25, 5, 0.06);
  for (const [a, b] of PLANTERS) {
    nay.add("stone", box(1.9, 0.3, b - a).translate(0, 0.15, (a + b) / 2));
    nay.add("hedge", box(1.45, 0.75, b - a - 0.5).translate(0, 0.66, (a + b) / 2));
  }
  for (const [a, b] of BEDS) for (const sx of [-1, 1]) {
    nay.add("stone", box(2.3, 0.36, b - a).translate(sx * 13.45, 0.18, (a + b) / 2));
    nay.add("flowers", uvWorld(box(2.0, 0.2, b - a - 0.3).translate(sx * 13.45, 0.42, (a + b) / 2), 1));
  }
  const lamp = mergeGeos([
    new THREE.CylinderGeometry(0.16, 0.2, 0.5, 8).translate(0, 0.25, 0),
    new THREE.CylinderGeometry(0.07, 0.09, 4.3, 8).translate(0, 2.6, 0),
    box(0.34, 0.5, 0.34).translate(0, 4.95, 0),
    new THREE.ConeGeometry(0.32, 0.28, 4).rotateY(Math.PI / 4).translate(0, 5.34, 0),
  ]);
  for (const [x, z] of L.lamps) nay.add("lamp", lamp.clone().translate(x, 0, z));
}

// ---------- Tuyến giữ thành, hướng phản kích, đường tiếp viện (năm 1972, minh họa) ----------
// Theo Báo Quân khu 4: ngày 28/6/1972 quân đội Sài Gòn, có không quân và hải quân Mỹ yểm trợ, vượt sông Mỹ Chánh phản kích,
// mũi chính nhằm vào Thành cổ; quân Giải phóng bám giữ các điểm quanh thị xã và từng mảng tường thành. Theo VietnamPlus: sông
// Thạch Hãn sau lưng Thành cổ là đường tiếp viện, ngày 16/9/1972 quân Giải phóng rút toàn bộ sang bờ Bắc. Mô hình đặt sông ở phía -x
// nên mũi tên phản kích (xanh) đến từ phía đất liền đối diện, vệt tiếp viện (đỏ) đi từ bờ bên kia sông vào Cổng Hữu.
// Chiến hào, mũi tên, vệt đỏ chỉ để hình dung chung, không đúng vị trí hay đường tiến của từng đơn vị.
const FRONT = {
  ring: 48,          // chiến hào cách mặt ngoài tường (m): ngoài mép hào 8 m, phía trong đường vòng quanh thành
  zig: 9, amp: 2.2,  // chiến hào chữ chi: mỗi đoạn 9 m, lệch qua lại 2,2 m
  landX: -110,       // chỉ đào ở ba phía đất liền (x > landX); phía sông là hậu phương
  arrows: [[[640, -470], [430, -300]], [[640, -95], [408, -80]], [[640, 300], [425, 205]]], // mũi tên phản kích: [đuôi, mũi]
  supplyZ: -40,      // vệt tiếp viện qua sông trùng một tuyến thuyền vượt sông của mục MIL
  trenches: [],      // các đoạn chiến hào đã dựng [[x1, z1], [x2, z2]]: mục khác dùng để đặt người
};
/** Độ cao lưới mặt đất của một thời kỳ (như meshGroundH nhưng chọn được thời kỳ), dùng lúc dựng. */
function groundAt(era, x, z) {
  const m = eraGroups[era].children.find((o) => o.name === "mat-dat");
  const g = m?.geometry, seg = g?.parameters?.widthSegments;
  if (!seg) return groundH(x, z);
  const p = g.attributes.position, step = PLAN.size / seg, row = seg + 1;
  const fx = clamp((x - PLAN.x0) / step, 0, seg - 1e-6), fz = clamp((z - PLAN.z0) / step, 0, seg - 1e-6);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, Y = (di, dj) => p.getY((j + dj) * row + i + di);
  return u + v <= 1 ? Y(0, 0) + (Y(1, 0) - Y(0, 0)) * u + (Y(0, 1) - Y(0, 0)) * v
    : Y(1, 1) + (Y(0, 1) - Y(1, 1)) * (1 - u) + (Y(1, 0) - Y(1, 1)) * (1 - v);
}
/** Đường cách mặt ngoài tường d mét, dò theo tia từ tâm thành, bắt đầu và kết thúc ở phía sông (-x), lấy lại đều step mét. */
function wallContour(d, step = 1) {
  const raw = [];
  for (let k = 0; k <= 1440; k++) {
    const a = -Math.PI / 2 + (k / 1440) * Math.PI * 2, cx = Math.sin(a), cz = Math.cos(a);
    let lo = 0, hi = 640;
    for (let it = 0; it < 28; it++) { const r = (lo + hi) / 2; if (sdOutline(cx * r, cz * r) < d) lo = r; else hi = r; }
    raw.push([cx * lo, cz * lo]);
  }
  const out = [raw[0]];
  let carry = 0;
  for (let i = 1; i < raw.length; i++) {
    const [ax, az] = raw[i - 1], [bx, bz] = raw[i], len = Math.hypot(bx - ax, bz - az);
    let t = step - carry;
    while (t <= len) { out.push([ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len]); t += step; }
    carry = len - (t - step);
  }
  return out;
}
/** Vạch chữ V trên nền mờ, lặp theo chiều dài (v), dùng cho mũi tên và vệt tiếp viện; dời ảnh theo thời gian để vạch chạy tới. */
function chevronTex() {
  const c = document.createElement("canvas"); c.width = 64; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(255,255,255,0.3)"; g.fillRect(0, 0, 64, 128);
  g.strokeStyle = "rgba(255,255,255,0.95)"; g.lineWidth = 13; g.lineJoin = "miter";
  g.beginPath(); g.moveTo(9, 92); g.lineTo(32, 44); g.lineTo(55, 92); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function buildFront(L) {
  const g72 = eraGroups["1972"], spots = milSpots(), UP = [0, 1, 0];
  const gy = (x, z) => groundAt("1972", x, z);
  const nearHouses = L.houses.filter((h) => Math.abs(sdOutline(h.x, h.z) - FRONT.ring) < 30);
  const gateGap = (x, z) => GATES.some((g) => { const dx = x - g.x, dz = z - g.z; return Math.abs(dx * g.ax + dz * g.az) < 10 && dx * g.ox + dz * g.oz > 0; });
  // chừa đường xe tăng chạy (routeDist), ụ pháo và xác xe (milSpots), lối qua cổng, nhà đổ
  const free = (x, z, pad = 0) => routeDist(x, z) > 9.5 + pad && !gateGap(x, z) && !spots.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + 3 + pad)
    && !nearHouses.some((h) => Math.hypot(x - h.x, z - h.z) < Math.max(h.w, h.d) / 2 + 1.5);

  // chiến hào chữ chi: lòng hào sẫm, hai bờ bao cát
  const path = wallContour(FRONT.ring).filter(([x]) => x > FRONT.landX), zz = [];
  for (let i = 0, k = 0; i < path.length; i += FRONT.zig, k++) {
    const a = path[Math.max(i - 1, 0)], b = path[Math.min(i + 1, path.length - 1)], tx = b[0] - a[0], tz = b[1] - a[1], tl = Math.hypot(tx, tz) || 1;
    const side = (k % 2 ? 1 : -1) * FRONT.amp;
    zz.push([path[i][0] + (tz / tl) * side, path[i][1] - (tx / tl) * side]);
  }
  const floor = new Builder(), bags = new Builder();
  for (let i = 0; i < zz.length - 1; i++) {
    const [px, pz] = zz[i], [qx, qz] = zz[i + 1], len = Math.hypot(qx - px, qz - pz);
    let ok = true;
    for (let s = 0; s <= len && ok; s += 1) ok = free(px + ((qx - px) * s) / len, pz + ((qz - pz) * s) / len, 1.6);
    if (!ok) continue;
    FRONT.trenches.push([[px, pz], [qx, qz]]);
    const nx = -(qz - pz) / len, nz = (qx - px) / len, u1 = len / 0.6;
    const pt = (x, z, o, h = 0) => [x + nx * o, gy(x + nx * o, z + nz * o) + h, z + nz * o];
    floor.quad(pt(px, pz, -0.62, 0.06), pt(qx, qz, -0.62, 0.06), pt(qx, qz, 0.62, 0.06), pt(px, pz, 0.62, 0.06), UP);
    for (const s of [-1, 1]) {
      const c = s * 1.15, o1 = c - 0.5, o2 = c + 0.5, t1 = c - 0.24, t2 = c + 0.24;
      const B1p = pt(px, pz, o1), B2p = pt(px, pz, o2), B1q = pt(qx, qz, o1), B2q = pt(qx, qz, o2);
      const hp = (B1p[1] + B2p[1]) / 2 + 0.55, hq = (B1q[1] + B2q[1]) / 2 + 0.55;
      const T1p = [px + nx * t1, hp, pz + nz * t1], T2p = [px + nx * t2, hp, pz + nz * t2], T1q = [qx + nx * t1, hq, qz + nz * t1], T2q = [qx + nx * t2, hq, qz + nz * t2];
      bags.quad(B1p, B1q, T1q, T1p, [-nx, 0.6, -nz], [0, 0], [u1, 0], [u1, 1], [0, 1]);
      bags.quad(T1p, T1q, T2q, T2p, UP, [0, 0], [u1, 0], [u1, 1], [0, 1]);
      bags.quad(T2p, T2q, B2q, B2p, [nx, 0.6, nz], [0, 0], [u1, 0], [u1, 1], [0, 1]);
    }
  }
  const fb = new Bucket();
  fb.add("dark", floor.geo()); fb.add("sandbag", bags.geo());
  fb.meshes(mats["1972"], g72);

  // mũi tên phản kích (xanh) và vệt tiếp viện (đỏ): phủ sát mặt đất, vạch chữ V chạy theo hướng tiến
  const tex = chevronTex(), lift = (x, z, h) => Math.max(gy(x, z) + h, WATER_Y + 0.15);
  const over = { transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  const blue = new THREE.MeshBasicMaterial({ ...over, map: tex, color: 0x4d8cf0, opacity: 0.9 });
  const blueHead = new THREE.MeshBasicMaterial({ ...over, color: 0x4d8cf0, opacity: 0.5 });
  const red = new THREE.MeshBasicMaterial({ ...over, map: tex, color: 0xe5452e, opacity: 0.9 });
  const W1 = 11, W2 = 27, HL = 50, bad = (x, z) => routeDist(x, z) < 9 || spots.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + 2);
  const shaft = new Builder(), heads = new Builder();
  for (const [[tx0, tz0], [hx0, hz0]] of FRONT.arrows) {
    let tx = tx0, tz = tz0, hx = hx0, hz = hz0;
    for (let it = 0; it < 80; it++) { // đuôi hay mũi chạm đường xe tăng, ụ pháo thì rút ngắn dần
      const len = Math.hypot(hx - tx, hz - tz), dx = (hx - tx) / len, dz = (hz - tz) / len, nx = -dz, nz = dx;
      let bt = false, bh = false;
      for (let s = 0; s <= len; s += 4) {
        const w = s > len - HL ? (W2 * (len - s)) / HL : W1;
        for (const k of [-1, 0, 1]) if (bad(tx + dx * s + nx * w * k, tz + dz * s + nz * w * k)) { if (s < len / 2) bt = true; else bh = true; }
      }
      for (const k of [-1, 1]) if (bad(hx - dx * HL + nx * W2 * k, hz - dz * HL + nz * W2 * k)) bh = true;
      if (!bt && !bh) break;
      if (bt) { tx += dx * 3; tz += dz * 3; }
      if (bh) { hx -= dx * 3; hz -= dz * 3; }
    }
    const len = Math.hypot(hx - tx, hz - tz);
    if (len < HL + 40) continue; // không đủ chỗ thì bỏ mũi tên này
    const dx = (hx - tx) / len, dz = (hz - tz) / len, nx = -dz, nz = dx, sl = len - HL, n = Math.ceil(sl / 8);
    const P = (s, o) => { const x = tx + dx * s + nx * o, z = tz + dz * s + nz * o; return [x, lift(x, z, 1.6), z]; };
    for (let i = 0; i < n; i++) {
      const s0 = (sl * i) / n, s1 = (sl * (i + 1)) / n;
      shaft.quad(P(s0, -W1), P(s1, -W1), P(s1, 0), P(s0, 0), UP, [0, s0 / 14], [0, s1 / 14], [0.5, s1 / 14], [0.5, s0 / 14]);
      shaft.quad(P(s0, 0), P(s1, 0), P(s1, W1), P(s0, W1), UP, [0.5, s0 / 14], [0.5, s1 / 14], [1, s1 / 14], [1, s0 / 14]);
    }
    for (let r = 0, rows = 6; r < rows; r++) {
      const s0 = sl + (HL * r) / rows, s1 = sl + (HL * (r + 1)) / rows, w0 = W2 * (1 - r / rows), w1 = W2 * (1 - (r + 1) / rows);
      if (r === rows - 1) { heads.tri(P(s0, -w0), P(s1, 0), P(s0, 0), UP); heads.tri(P(s0, 0), P(s1, 0), P(s0, w0), UP); continue; }
      heads.quad(P(s0, -w0), P(s1, -w1), P(s1, 0), P(s0, 0), UP);
      heads.quad(P(s0, 0), P(s1, 0), P(s1, w1), P(s0, w0), UP);
    }
  }
  const gate = GATES.find((g) => g.ox < -0.5) || GATES[0], z0 = FRONT.supplyZ, rx = riverX(z0); // Cổng Hữu, phía sông
  const route = [[rx - RIVER_HALF - 30, z0], [rx + RIVER_HALF + 6, z0], [gate.x + gate.ox * (MOAT_OUT + 6), gate.z + gate.oz * (MOAT_OUT + 6)]];
  const sup = new Builder(), W = 4.5;
  for (let i = 0, run = 0; i < route.length - 1; i++) {
    const [ax, az] = route[i], [bx, bz] = route[i + 1], len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, nx = -dz, nz = dx;
    const P = (s, o) => { const x = ax + dx * s + nx * o, z = az + dz * s + nz * o; return [x, lift(x, z, 1.0), z]; };
    for (let k = 0, n = Math.ceil(len / 3); k < n; k++) {
      const s0 = (len * k) / n, s1 = (len * (k + 1)) / n;
      if (routeDist(ax + (dx * (s0 + s1)) / 2, az + (dz * (s0 + s1)) / 2) < 9) continue; // chừa khe chỗ đường xe tăng
      sup.quad(P(s0, -W), P(s1, -W), P(s1, W), P(s0, W), UP, [0, (run + s0) / 10], [0, (run + s1) / 10], [1, (run + s1) / 10], [1, (run + s0) / 10]);
    }
    run += len;
  }
  const overlay = (b, mat, name) => { const m = new THREE.Mesh(b.geo(), mat); m.name = name; m.renderOrder = 2; g72.add(m); return m; };
  overlay(shaft, blue, "huong-phan-kich").onBeforeRender = () => { tex.offset.y = -(((performance.now() / 1000) * 0.3) % 1); };
  overlay(heads, blueHead, "huong-phan-kich-mui");
  overlay(sup, red, "duong-tiep-vien");
}
function buildInterior(B, L) {
  // Hôm nay (theo ảnh chụp thực tế): đài tưởng niệm giữa thành, trục đường Cổng Tiền, các nhà trưng bày cạnh sân sau cổng
  const nay = B.nay;
  buildMemorial(nay);
  buildAxis(nay, L);
  for (const m of MUSEUM) {
    nay.add(m.wall, box(m.w, m.h, m.d).translate(m.x, m.h / 2, m.z));
    nay.add(m.roof, hipRoof(m.w, m.d, Math.min(m.w, m.d) * 0.32, 1.2, 0.3).translate(m.x, m.h, m.z));
  }
  // Thời Nguyễn: dinh thự giữa thành có tường bao, các dãy nhà kho, trại lính
  const ng = B.nguyen;
  const hall = (x, z, w, d, h, rh, rot = 0, two = false) => {
    const m = at(x, 0, z, rot);
    ng.add("plaster", box(w, h, d).translate(0, h / 2, 0), m.clone());
    for (let i = -w / 2 + 1.5; i <= w / 2 - 1.5; i += 4) for (const zz of [-d / 2 - 0.6, d / 2 + 0.6]) ng.add("wood", new THREE.CylinderGeometry(0.22, 0.24, h, 8).translate(i, h / 2, zz), m.clone());
    ng.add("roof", hipRoof(w, d, rh, 1.4, 0.45).translate(0, h, 0), m.clone());
    if (two) { ng.add("wood", box(w * 0.55, 1.4, d * 0.55).translate(0, h + rh * 0.55, 0), m.clone()); ng.add("roof", hipRoof(w * 0.6, d * 0.6, rh * 0.8, 1, 0.4).translate(0, h + rh * 0.55 + 1.2, 0), m.clone()); }
  };
  hall(0, -50, 30, 15, 5.2, 4.2, 0, true);
  hall(-34, -14, 18, 10, 4, 3.2, Math.PI / 2);
  hall(34, -14, 18, 10, 4, 3.2, Math.PI / 2);
  hall(0, 30, 12, 8, 3.6, 2.6);
  const wallLine = (x0, z0, x1, z1) => { const l = Math.hypot(x1 - x0, z1 - z0); ng.add("plaster", box(l, 2.4, 0.7), at((x0 + x1) / 2, 1.2, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0))); ng.add("roof", box(l, 0.3, 1.2), at((x0 + x1) / 2, 2.5, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0))); };
  wallLine(-58, -72, 58, -72); wallLine(-58, -72, -58, 12); wallLine(58, -72, 58, 12); wallLine(-58, 12, -9, 12); wallLine(9, 12, 58, 12);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) hall(sx * 150, sz * 150 + (k - 1) * 19, 44, 8, 3.4, 2.6);
  hall(-180, 0, 24, 10, 3.8, 3, Math.PI / 2);
  // 1972: nhà đổ chỉ còn mảng tường, công sự, xác xe
  const w72 = B[1972];
  for (const s of L.ruinsIn) {
    const r = rng(s.seed), b = new Builder(), m = at(s.x, 0, s.z, s.rot);
    const walls = [[-s.w / 2, -s.d / 2, s.w / 2, -s.d / 2], [s.w / 2, -s.d / 2, s.w / 2, s.d / 2], [s.w / 2, s.d / 2, -s.w / 2, s.d / 2], [-s.w / 2, s.d / 2, -s.w / 2, -s.d / 2]];
    for (const [x0, z0, x1, z1] of walls) {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / 3.2));
      for (let i = 0; i < n; i++) {
        if (r() < 0.3) continue;
        const t0 = i / n, t1 = (i + 1) / n, h0 = 0.6 + r() * 6, h1 = 0.6 + r() * 6;
        const A = [lerp(x0, x1, t0), lerp(z0, z1, t0)], Bp = [lerp(x0, x1, t1), lerp(z0, z1, t1)];
        const nx = -(z1 - z0) / len * 0.4, nz = (x1 - x0) / len * 0.4;
        const P = (p, y, o) => [p[0] + nx * o, y, p[1] + nz * o];
        b.quad(P(A, 0, -1), P(Bp, 0, -1), P(Bp, h1, -1), P(A, h0, -1), [-nx, 0, -nz]);
        b.quad(P(A, 0, 1), P(Bp, 0, 1), P(Bp, h1, 1), P(A, h0, 1), [nx, 0, nz]);
        b.quad(P(A, h0, -1), P(Bp, h1, -1), P(Bp, h1, 1), P(A, h0, 1), [0, 1, 0]);
        b.quad(P(A, 0, -1), P(A, 0, 1), P(A, h0, 1), P(A, h0, -1), [-(x1 - x0), 0, -(z1 - z0)]);
        b.quad(P(Bp, 0, -1), P(Bp, 0, 1), P(Bp, h1, 1), P(Bp, h1, -1), [x1 - x0, 0, z1 - z0]);
      }
    }
    w72.add("ruin", b.geo(), m);
  }
  // xe tăng, pháo, xác máy bay: buildMilitary()
}

/** Cây, nhà, đống đổ nát: dùng InstancedMesh, mỗi loại một lệnh vẽ. */
function instanced(geo, mat, items, place, colorOf) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  mesh.count = items.length;
  const o = new THREE.Object3D(), c = new THREE.Color();
  items.forEach((it, i) => { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); place(o, it, i); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); if (colorOf) mesh.setColorAt(i, colorOf(c, it, i)); });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
/** Tán cây: cầu mềm có mấp mô như chùm lá (không còn là khối đa giác phẳng), vân lá nằm ở vật liệu. */
function crownGeo(seed, tall) {
  const g = new THREE.SphereGeometry(1, LOW ? 9 : 14, LOW ? 6 : 10), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 0.8 + 0.3 * vnoise(x * 2.2 + 5, z * 2.2 + y * 1.8, seed) + 0.12 * vnoise(x * 6 + 1, z * 6 + y * 5, seed + 3);
    p.setXYZ(i, x * n, y * n * (tall ? 1.5 : 0.92), z * n);
  }
  g.computeVertexNormals();
  return g;
}
function buildVegetation(L) {
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4332, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: TX.leaf, bumpMap: TX.leaf, bumpScale: 1.2, roughness: 0.95 });
  const trunk = new THREE.CylinderGeometry(0.2, 0.32, 1, 6).translate(0, 0.5, 0);
  const crowns = [crownGeo(1, false), crownGeo(2, true)];
  const greens = [0x3f6e2c, 0x4d7f33, 0x5a8a3a, 0x355f27, 0x6b8f3e];
  const forest = (list, group, palette) => {
    for (const [ci, geo] of crowns.entries()) {
      const part = list.filter((t) => (t.k < 0.7 ? 0 : 1) === ci);
      group.add(instanced(trunk, trunkMat, part, (o, t) => { o.position.set(t.x, 0, t.z); o.scale.set(t.s, 2.6 * t.s + 1, t.s); }));
      group.add(instanced(geo, crownMat, part, (o, t) => { const r = 2.6 * t.s + 0.9; o.position.set(t.x, 2.6 * t.s + 1 + r * 0.55, t.z); o.scale.set(r, r, r); o.rotation.y = t.c * 6.28; },
        (c, t) => c.setHex(palette[Math.floor(t.c * palette.length)]).offsetHSL(0, 0, (t.k - 0.5) * 0.06)));
    }
  };
  forest(L.treesNay, eraGroups.nay, greens);
  // dừa: thân mảnh hơi nghiêng, chín tàu lá cong rủ xuống
  const fr = new Builder();
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + (k % 2) * 0.25, dx = Math.sin(a), dz = Math.cos(a), len = 3.3 + (k % 3) * 0.35;
    const pt = (t) => [dx * len * t, 0.9 * t - 2.0 * t * t, dz * len * t];
    for (let j = 0; j < 4; j++) {
      const t0 = j / 4, t1 = (j + 1) / 4, w0 = 0.1 + 0.48 * Math.sin(Math.PI * t0), w1 = j === 3 ? 0.04 : 0.1 + 0.48 * Math.sin(Math.PI * t1);
      const p0 = pt(t0), p1 = pt(t1), sx = -dz, sz = dx;
      fr.quad([p0[0] - sx * w0, p0[1], p0[2] - sz * w0], [p0[0] + sx * w0, p0[1], p0[2] + sz * w0], [p1[0] + sx * w1, p1[1], p1[2] + sz * w1], [p1[0] - sx * w1, p1[1], p1[2] - sz * w1], [0, 1, 0]);
    }
  }
  const palmTrunk = new THREE.CylinderGeometry(0.15, 0.22, 1, 6).translate(0, 0.5, 0);
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x86765f, roughness: 0.95 });
  const frondMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  const palmTop = (p) => { const h = 8 * p.s; return [p.x - h * Math.sin(p.lz), h * Math.cos(p.lz) * Math.cos(p.lx), p.z + h * Math.cos(p.lz) * Math.sin(p.lx)]; };
  eraGroups.nay.add(instanced(palmTrunk, palmTrunkMat, L.palms, (o, p) => { o.position.set(p.x, 0, p.z); o.rotation.set(p.lx, 0, p.lz); o.scale.set(p.s, 8 * p.s, p.s); }));
  eraGroups.nay.add(instanced(fr.geo(), frondMat, L.palms, (o, p) => { const [x, y, z] = palmTop(p); o.position.set(x, y, z); o.rotation.y = p.c * 6.28; o.scale.setScalar(p.s); },
    (c, p) => c.setHex([0x5a8a34, 0x4e7d2f, 0x6b8f3a, 0x557f30][Math.floor(p.c * 4)])));
  // tùng tháp hai bên trục Cổng Tiền và quanh quảng trường
  const cyp = new THREE.LatheGeometry([[0, 0], [0.5, 0.04], [0.92, 0.22], [0.95, 0.42], [0.72, 0.7], [0.36, 0.9], [0.08, 1], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y)), 9);
  eraGroups.nay.add(instanced(cyp, crownMat, L.cypress, (o, t) => { o.position.set(t.x, 0.2, t.z); o.scale.set(1.15 * t.s, 8 * t.s, 1.15 * t.s); o.rotation.y = t.c * 6.28; },
    (c, t) => c.setHex([0x2d5230, 0x345a33, 0x284a2b][Math.floor(t.c * 3)])));
  forest(L.treesNguyen, eraGroups.nguyen, [0x40702c, 0x4f8034, 0x5d8c3b, 0x6a933f]);
  // lũy tre làng
  const bamboo = new THREE.ConeGeometry(3.2, 11, 7).translate(0, 5.5, 0);
  eraGroups.nguyen.add(instanced(bamboo, crownMat, L.bamboo, (o, t) => { o.position.set(t.x, 0, t.z); o.scale.setScalar(t.s); }, (c) => c.setHex(0x3c6a2a)));
  // 1972: gốc cây cháy, thân trơ trụi
  const burnt = new THREE.MeshStandardMaterial({ color: 0x2b231d, roughness: 1 });
  eraGroups[1972].add(instanced(trunk, burnt, L.stumps, (o, t) => { o.position.set(t.x, 0, t.z); o.scale.set(t.s * 1.3, 0.6 + t.s * 1.6, t.s * 1.3); o.rotation.set(t.tilt * 0.3, 0, t.tilt * 0.3); }));
  const bare = mergeGeos([new THREE.CylinderGeometry(0.12, 0.28, 7, 5).translate(0, 3.5, 0), new THREE.CylinderGeometry(0.05, 0.1, 3, 4).rotateZ(0.8).translate(1, 5.4, 0), new THREE.CylinderGeometry(0.05, 0.09, 2.4, 4).rotateZ(-0.9).translate(-0.8, 4.6, 0.2)]);
  eraGroups[1972].add(instanced(bare, burnt, L.bare, (o, t) => { o.position.set(t.x, 0, t.z); o.scale.setScalar(t.s); o.rotation.set(t.tilt, t.rot, t.tilt * 0.5); }));
}
function buildTown(L) {
  const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const roof = hipRoof(1, 1, 0.5, 0.08, 0.04);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
  // nhà phố hôm nay có cửa sổ mỗi tầng: tọa độ ảnh tính theo mét thật của từng nhà (cỡ nhà lấy từ ma trận mỗi bản)
  const facadeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: TX.facade, roughness: 0.88 });
  facadeMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>
      #ifdef USE_INSTANCING
      { vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vec3 an = abs(normal);
        vMapUv = an.y > 0.5 ? vec2(0.02) : (an.x > 0.5 ? vec2(position.z * isc.z, position.y * isc.y - 0.2) : vec2(position.x * isc.x, position.y * isc.y - 0.2)) / vec2(3.4, 3.3); }
      #endif`);
  };
  facadeMat.customProgramCacheKey = () => "mat-tien-nha-pho";
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: TX.tile, roughness: 0.75 });
  const walls = [0xf1ece0, 0xe9e0cf, 0xf3e6c4, 0xdfe6e3, 0xf0d9c8, 0xe6e9ef, 0xd9cfbf, 0xfaf4e6];
  const roofs = [0xb4532f, 0xc0643a, 0x9e4b2f, 0x7d3b2a, 0x55687a, 0xa85a3a, 0x3f7f8c, 0x3a64a0, 0xc23b2e];
  eraGroups.nay.add(instanced(body, facadeMat, L.houses, (o, h) => { o.position.set(h.x, 0, h.z); o.rotation.y = -h.rot; o.scale.set(h.w, h.h, h.d); }, (c, h) => c.setHex(walls[Math.floor(h.c * walls.length)])));
  const roofed = L.houses.filter((h) => h.roof);
  eraGroups.nay.add(instanced(roof, roofMat, roofed, (o, h) => { o.position.set(h.x, h.h, h.z); o.rotation.y = -h.rot; o.scale.set(h.w, Math.min(h.w, h.d) * 0.9, h.d); }, (c, h) => c.setHex(roofs[Math.floor(h.rc * roofs.length)])));
  // 1972: nhà chỉ còn khung tường vỡ
  const rb = new Builder(), r = rng(5);
  const seg = [[-0.5, -0.5, 0.5, -0.5], [0.5, -0.5, 0.5, 0.5], [0.5, 0.5, -0.5, 0.5], [-0.5, 0.5, -0.5, -0.5]];
  for (const [x0, z0, x1, z1] of seg) for (let i = 0; i < 3; i++) {
    if (r() < 0.25) continue;
    const t0 = i / 3, t1 = (i + 1) / 3, h0 = 0.25 + r() * 0.75, h1 = 0.25 + r() * 0.75, A = [lerp(x0, x1, t0), lerp(z0, z1, t0)], Bp = [lerp(x0, x1, t1), lerp(z0, z1, t1)];
    const out = [(z1 - z0) * -1, 0, x1 - x0].map((v) => -v);
    rb.quad([A[0], 0, A[1]], [Bp[0], 0, Bp[1]], [Bp[0], h1, Bp[1]], [A[0], h0, A[1]], out);
  }
  const ruinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide });
  const kept = L.houses.filter((h) => h.keep < 0.82);
  eraGroups[1972].add(instanced(rb.geo(), ruinMat, kept, (o, h) => { o.position.set(h.x, 0, h.z); o.rotation.y = -h.rot + h.c; o.scale.set(h.w, 1.5 + h.h * 0.45 * h.rc, h.d); }, (c, h) => c.setHex(0x91877b).offsetHSL(0, 0, (h.c - 0.5) * 0.1)));
  const rubble = new THREE.IcosahedronGeometry(1, 1);
  { const q = rubble.attributes.position; for (let i = 0; i < q.count; i++) { const x = q.getX(i), y = q.getY(i), z = q.getZ(i), k = 0.72 + 0.5 * vnoise(x * 3.1 + 2, z * 3.1 + y * 2.3, 9); q.setXYZ(i, x * k, y * k, z * k); } rubble.computeVertexNormals(); }
  const rub = [];
  const rr = rng(17);
  const per = kept.length > 1500 ? 2 : 3; // phố dày thì bớt gạch vụn mỗi nhà cho nhẹ máy
  kept.forEach((h) => { for (let i = 0; i < per; i++) rub.push({ x: h.x + (rr() - 0.5) * h.w * 1.3, z: h.z + (rr() - 0.5) * h.d * 1.3, s: 0.6 + rr() * 1.6, c: rr() }); });
  for (const s of L.ruinsIn) for (let i = 0; i < 14; i++) rub.push({ x: s.x + (rr() - 0.5) * s.w * 1.3, z: s.z + (rr() - 0.5) * s.d * 1.3, s: 0.6 + rr() * 1.9, c: rr() });
  for (let i = 0; i < 520; i++) {
    const p = LOOP.pts[Math.floor(rr() * LOOP.pts.length)], q = LOOP.pts[(LOOP.pts.indexOf(p) + 1) % LOOP.pts.length], t = rr();
    const [ix, iz] = inward(p, q), o = (rr() - 0.35) * 22;
    rub.push({ x: lerp(p[0], q[0], t) + ix * o, z: lerp(p[1], q[1], t) + iz * o, s: 0.5 + rr() * 1.7, c: rr(), brick: true });
  }
  eraGroups[1972].add(instanced(rubble, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), rub, (o, t) => { o.position.set(t.x, t.s * 0.3, t.z); o.scale.set(t.s, t.s * 0.6, t.s); o.rotation.set(t.c * 3, t.c * 7, t.c * 5); },
    (c, t) => c.setHex(t.brick ? 0x86695b : 0x8a8378).offsetHSL(0, 0, (t.c - 0.5) * 0.14)));
  const bunker = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  eraGroups[1972].add(instanced(bunker, new THREE.MeshStandardMaterial({ color: 0x8a7a5c, roughness: 1, bumpMap: TX.noise, bumpScale: 2 }), L.bunkers, (o, t) => { o.position.set(t.x, -0.2, t.z); o.scale.set(4.2 * t.s, 1.6 * t.s, 3.2 * t.s); }));
  // Thời Nguyễn: nhà tranh trong làng
  eraGroups.nguyen.add(instanced(body, wallMat, L.huts, (o, h) => { o.position.set(h.x, 0, h.z); o.rotation.y = h.rot; o.scale.set(h.w, 2.3, h.d); }, (c, h) => c.setHex(0xc9b48a).offsetHSL(0, 0, (h.c - 0.5) * 0.08)));
  eraGroups.nguyen.add(instanced(hipRoof(1, 1, 0.75, 0.12, 0.02), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), L.huts, (o, h) => { o.position.set(h.x, 2.3, h.z); o.rotation.y = h.rot; o.scale.set(h.w, 4, h.d); }, (c, h) => c.setHex(0x9b8150).offsetHSL(0, 0, (h.c - 0.5) * 0.1)));
}
/** Cầu qua sông Thạch Hãn ở phía bắc (hôm nay liền, năm 1972 gãy nhịp) và thuyền trên sông. */
function buildRiverStuff() {
  const z = -470, xc = riverX(z), span = (RIVER_HALF + 30) * 2, B = { 1972: new Bucket(), nay: new Bucket() };
  const deck = (bk, key, broken) => {
    for (let x = -span / 2; x < span / 2; x += 30) {
      const midBroken = broken && (Math.abs(x) < 40);
      bk.add(key, box(2.4, 7, 6), at(xc + x, 0.5, z));
      if (midBroken) { bk.add(key, box(30, 1.2, 12), at(xc + x + 15, -0.3, z).multiply(M4().makeRotationZ(x < 0 ? -0.22 : 0.18))); continue; }
      bk.add(key, box(30, 1.2, 12), at(xc + x + 15, 4.4, z));
      bk.add(key, box(30, 0.9, 0.3), at(xc + x + 15, 5.4, z - 5.9));
      bk.add(key, box(30, 0.9, 0.3), at(xc + x + 15, 5.4, z + 5.9));
    }
    for (const s of [-1, 1]) bk.add(key, box(44, 1.2, 12), at(xc + s * (span / 2 + 20), 2.3, z).multiply(M4().makeRotationZ(-s * 0.1)));
  };
  deck(B.nay, "concrete", false);
  deck(B[1972], "ruin", true);
  B.nay.meshes(mats.nay, eraGroups.nay);
  B[1972].meshes(mats[1972], eraGroups[1972]);
  const boat = mergeGeos([box(2.2, 0.8, 9).translate(0, 0.4, 0), new THREE.CylinderGeometry(1.2, 1.2, 3.2, 10, 1, true, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0.9, -0.5)]);
  const bm = new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 0.9, side: THREE.DoubleSide });
  const boats = [0.32, 0.38, 0.44, 0.5, 0.55, 0.61].map((f, i) => ({ u: f * RIVER_CUM[RIVER_CUM.length - 1], w: (i % 3 - 1) * 30 }));
  const mesh = instanced(boat, bm, boats, (o, b) => { const p = riverAt(b.u); o.position.set(p.x - p.tz * b.w, WATER_Y - 0.1, p.z + p.tx * b.w); o.rotation.y = Math.atan2(p.tx, p.tz) + 0.3; });
  eraGroups.nguyen.add(mesh);
}

// ---------- Xe tăng, pháo, máy bay, thuyền ----------
// Hình dáng chung để gợi cảnh, không theo đúng kiểu loại, phe hay đơn vị nào; vị trí do mô hình tự đặt, không phải vị trí có thật.
// Năm 1972: pháo mặt đất, pháo cao xạ, súng cối, súng máy bắn liên tục; xe tăng chạy vòng quanh thành nã pháo vào trong; máy bay phản lực từng tốp bổ nhào ném bom; trực thăng
// bắn rốc két; thỉnh thoảng một tốp máy bay ném bom lớn rải thảm; thuyền chở bộ đội qua sông chòng chành giữa cột nước bom,
// nhiều bộ đội bơi qua sông (có người giơ súng khỏi mặt nước). Hôm nay: ghe neo ven sông.
// Bộ đội chiến đấu ở mục riêng sau phần nhân vật (đặt kíp lính theo milCrewSpots). Máy yếu (LOW) dùng ít xe, ít máy bay hơn.
const WAR = LOW
  ? { tanks: [5, 4], strikes: 3, helis: 3, gunGap: 2.6, swimmers: 42, riverJets: 2, riverGap: 3.2, b52: 4 }
  : { tanks: [12, 9], strikes: 7, helis: 6, gunGap: 1.3, swimmers: 112, riverJets: 3, riverGap: 1.7, b52: 6 }; // b52: số máy bay ném bom lớn mỗi tốp
const MIL = {
  tanks: [ // xác xe tăng đứng yên. ry: hướng mũi xe (0 là +z); turret: góc tháp pháo so với thân, null là tháp pháo văng ra nằm bên cạnh
    { x: 3, z: 410, ry: Math.PI + 0.12, turret: 0.5, burnt: true },
    { x: 425, z: 1, ry: -Math.PI / 2 - 0.05, turret: null, burnt: true },
    { x: 322, z: 150, ry: 0.08, turret: -0.6, burnt: true, tilt: 0.06, brokenTrack: true },
    { x: 120, z: -60, ry: 2.3, turret: 0.9, burnt: false },
    { x: 330, z: 420, ry: 0.4, turret: 0.3, burnt: true },
    { x: -321, z: 60, ry: 0.25, turret: -0.4, burnt: true, brokenTrack: true },
  ],
  guns: [{ x: 0, z: -200 }, { x: -215, z: 15 }, { x: 180, z: -205 }, { x: -200, z: -205 }, { x: 200, z: 200 }, { x: -60, z: 205 }, // pháo mặt đất: sáu trận địa,
    { x: -18, z: -200 }, { x: 18, z: -200 }, { x: -214, z: 33 }, { x: 166, z: -217 }, { x: -213, z: -192 }, { x: 213, z: 187 }, { x: -43, z: 210 }], // mỗi trận địa hai, ba khẩu; mỗi khẩu bốn chiến sĩ (milCrewSpots)
  aa: [{ x: -35, z: 160 }, { x: 215, z: 40 }, { x: -150, z: -40 }, { x: 60, z: -150 }, { x: 110, z: 150 }, { x: -230, z: -150 }],     // pháo cao xạ nòng đôi
  mortars: [{ x: -100, z: -20 }, { x: 40, z: 40 }, { x: 150, z: -90 }, { x: -170, z: 100 }, { x: 70, z: 200 }, { x: -120, z: -150 }], // súng cối
  wreck: { x: -321, z: -150, ry: 0.15 },          // xác máy bay phản lực, trên dải đất trống ngoài hào phía tây
  crossings: [-210, -150, -95, -40, 15, 70, 125], // tọa độ z các tuyến thuyền vượt sông
  swim: [-240, 160],                              // đoạn sông (theo z) bộ đội bơi qua, bom rơi dày xuống đây
  column: [0, 400],                               // thẻ "Xe tăng": đoàn ba xe chạy qua đoạn đường vòng gần điểm này (trước Cổng Tiền)
};
/** Súng máy phòng không: mười ụ rải đều phía trong tường, tránh cổng, góc tường và các ụ pháo. */
MIL.hmg = (() => {
  const out = [], taken = [...MIL.guns, ...MIL.aa, ...MIL.mortars, ...MIL.tanks];
  for (let k = 0; k < 10; k++) {
    for (let s = (LOOP.len * (k + 0.3)) / 10, tries = 0; tries < 12; tries++, s += 9) {
      const p = loopPoint(s);
      if (p.gap || gateDist(s) < 34 || LOOP.cum.some((c) => Math.abs(c - s) < 8)) continue;
      const x = p.x + p.ix * (T + 16), z = p.z + p.iz * (T + 16);
      if (sdOutline(x, z) > -(T + 14) || taken.some((q) => Math.hypot(q.x - x, q.z - z) < 14)) continue;
      out.push({ x, z, ry: Math.atan2(-p.ix, -p.iz) }); taken.push({ x, z });
      break;
    }
  }
  return out;
})();
/** Chỗ dành cho xe, pháo (x, z, bán kính): hố bom, gốc cây, công sự năm 1972 tránh ra. */
const milSpots = () => [
  ...MIL.tanks.map((t) => [t.x, t.z, 9]), ...MIL.guns.map((g) => [g.x, g.z, 12]), ...MIL.aa.map((g) => [g.x, g.z, 10]),
  ...MIL.mortars.map((g) => [g.x, g.z, 5]), ...MIL.hmg.map((g) => [g.x, g.z, 4]), [MIL.wreck.x, MIL.wreck.z, 14],
];
/** Đường xe tăng chạy: đường vòng quanh thành và hình chữ nhật các đường phố bên ngoài. */
const ROUTES = [ROADS[0].pts, [[-440, -660], [650, -660], [650, 660], [-440, 660], [-440, -660]]].map((pts) => {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] };
});
function routeAt(r, u, out) {
  u = ((u % r.len) + r.len) % r.len;
  let i = 0;
  while (i < r.pts.length - 2 && r.cum[i + 1] < u) i++;
  const a = r.pts[i], b = r.pts[i + 1], t = (u - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1);
  out.x = lerp(a[0], b[0], t); out.z = lerp(a[1], b[1], t);
  return out;
}
const routeDist = (x, z) => {
  let d = Infinity;
  for (const r of ROUTES) for (let i = 0; i < r.pts.length - 1; i++) d = Math.min(d, segDist(x, z, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]));
  return d;
};
const loopGap = (a, b) => { const d = Math.abs(a - b) % LOOP.len; return Math.min(d, LOOP.len - d); };
function edgeAt(s) {
  s = ((s % LOOP.len) + LOOP.len) % LOOP.len;
  let i = 0;
  while (i < LOOP.pts.length - 1 && LOOP.cum[i + 1] <= s) i++;
  return { i, s, len: LOOP.cum[i + 1] - LOOP.cum[i], from: s - LOOP.cum[i] };
}
// Tường và dốc đất năm 1972, tính y như buildWalls (đổi một bên thì đổi cả bên kia); mục bộ đội dùng để đặt người trên tường đổ
const top72 = (s) => clamp(fbm(s / 16, 5.1, 3, 17) * (WALL_H + 2.2) - 1.1 + (hash2(Math.round(s * 2.2), 7, 3) - 0.5) * 1.1, 0.35, WALL_H - 0.15);
/** Độ cao mặt tường đổ ở khoảng cách s dọc tường; null nếu là cổng hay đoạn tường sập hẳn. */
function wall72(s) {
  const e = edgeAt(s);
  if (LOOP.gap[e.i]) return null;
  const steps = Math.max(1, Math.round(e.len / 2.2)), step = e.len / steps, j = Math.min(steps - 1, Math.floor(e.from / step)), s0 = LOOP.cum[e.i] + j * step;
  if (fbm(s0 / 48, 2.7, 3, 13) < 0.37 && gateDist(s0) > 28) return null;
  return lerp(top72(s0), top72(s0 + step), (e.s - s0) / step);
}
/** Độ cao mép trên dốc đất phía trong tường (ở mặt trong tường); null gần cổng, nơi không có dốc. */
function ramp72(s) {
  const e = edgeAt(s), n = LOOP.pts.length;
  if (LOOP.gap[e.i] || LOOP.gap[(e.i - 1 + n) % n] || LOOP.gap[(e.i + 1) % n]) return null;
  const steps = Math.max(1, Math.round(e.len / 8)), step = e.len / steps, j = Math.min(steps - 1, Math.floor(e.from / step)), s0 = LOOP.cum[e.i] + j * step;
  const h = (q) => 1.2 + fbm(q / 40, 3, 2, 5) * 2.4;
  return lerp(h(s0), h(s0 + step), (e.s - s0) / step);
}
let bigCraters = []; // hố bom lớn làm lõm mặt đất năm 1972 (r >= 5,5 như buildGround), đặt ở cuối buildLayout
function craterOff(x, z) {
  let y = 0;
  for (const c of bigCraters) {
    const dx = x - c.x, dz = z - c.z;
    if (Math.abs(dx) > c.r * 1.4 || Math.abs(dz) > c.r * 1.4) continue;
    const q = Math.hypot(dx, dz) / c.r;
    if (q < 1) y -= c.r * 0.28 * (1 - q * q);
    else if (q < 1.4) y += c.r * 0.06 * Math.sin(((q - 1) / 0.4) * Math.PI);
  }
  return y;
}
/** Độ cao mặt đất năm 1972 có hố bom, nội suy đúng theo lưới tam giác của buildGround (mục bộ đội dùng để đặt người). */
function warH(x, z) {
  const seg = LOW ? 240 : 320, step = PLAN.size / seg; // như buildGround
  const fx = (x - PLAN.x0) / step, fz = (z - PLAN.z0) / step, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const h = (ii, jj) => { const vx = PLAN.x0 + ii * step, vz = PLAN.z0 + jj * step; return groundH(vx, vz) + craterOff(vx, vz); };
  if (u + v <= 1) { const a = h(i, j); return a + (h(i + 1, j) - a) * u + (h(i, j + 1) - a) * v; }
  const c = h(i + 1, j + 1);
  return c + (h(i, j + 1) - c) * (1 - u) + (h(i + 1, j) - c) * (1 - v);
}
const cylZ = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg).rotateX(Math.PI / 2); // trục dọc z, đầu rt ở phía +z
const cylX = (r, h, seg = 14) => new THREE.CylinderGeometry(r, r, h, seg).rotateZ(Math.PI / 2);
const lathe = (prof, seg = 12) => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg).rotateX(Math.PI / 2); // thân tròn dọc z
/** Thanh tròn nối hai điểm (chân giá súng, càng). */
function rod(a, b, r = 0.03, seg = 5) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.applyMatrix4(M4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())));
  return g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
}
/** Khối lăng trụ: mặt cắt dọc (z, y), dày depth theo trục x, đặt giữa. */
function sideShape(pts, depth) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(depth / 2, 0, 0);
}
/** Tấm phẳng: mặt bằng (x, z), dày thick theo trục y, đặt giữa. */
function planShape(pts, thick) {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, thick / 2, 0);
}
/** Dải xích xe tăng: vòng kín hai đầu tròn, nhìn ngang, dày w theo trục x. */
function trackLoop(len, hgt, w, th = 0.12) {
  const r = hgt / 2, a = len / 2 - r, s = new THREE.Shape(), h = new THREE.Path();
  s.absarc(a, r, r, -Math.PI / 2, Math.PI / 2, false); s.absarc(-a, r, r, Math.PI / 2, Math.PI * 1.5, false);
  h.absarc(a, r, r - th, -Math.PI / 2, Math.PI / 2, false); h.absarc(-a, r, r - th, Math.PI / 2, Math.PI * 1.5, false);
  s.holes.push(h);
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 6 }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0);
}

function turret(bk, mt, key) {
  const A = (k, g) => bk.add(k, g, mt);
  A(key, new THREE.SphereGeometry(1.35, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1.2));
  A(key, new THREE.CylinderGeometry(1.36, 1.4, 0.18, 18).scale(1, 1, 1.2));
  A(key, box(0.9, 0.55, 0.5).translate(0, 0.38, 1.5));            // giáp che chân nòng
  A(key, cylZ(0.1, 0.13, 4.6, 10).translate(0, 0.4, 3.9));        // nòng
  A(key, cylZ(0.16, 0.16, 0.42, 10).translate(0, 0.4, 6.0));      // đầu nòng
  A(key, new THREE.CylinderGeometry(0.34, 0.38, 0.28, 12).translate(0.45, 0.82, -0.35)); // tháp chỉ huy
  A("steel", cylZ(0.035, 0.035, 1.1, 6).translate(0.45, 1.05, 0.2)); // súng máy trên nóc
}
// Phóng to để nhìn từ xa vẫn thấy rõ (mô hình gợi cảnh, không theo kích thước thật): xe tăng, máy bay phản lực, trực thăng, máy bay ném bom lớn.
const TANK_K = 1.5, JET_K = 2.2, HELI_K = 1.7, B52_K = 1.5;
const TURRET_AT = M4().makeTranslation(0, 1.66, -0.35);
const MUZZLE_TANK = new THREE.Vector3(0, 0.4, 6.25);
function tankHull(bk, m, { burnt = false, brokenTrack = false } = {}) {
  const body = burnt ? "burnt" : "olive", wheel = burnt ? "burnt" : "steel", A = (k, g) => bk.add(k, g, m);
  A(body, sideShape([[-2.9, 0.62], [2.95, 0.62], [3.35, 1.12], [2.3, 1.62], [-2.9, 1.62]], 2.7)); // thân, giáp trước vát
  A(body, box(3.5, 0.1, 6.2).translate(0, 1.6, 0.05));          // chắn bùn
  A(body, box(0.5, 0.5, 1.1).translate(-1.05, 1.88, -2.2));      // thùng phụ
  for (const sx of [-1, 1]) {
    if (brokenTrack && sx === 1) A("tire", box(0.74, 0.08, 5).translate(sx * 1.43, 0.04, -5.4)); // xích đứt, trải ra sau xe
    else A("tire", trackLoop(6.3, 1.5, 0.74).translate(sx * 1.43, 0.02, 0.05));
    for (let k = -2; k <= 2; k++) A(wheel, cylX(0.42, 0.5).translate(sx * 1.43, 0.5, k * 1.08));
    A(wheel, cylX(0.32, 0.5, 12).translate(sx * 1.43, 0.8, 2.78));
  }
}
/** Xác xe tăng đứng yên. */
function tank(bk, t) {
  const m = at(t.x, groundH(t.x, t.z), t.z, t.ry).multiply(M4().makeRotationZ(t.tilt || 0)).multiply(M4().makeScale(TANK_K, TANK_K, TANK_K));
  tankHull(bk, m, t);
  const top = m.clone().multiply(t.turret === null
    ? M4().makeTranslation(-3.6, 0.25, 3.2).multiply(M4().makeRotationFromEuler(new THREE.Euler(0.35, 2.1, 0.4)))
    : TURRET_AT.clone().multiply(M4().makeRotationY(t.turret)));
  turret(bk, top, t.burnt ? "burnt" : "olive");
}
/** Pháo mặt đất: hai bánh, tấm chắn, càng xòe; trả vị trí và hướng đầu nòng để bắn. */
function fieldGun(bk, x, z, ry, elev) {
  const m = at(x, groundH(x, z), z, ry), A = (k, g, mm = m) => bk.add(k, g, mm);
  for (const sx of [-1, 1]) {
    A("tire", cylX(0.62, 0.26, 16).translate(sx * 1.05, 0.62, 0));
    A("steel", cylX(0.3, 0.28, 12).translate(sx * 1.08, 0.62, 0));
    A("olive", box(0.16, 0.2, 3.7).applyMatrix4(M4().makeRotationX(-0.15)).applyMatrix4(M4().makeRotationY(-sx * 0.26)).translate(sx * 0.48, 0.33, -1.8));
    A("olive", box(0.55, 0.08, 0.4).translate(sx * 0.96, 0.04, -3.6));
  }
  A("steel", box(2.0, 0.14, 0.14).translate(0, 0.62, 0));
  A("olive", box(2.3, 1.15, 0.06).applyMatrix4(M4().makeRotationX(-0.12)).translate(0, 1.38, 0.42));
  const mb = m.clone().multiply(M4().makeTranslation(0, 1.12, 0.05)).multiply(M4().makeRotationX(-elev));
  A("olive", cylZ(0.085, 0.11, 4.8, 10).translate(0, 0, 2.2), mb);
  A("olive", cylZ(0.13, 0.13, 2.2, 10).translate(0, -0.2, 0.9), mb);
  A("olive", box(0.38, 0.38, 0.8).translate(0, 0, -0.45), mb);
  A("steel", cylZ(0.16, 0.16, 0.42, 10).translate(0, 0, 4.5), mb);
  return { muzzle: new THREE.Vector3(0, 0, 4.8).applyMatrix4(mb), dir: new THREE.Vector3(0, 0, 1).transformDirection(mb) };
}
/** Súng cối trên đế tròn, có ụ bao cát thấp; trả vị trí đầu nòng và hướng bắn. */
function mortar(bk, x, z, ry) {
  const m = at(x, groundH(x, z), z, ry), mt = m.clone().multiply(M4().makeTranslation(0, 0.1, 0)).multiply(M4().makeRotationX(-0.95));
  bk.add("steel", new THREE.CylinderGeometry(0.34, 0.38, 0.06, 12).translate(0, 0.03, 0), m);
  bk.add("olive", cylZ(0.055, 0.065, 1.25, 10).translate(0, 0, 0.62), mt);
  for (const sx of [-1, 1]) bk.add("steel", rod([sx * 0.32, 0, 0.66], [0, 0.6, 0.36], 0.022), m);
  sandbags(bk, x, z, 2.4, ry + Math.PI, 2);
  return { muzzle: new THREE.Vector3(0, 0, 1.25).applyMatrix4(mt), ry };
}
/** Súng máy phòng không trên giá ba chân, nòng ngóc elev; trả vị trí đầu nòng và hướng bắn. */
function hmg(bk, x, z, ry, elev) {
  const m = at(x, groundH(x, z), z, ry), mg = m.clone().multiply(M4().makeTranslation(0, 0.78, 0)).multiply(M4().makeRotationX(-elev));
  for (const a of [0.9, -0.9, Math.PI]) bk.add("steel", rod([0, 0.74, 0], [Math.sin(a) * 0.6, 0, Math.cos(a) * 0.6], 0.03), m);
  bk.add("olive", box(0.13, 0.16, 0.9).translate(0, 0, 0.05), mg);
  bk.add("steel", cylZ(0.028, 0.04, 1.1, 6).translate(0, 0.02, 1.0), mg);
  bk.add("steel", cylZ(0.05, 0.05, 0.14, 6).translate(0, 0.02, 1.58), mg);
  bk.add("olive", box(0.14, 0.16, 0.3).translate(0.14, -0.02, 0.05), mg);
  bk.add("steel", box(0.26, 0.06, 0.06).translate(0, -0.02, -0.45), mg);
  sandbags(bk, x, z, 1.9, ry + Math.PI, 2);
  return { muzzle: new THREE.Vector3(0, 0.02, 1.66).applyMatrix4(mg), dir: new THREE.Vector3(0, 0, 1).transformDirection(mg) };
}
/** Vòng bao cát quanh ụ pháo, chừa lối vào ở hướng open (rad, 0 là +z). */
function sandbags(bk, x, z, R, open, layers = 3) {
  const y0 = groundH(x, z), n = Math.round((Math.PI * 2 * R) / 0.92);
  for (let l = 0; l < layers; l++) for (let i = 0; i < n; i++) {
    const a = ((i + (l % 2) * 0.5) / n) * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a - open), Math.cos(a - open))) < (R < 3 ? 0.7 : 0.36)) continue;
    const k = hash2(i, l, 5);
    bk.add("sandbag", box(0.9 + k * 0.15, 0.34, 0.55), at(x + Math.sin(a) * R, y0 + 0.17 + l * 0.33, z + Math.cos(a) * R, a + (k - 0.5) * 0.2));
  }
}
function ammo(bk, x, z, ry) {
  const m = at(x, groundH(x, z), z, ry);
  for (const [px, pz, a, l] of [[2.2, -3.2, 0.1, 0], [2.3, -2.6, -0.05, 0], [2.25, -2.9, 0.3, 1], [-2.4, -3.4, 0.6, 0]]) bk.add("crate", box(1.0, 0.42, 0.5).translate(0, 0.21 + l * 0.42, 0), m.clone().multiply(at(px, 0, pz, a)));
  for (let i = 0; i < 6; i++) bk.add("brass", cylX(0.075, 0.6, 8).translate(0, 0.075, 0), m.clone().multiply(at(-1.6 + i * 0.2, 0, -2.2 - (i % 2) * 0.3, 0.2 + i * 0.4)));
}
/** Pháo cao xạ nòng đôi: chân chữ thập dựng sẵn, phần trên quay theo máy bay. */
function aaGun(bk, x, z, parent, mat) {
  const y = groundH(x, z), m = at(x, y, z, 0.4);
  for (const ry of [0, Math.PI / 2]) bk.add("olive", box(4.4, 0.22, 0.42).translate(0, 0.42, 0), m.clone().multiply(M4().makeRotationY(ry)));
  for (const [px, pz] of [[2.05, 0], [-2.05, 0], [0, 2.05], [0, -2.05]]) {
    bk.add("steel", new THREE.CylinderGeometry(0.1, 0.1, 0.42, 8).translate(px, 0.21, pz), m);
    bk.add("steel", box(0.45, 0.06, 0.45).translate(px, 0.03, pz), m);
  }
  bk.add("olive", new THREE.CylinderGeometry(0.55, 0.75, 0.62, 14).translate(0, 0.84, 0), m);
  const carriage = mergeGeos([
    box(1.5, 0.6, 1.3).translate(0, 0.3, -0.1),
    box(0.12, 1.0, 1.0).translate(-0.58, 0.95, 0), box(0.12, 1.0, 1.0).translate(0.58, 0.95, 0),
    box(0.42, 0.07, 0.42).translate(-0.98, 0.62, -0.45), box(0.42, 0.07, 0.42).translate(0.98, 0.62, -0.45),
    box(0.06, 0.5, 0.06).translate(-0.98, 0.35, -0.45), box(0.06, 0.5, 0.06).translate(0.98, 0.35, -0.45),
    box(0.22, 0.3, 0.22).translate(0.9, 1.15, 0.05),
  ]);
  const barrels = mergeGeos([
    box(0.86, 0.44, 1.4).translate(0, 0, -0.1),
    box(0.18, 0.5, 0.55).translate(-0.24, 0.45, -0.1), box(0.18, 0.5, 0.55).translate(0.24, 0.45, -0.1),
    ...[-0.22, 0.22].flatMap((sx) => [cylZ(0.05, 0.075, 3.4, 8).translate(sx, 0.02, 2.3), cylZ(0.085, 0.085, 0.36, 8).translate(sx, 0.02, 4.0)]),
  ]);
  const yaw = new THREE.Mesh(carriage, mat), pitch = new THREE.Mesh(barrels, mat);
  yaw.position.set(x, y + 1.15, z); yaw.rotation.y = hash2(Math.round(x), Math.round(z), 2) * 6.28;
  pitch.position.set(0, 1.0, 0.05); pitch.rotation.x = -0.8;
  yaw.add(pitch);
  for (const o of [yaw, pitch]) { o.castShadow = true; o.receiveShadow = true; }
  parent.add(yaw);
  return { yaw, pitch, base: new THREE.Vector3(x, y + 2.2, z), t: 1 + hash2(Math.round(z), 3, 4) * 3, left: 0, side: 0.22 };
}

/** Máy bay phản lực cánh cụp (dài khoảng 16 m), mũi hướng +z. */
function jetGeo() {
  return mergeGeos([
    lathe([[0, -8], [0.55, -7.8], [0.8, -6.5], [1.0, -3], [1.0, 1.5], [0.85, 4], [0.5, 6.5], [0.12, 8.3], [0, 8.4]]),
    new THREE.SphereGeometry(0.55, 12, 8).scale(1, 0.75, 2.4).translate(0, 0.8, 4.3),                          // buồng lái
    planShape([[0, 2.2], [5.4, -2.2], [5.4, -3.2], [0, -3.0], [-5.4, -3.2], [-5.4, -2.2]], 0.22).translate(0, -0.2, 0), // cánh
    planShape([[0, -5.2], [2.6, -7.4], [2.6, -8.0], [0, -7.8], [-2.6, -8.0], [-2.6, -7.4]], 0.16).translate(0, 0.1, 0),
    sideShape([[-4.6, 0.6], [-7.6, 3.4], [-8.4, 3.4], [-8.1, 0.6]], 0.18),                                     // đuôi đứng
    ...[-2.6, 2.6].flatMap((x) => [cylZ(0.22, 0.22, 2.4, 8).translate(x, -0.6, -0.6), cylZ(0.02, 0.22, 0.5, 8).translate(x, -0.6, 0.85)]), // bom dưới cánh
  ]);
}
/** Máy bay ném bom lớn (dài khoảng 47 m, sải cánh 54 m). */
function bomberGeo() {
  return mergeGeos([
    lathe([[0, -23], [0.9, -22.5], [1.6, -18], [1.9, -8], [1.9, 14], [1.6, 19], [0.9, 22.5], [0.2, 23.6], [0, 23.7]]),
    planShape([[0, 6], [27, -6], [27, -9], [0, -4], [-27, -9], [-27, -6]], 0.5).translate(0, 1.2, 0),
    planShape([[0, -15], [9, -20], [9, -22.5], [0, -21.5], [-9, -22.5], [-9, -20]], 0.35).translate(0, 1.8, 0),
    sideShape([[-14, 1.5], [-20.5, 12], [-23.4, 12], [-23, 1.5]], 0.4),
    ...[-16, -8, 8, 16].flatMap((x) => { const z = 6 - (12 / 27) * Math.abs(x); return [-0.85, 0.85].map((o) => cylZ(0.6, 0.7, 4.6, 10).translate(x + o, 0.2, z)); }),
  ]);
}
/** Trực thăng (dài khoảng 12 m, không kể cánh quạt), mũi hướng +z; cánh quạt chính vẽ riêng để quay. */
function heliGeo() {
  return mergeGeos([
    lathe([[0, -2.6], [0.55, -2.3], [0.95, -1.0], [1.05, 0.8], [0.85, 2.2], [0.45, 3.0], [0, 3.15]]).scale(1, 1.15, 1),
    cylZ(0.42, 0.16, 6.2, 8).translate(0, 0.4, -5.6),       // đuôi
    box(0.08, 1.3, 0.9).translate(0, 1.0, -8.6),
    box(1.8, 0.06, 0.45).translate(0, 0.5, -7.6),
    ...[-1, 1].flatMap((sx) => [
      box(0.07, 0.07, 3.6).translate(sx * 0.85, -1.35, 0.2), box(0.06, 0.45, 0.06).translate(sx * 0.82, -1.12, -0.8), box(0.06, 0.45, 0.06).translate(sx * 0.82, -1.12, 1.1),
      cylZ(0.17, 0.17, 1.4, 8).translate(sx * 1.25, -0.35, 0.3), // ống rốc két
    ]),
    new THREE.CylinderGeometry(0.12, 0.16, 0.5, 8).translate(0, 1.35, 0.2),
  ]);
}
/** Xác máy bay phản lực: mũi cắm xuống đất, thân sau lật nghiêng, một nửa cánh văng ra, mảnh vụn rải quanh. */
function wreckJet(bk, w) {
  const m = at(w.x, groundH(w.x, w.z), w.z, w.ry), A = (k, g, extra) => bk.add(k, g, m.clone().multiply(extra));
  A("burnt", lathe([[0, -0.6], [0.95, -0.6], [1.0, 1.5], [0.85, 4], [0.5, 6.5], [0.12, 8.3], [0, 8.4]]), M4().makeTranslation(0, 0.2, 1.5).multiply(M4().makeRotationX(0.22)).multiply(M4().makeRotationZ(0.3)));
  const rear = M4().makeTranslation(0.8, 0.75, -1.5).multiply(M4().makeRotationY(0.5)).multiply(M4().makeRotationZ(1.1));
  A("burnt", lathe([[0, -8], [0.55, -7.8], [0.8, -6.5], [1.0, -3], [1.0, -1.4], [0, -1.4]]), rear);
  A("burnt", sideShape([[-4.6, 0.6], [-7.6, 3.4], [-8.4, 3.4], [-8.1, 0.6]], 0.18), rear);
  A("burnt", planShape([[0, -5.2], [2.6, -7.4], [2.6, -8.0], [0, -7.8]], 0.16).translate(0, 0.1, 0), rear);
  A("steel", planShape([[0, 2.2], [5.4, -2.2], [5.4, -3.2], [0, -3.0]], 0.22), M4().makeTranslation(2.6, 0.2, 3.5).multiply(M4().makeRotationY(-0.7)).multiply(M4().makeRotationZ(0.12)));
  const r = rng(7);
  for (let i = 0; i < 18; i++) {
    const a = r() * 6.283, d = 3 + r() * 8, s = 0.3 + r() * 1.1;
    A(r() < 0.6 ? "burnt" : "steel", box(s, 0.12 + r() * 0.3, s * (0.5 + r())), at(Math.cos(a) * d, 0.1, Math.sin(a) * d + 2, r() * 6.28).multiply(M4().makeRotationZ((r() - 0.5) * 0.6)));
  }
}

/** Chỗ cho kíp lính ở pháo, pháo cao xạ, súng cối, súng máy (mục bộ đội đặt người vào đây): x, z, hướng nhìn ry, loại ụ. */
function milCrewSpots() {
  const out = [], crew = (x, z, ry, kind, list) => {
    const c = Math.cos(ry), sn = Math.sin(ry);
    for (const [lx, lz, face] of list) out.push({ x: x + lx * c + lz * sn, z: z - lx * sn + lz * c, ry: ry + face, kind });
  };
  MIL.guns.forEach((g) => crew(g.x, g.z, Math.atan2(g.x, g.z), "phao", [[1.45, -0.55, -0.35], [0, -1.9, 0], [-1.75, -1.2, 0.1], [-1.41, -3.3, 0]]));
  // kíp pháo: người ngắm quỳ bên trái khóa nòng, người nạp đạn giữa hai càng, khẩu đội trưởng đứng quan sát bằng ống nhòm bên phải, một người ngồi chuẩn bị đạn sau đống vỏ đạn
  MIL.aa.forEach((g) => crew(g.x, g.z, 0.4, "cao-xa", [[1.8, -1.6, 0.6], [-1.9, -1.3, -0.5]]));
  MIL.mortars.forEach((g) => crew(g.x, g.z, Math.atan2(g.x, g.z), "coi", [[0.9, -0.5, -0.4], [-0.9, -0.8, 0.3]]));
  MIL.hmg.forEach((g) => crew(g.x, g.z, g.ry, "sung-may", [[0, -1.0, 0], [1.0, -0.7, -0.3]]));
  return out;
}
/** Xe tăng chạy (InstancedMesh): thân và tháp pháo riêng để tháp quay theo mục tiêu. */
function tankColumn(parent, M) {
  const hull = new Bucket(), top = new Bucket(), n = WAR.tanks[0] + WAR.tanks[1];
  tankHull(hull, M4()); turret(top, M4(), "olive");
  const make = (bk) => [...bk.m].map(([k, list]) => {
    const mesh = new THREE.InstancedMesh(mergeGeos(list), M[k], n);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  });
  const items = [];
  WAR.tanks.forEach((cnt, ri) => {
    const R = ROUTES[ri];
    for (let i = 0; i < cnt; i++) items.push({ R, u: (R.len * i) / cnt + ri * 37, v: ri ? 7 : 6, spd: ri ? 7 : 6, hold: false, lead: null, x: 0, z: 0, yaw: 0, tur: 0, t: 2 + i * 1.7 + ri, tx: 0, tz: 0, dust: i * 0.07 });
  });
  return { hull: make(hull), top: make(top), items };
}

/** Vỏ thuyền gỗ: mũi nhọn cong lên, lái phẳng; mũi hướng +z, đáy ở y = 0. */
function hullGeo(len, beam, depth) {
  const b = new Builder(), N = 12, st = [];
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * 2 - 1;
    st.push({ z: (t * len) / 2, hw: (beam / 2) * (t > 0 ? Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.2))) : 0.6 + 0.4 * Math.sqrt(1 - Math.pow(-t, 3))), top: depth + 0.3 * t * t, bot: 0.05 + (t > 0 ? 0.35 * t * t * t : 0.1 * t * t) });
  }
  for (let i = 0; i < N; i++) {
    const a = st[i], c = st[i + 1];
    for (const s of [-1, 1]) b.quad([s * a.hw, a.top, a.z], [s * c.hw, c.top, c.z], [s * c.hw * 0.55, c.bot, c.z], [s * a.hw * 0.55, a.bot, a.z], [s, 0.3, 0]);
    b.quad([-a.hw * 0.55, a.bot, a.z], [a.hw * 0.55, a.bot, a.z], [c.hw * 0.55, c.bot, c.z], [-c.hw * 0.55, c.bot, c.z], [0, -1, 0]);
  }
  const s0 = st[0];
  b.quad([-s0.hw, s0.top, s0.z], [s0.hw, s0.top, s0.z], [s0.hw * 0.55, s0.bot, s0.z], [-s0.hw * 0.55, s0.bot, s0.z], [0, 0, -1]); // tấm lái
  return b.geo();
}
/** Người ngồi hay đứng trên thuyền (cao khoảng 1,6 m), đội mũ cối hoặc nón lá. */
function person(g, x, y, z, ry, { sit = true, hat = "coi", gun = false } = {}) {
  const m = at(x, y, z, ry), P = (list, geo) => list.push(geo.applyMatrix4(m));
  const hip = sit ? 0.42 : 0.9, top = hip + 0.62;
  if (sit) P(g.cloth, box(0.34, 0.16, 0.5).translate(0, hip - 0.08, 0.18));
  else P(g.cloth, box(0.34, hip, 0.22).translate(0, hip / 2, 0));
  P(g.cloth, new THREE.CylinderGeometry(0.19, 0.23, 0.62, 8).translate(0, hip + 0.31, 0));
  P(g.skin, new THREE.SphereGeometry(0.12, 8, 6).translate(0, top + 0.13, 0));
  if (hat === "coi") {
    P(g.hat, new THREE.SphereGeometry(0.17, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1.12).translate(0, top + 0.18, 0));
    P(g.hat, new THREE.CylinderGeometry(0.25, 0.25, 0.025, 12).scale(1, 1, 1.12).translate(0, top + 0.18, 0));
  } else P(g.hat, new THREE.ConeGeometry(0.33, 0.2, 14).translate(0, top + 0.3, 0));
  if (gun) P(g.steel, new THREE.CylinderGeometry(0.03, 0.03, 1.1, 5).rotateX(0.35).translate(0.16, hip + 0.55, 0.15));
}
/** Một đoàn thuyền giống nhau vẽ bằng InstancedMesh; kind "bo-doi": thuyền chở bộ đội vượt sông, "ghe": ghe có mui của người dân. */
function boatFleet(kind, n, parent) {
  const war = kind === "bo-doi", len = war ? 8.5 : 7.5, beam = 1.7, depth = 0.75;
  const g = { hull: [hullGeo(len, beam, depth)], wood: [], cloth: [], skin: [], hat: [], steel: [], canopy: [] };
  for (const z of war ? [-2.4, -0.8, 0.8, 2.4] : [-2.2, 2.2]) g.wood.push(box(beam * 0.78, 0.06, 0.28).translate(0, depth * 0.62, z));
  if (war) {
    for (const z of [-1.6, 0, 1.6, 3.0]) for (const sx of [-1, 1]) if (!(z === 3.0 && sx === 1)) person(g, z === 3.0 ? 0 : sx * 0.38, 0.12, z, sx * 0.15, { gun: true });
    person(g, 0, 0.12, -3.3, 0, { sit: false });
  } else {
    g.canopy.push(new THREE.CylinderGeometry(0.85, 0.85, 2.6, 12, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, depth * 0.7, -0.2));
    person(g, 0, 0.12, -3.0, 0, { sit: false, hat: "non" });
  }
  const C = war
    ? { hull: 0x4e3b2a, wood: 0x6a5038, cloth: 0x6c7852, skin: 0xae7552, hat: 0xb59a66, steel: 0x2b2b2b }
    : { hull: 0x5b4632, wood: 0x6a5038, cloth: 0x3f5f80, skin: 0xae7552, hat: 0xd9c68e, canopy: 0x8c7448 };
  const make = (geo, color, side = THREE.FrontSide) => {
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, side }), n);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  const meshes = Object.entries(g).filter(([, l]) => l.length).map(([k, l]) => make(mergeGeos(l), C[k], k === "hull" || k === "canopy" ? THREE.DoubleSide : THREE.FrontSide));
  const oar = make(mergeGeos([cylZ(0.035, 0.035, 5, 6).translate(0, 0, -1.4), box(0.22, 0.03, 1.0).translate(0, 0, -3.6)]), 0x6a5038);
  return {
    n, items: [], meshes, oar,
    pivot: M4().makeTranslation(0, depth + 0.35, -len / 2 + 0.3), tilt: M4().makeRotationX(-0.42),
  };
}
const milQ = new THREE.Quaternion(), milE = new THREE.Euler(), milP = new THREE.Vector3(), milS = new THREE.Vector3(1, 1, 1);
const milM = new THREE.Matrix4(), milO = new THREE.Matrix4(), milR = new THREE.Matrix4();
const milA = new THREE.Vector3(), milB = new THREE.Vector3(), milC = new THREE.Vector3(), milV = new THREE.Vector3(), milD = new THREE.Object3D();
const milU = { x: 0, z: 0 }, milU1 = { x: 0, z: 0 }, milU2 = { x: 0, z: 0 };
function placeBoat(f, i, x, y, z, ry, roll, sway, pitch = 0) {
  milE.set(pitch, ry, roll, "YXZ"); milQ.setFromEuler(milE); milM.compose(milP.set(x, y, z), milQ, milS);
  for (const me of f.meshes) me.setMatrixAt(i, milM);
  milR.makeRotationY(sway);
  milO.multiplyMatrices(milM, f.pivot).multiply(milR).multiply(f.tilt);
  f.oar.setMatrixAt(i, milO);
}
const fleetDone = (f) => { for (const me of [...f.meshes, f.oar]) me.instanceMatrix.needsUpdate = true; };
/** u (mét dọc sông, như riverAt) ứng với tọa độ z. */
function riverU(z) {
  for (let i = 0; i < RIVER.length - 1; i++) {
    const a = RIVER[i], b = RIVER[i + 1];
    if (z >= a[1] && z <= b[1]) return RIVER_CUM[i] + ((RIVER_CUM[i + 1] - RIVER_CUM[i]) * (z - a[1])) / (b[1] - a[1]);
  }
  return 0;
}
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** Điểm trên sông: u mét dọc sông (như riverAt), w mét lệch ngang (dương là bờ tây, âm là bờ phía thành), như thuyền vượt sông. */
function riverPt(u, w, out) {
  const p = riverAt(u);
  out.x = p.x - p.tz * w; out.z = p.z + p.tx * w; out.tx = p.tx; out.tz = p.tz;
  return out;
}
const milT = new THREE.Matrix4(), milW = new THREE.Vector3(), milZ0 = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------- Bộ đội bơi qua sông (1972) ----------
/** Người bơi, gốc ở mặt nước, mặt hướng +z: đầu và mũ cối nhô lên, vai và ba lô ngập dưới nước, hai tay vung sải; một số giơ súng khỏi đầu. */
function swimGeo() {
  return {
    skin: new THREE.SphereGeometry(0.11, 8, 6).translate(0, 0.1, 0.12),
    hat: mergeGeos([
      new THREE.SphereGeometry(0.165, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1.12).translate(0, 0.15, 0.12),
      new THREE.CylinderGeometry(0.24, 0.24, 0.022, 12).scale(1, 1, 1.12).translate(0, 0.15, 0.12),
    ]),
    body: mergeGeos([box(0.42, 0.22, 0.5).translate(0, -0.14, -0.12), box(0.3, 0.2, 0.26).translate(0, -0.07, -0.42)]), // vai, ba lô nổi sau lưng
    arm: mergeGeos([box(0.09, 0.09, 0.6).translate(0, 0, 0.3), box(0.085, 0.05, 0.13).translate(0, 0, 0.66)]),        // tay áo, bàn tay; gốc ở vai
    rifle: mergeGeos([box(0.05, 0.08, 1.0), box(0.045, 0.17, 0.07).applyMatrix4(M4().makeRotationX(0.3)).translate(0, -0.11, 0.05)]),
  };
}
/** Bộ đội bơi từ bờ tây sang bờ phía thành theo từng tốp chừng bảy người, rải khắp đoạn sông MIL.swim; InstancedMesh theo từng bộ phận. */
function swimSquad(parent) {
  const geo = swimGeo(), n = WAR.swimmers, mat = (color, roughness) => new THREE.MeshStandardMaterial({ color, roughness });
  const make = (g, m, count) => { const me = new THREE.InstancedMesh(g, m, count); me.frustumCulled = false; parent.add(me); return me; };
  const S = {
    skin: make(geo.skin, mat(0xae7552, 0.6), n), hat: make(geo.hat, mat(0xb59a66, 0.85), n), body: make(geo.body, mat(0x4f5a3a, 0.5), n),
    arm: make(geo.arm, mat(0x5d6b47, 0.6), n * 2), rifle: make(geo.rifle, mat(0x4a2a1c, 0.6), n),
    u0: riverU(MIL.swim[0]), u1: riverU(MIL.swim[1]), groups: [], items: [],
  };
  const r = rng(19727), G = Math.ceil(n / 7);
  for (let k = 0; k < G; k++) S.groups.push({ u: lerp(S.u0, S.u1, (k + 0.1 + r() * 0.8) / G), w: lerp(82, -80, r()), v: 0.8 + r() * 0.4, x: 0, z: 0 });
  for (let i = 0; i < n; i++) S.items.push({ g: S.groups[i % G], du: (r() - 0.5) * 14, dw: (r() - 0.5) * 9, ph: r() * 6.283, rate: 2.4 + r() * 0.9, gun: r() < 0.4, sub: 0, dive: 0, x: 0, z: 0 });
  return S;
}
/** Cả tốp bơi ngang dòng, nước đẩy trôi nhẹ; từng người sải tay (vòng tay chếch ra ngoài), nổi dập dềnh, ngụp xuống khi bom nổ gần rồi trồi lên.
 *  Tốp tới bờ phía thành thì lên bờ (khuất dần), rồi xuống nước lại ở bờ tây, chỗ khác trên đoạn sông. */
function updateSwimmers(dt, time, live, all) {
  const S = mil.swim, cam = camera.position;
  for (const g of S.groups) {
    g.w -= g.v * dt; g.u += 0.15 * dt;
    if (g.w < -82) { g.w = 82; g.u = lerp(S.u0, S.u1, Math.random()); if (mil.follow?.k === g) mil.follow = null; }
    riverPt(g.u, g.w, milU); g.x = milU.x; g.z = milU.z;
  }
  S.items.forEach((s, i) => {
    const w = s.g.w + s.dw, p = riverPt(s.g.u + s.du, w, milU), fade = clamp((76 - w) / 3, 0, 1) * clamp((w + 74) / 4, 0, 1);
    s.dive -= dt;
    s.sub += ((s.dive > 0 ? 1 : 0) - s.sub) * Math.min(1, dt * 5);
    s.x = p.x; s.z = p.z;
    const yaw = Math.atan2(p.tz, -p.tx) + Math.sin(time * 0.7 + s.ph) * 0.08;
    milE.set(0, yaw, Math.sin(time * s.rate * 0.5 + s.ph) * 0.12, "YXZ"); milQ.setFromEuler(milE);
    milM.compose(milP.set(p.x, WATER_Y + Math.sin(time * 2.1 + s.ph) * 0.05 - s.sub * 1.5, p.z), milQ, milW.setScalar(Math.max(fade, 1e-4)));
    S.skin.setMatrixAt(i, milM); S.hat.setMatrixAt(i, milM); S.body.setMatrixAt(i, milM);
    for (let k = 0; k < 2; k++) {
      const hold = s.gun && k === 0, a = hold ? 5.06 + Math.sin(time * 1.3 + s.ph) * 0.06 : time * s.rate + s.ph + k * Math.PI; // tay trái giơ súng, hoặc sải
      milO.multiplyMatrices(milM, milR.makeTranslation(k ? 0.2 : -0.2, -0.02, 0));
      if (!hold) milO.multiply(milT.makeRotationZ(k ? -0.55 : 0.55));
      milO.multiply(milT.makeRotationX(a));
      S.arm.setMatrixAt(i * 2 + k, milO);
    }
    if (s.gun) { milO.multiplyMatrices(milM, milR.makeTranslation(-0.14, 0.64 + Math.sin(time * 1.3 + s.ph) * 0.04, 0.22)); S.rifle.setMatrixAt(i, milO); }
    else if (all) S.rifle.setMatrixAt(i, milZ0);
    // bọt nước quanh người bơi: nhìn xa vẫn thấy chấm trắng trên mặt sông (hạt sát mặt nước không có trọng lực, vì hạt có trọng lực dừng ở y = 0)
    if (live && fade > 0.5 && s.sub < 0.5 && Math.random() < dt * 2 && Math.hypot(cam.x - p.x, cam.z - p.z) < 420) {
      const side = (Math.random() - 0.5) * 0.7, fx0 = Math.sin(yaw), fz0 = Math.cos(yaw), ahead = Math.random() < 0.5 ? 0.6 : -0.5;
      smokeP.emit(p.x + fx0 * ahead + fz0 * side, WATER_Y + 0.12, p.z + fz0 * ahead - fx0 * side, (Math.random() - 0.5) * 0.5, 0.35 + Math.random() * 0.5, (Math.random() - 0.5) * 0.5, 0.7, 1.4, 1.2, 0.92, 0.94, 0.96, 0.6, 0.93, 0, 0);
    }
  });
  for (const me of [S.skin, S.hat, S.body, S.arm, S.rifle]) me.instanceMatrix.needsUpdate = true;
}

let mil = null;
function buildMilitary(L) {
  const bk = new Bucket(), g72 = eraGroups[1972], M = mats[1972];
  MIL.tanks.forEach((t) => tank(bk, t));
  const guns = MIL.guns.map((p) => {
    const ry = Math.atan2(p.x, p.z); // nòng chĩa ra ngoài thành
    sandbags(bk, p.x, p.z, 5.8, ry + Math.PI);
    ammo(bk, p.x, p.z, ry);
    return fieldGun(bk, p.x, p.z, ry, 0.3);
  });
  const aas = MIL.aa.map((p) => { sandbags(bk, p.x, p.z, 5.2, Math.atan2(-p.x, -p.z)); return aaGun(bk, p.x, p.z, g72, M.olive); });
  const mortars = MIL.mortars.map((p, i) => ({ ...mortar(bk, p.x, p.z, Math.atan2(p.x, p.z)), t: 1 + i * 1.3 }));
  const hmgs = MIL.hmg.map((p, i) => ({ ...hmg(bk, p.x, p.z, p.ry, 0.5), t: 0.5 + i * 0.6 }));
  wreckJet(bk, MIL.wreck);
  bk.meshes(M, g72);
  const tanks = tankColumn(g72, M);
  // máy bay phản lực: mỗi tốp hai chiếc bay trên một vòng tròn đi qua giữa thành, bổ nhào thấp nhất ngay trên thành
  const jets = [];
  for (let k = 0; k < WAR.strikes; k++) {
    const R = 640 + k * 45, phi = (k / WAR.strikes) * Math.PI * 2 + 0.3, dir = k % 2 ? -1 : 1, w = (dir * 115) / R;
    const cx = Math.cos(phi) * R, cz = Math.sin(phi) * R, a0 = phi + Math.PI, a = a0 + 1.1 + k * 1.3;
    jets.push({ cx, cz, R, w, dir, a0, a, lo: 75, hi: 320, armed: false });
    jets.push({ cx, cz, R: R + 26, w, dir, a0, a: a - dir * 0.05, lo: 88, hi: 335, armed: false });
  }
  // tốp máy bay ném bom xuống khúc sông bộ đội vượt qua: vòng bay đi qua giữa bến, lúc bổ nhào thì bay dọc theo sông
  const C = riverAt(riverU((MIL.swim[0] + MIL.swim[1]) / 2));
  for (let k = 0; k < WAR.riverJets; k++) {
    const R = 560 + k * 70, dir = k % 2 ? -1 : 1, side = k % 2 ? 1 : -1; // tâm vòng nằm ngang sông, bên phía thành hay bên bờ tây
    const cx = C.x - C.tz * R * side, cz = C.z + C.tx * R * side, a0 = Math.atan2(C.z - cz, C.x - cx), a = a0 + 2.2 + k * 1.7;
    jets.push({ cx, cz, R, w: (dir * 115) / R, dir, a0, a, lo: 60, hi: 300, armed: false, river: true });
    jets.push({ cx, cz, R: R + 24, w: (dir * 115) / R, dir, a0, a: a - dir * 0.05, lo: 72, hi: 315, armed: false, river: true });
  }
  const jetMesh = new THREE.InstancedMesh(jetGeo(), new THREE.MeshStandardMaterial({ color: 0x6d7266, roughness: 0.55, metalness: 0.35 }), jets.length);
  jetMesh.frustumCulled = false;
  g72.add(jetMesh);
  // trực thăng lượn quanh ngoài thành
  const helis = [];
  for (let k = 0; k < WAR.helis; k++) {
    const phi = 0.9 + k * (WAR.helis > 3 ? (Math.PI * 2) / WAR.helis + 0.35 : 2.1), D = 420 + (k % 3) * 45;
    helis.push({ cx: Math.cos(phi) * D, cz: Math.sin(phi) * D, R: 190 + (k % 3) * 35, h: 62 + (k % 4) * 14, dir: k % 2 ? 1 : -1, a: k * 2, t: 3 + k * 2.5, rot: k });
  }
  const heliBody = new THREE.InstancedMesh(heliGeo(), new THREE.MeshStandardMaterial({ color: 0x4f5536, roughness: 0.7, metalness: 0.2 }), helis.length);
  const heliRotor = new THREE.InstancedMesh(mergeGeos([box(13, 0.05, 0.42), box(0.42, 0.05, 13)]), new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.6 }), helis.length);
  for (const me of [heliBody, heliRotor]) { me.frustumCulled = false; g72.add(me); }
  // thuyền chở bộ đội vượt sông Thạch Hãn (1972), ghe có mui neo ven sông (hôm nay)
  const crossers = boatFleet("bo-doi", MIL.crossings.length, g72);
  crossers.items = MIL.crossings.map((z, i) => ({ u: riverU(z), off: i * 19, x: 0, z: 0, kick: 0 }));
  const swim = swimSquad(g72);
  const moored = boatFleet("ghe", 4, eraGroups.nay);
  moored.items = [[-250, -60, 0.15], [-20, 52, -0.2], [210, -62, 0.1], [330, 46, 2.9]].map(([z, w, r]) => {
    const p = riverAt(riverU(z));
    return { x: p.x - p.tz * w, z: p.z + p.tx * w, ry: Math.atan2(p.tx, p.tz) + r };
  });
  glowPoints(moored.items.map((b) => [b.x, WATER_Y + 1.1, b.z]), 1.8, (c) => c.setRGB(2.0, 1.1, 0.45), nightGroups.nay, 1.5, 0.3); // đèn trên ghe ban đêm
  mil = { guns, aas, mortars, hmgs, tanks, jets, jetMesh, helis, heliBody, heliRotor, crossers, swim, moored, nextGun: 2, nextB52: 25, nextRiver: 3, flak: [], pending: [] };
  updateMilitary(0, 0, true);
}

// ---------- Bắn, nổ năm 1972 ----------
/** Tiếng nổ nhẹ (đạn xe tăng, súng cối, rốc két): ít khói hơn explode() cho đỡ nặng máy. */
function blast(x, z, p = 0.6) {
  const d = camera.position.distanceTo(milV.set(x, 0, z));
  glowP.emit(x, 3, z, 0, 0, 0, 18 * p, 22, 0.22, 3, 2.1, 1.2, 1, 1, 0, 0);
  for (let i = 0; i < 5; i++) glowP.emit(x + (Math.random() - 0.5) * 4, 1.5, z + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 10, 6 + Math.random() * 10, (Math.random() - 0.5) * 10, 5 + Math.random() * 5, 6, 0.4 + Math.random() * 0.4, 2.2, 1.1, 0.35, 0.9, 0.93, 0, 0);
  for (let i = 0; i < 5; i++) smokeP.emit(x + (Math.random() - 0.5) * 6, 2, z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 4 + Math.random() * 8, (Math.random() - 0.5) * 6, 6 + Math.random() * 4, 4 + Math.random() * 3, 3 + Math.random() * 3, 0.18, 0.16, 0.14, 0.7, 0.96, 0, 1);
  for (let i = 0; i < 5; i++) smokeP.emit(x, 1.5, z, (Math.random() - 0.5) * 24, 10 + Math.random() * 16, (Math.random() - 0.5) * 24, 1.1, 0, 1.4, 0.1, 0.08, 0.06, 1, 0.995, 22, 0); // đất đá văng
  if (d < 900) { flashLight.position.set(x, 20, z); flashLight.intensity = Math.max(flashLight.intensity, 4500 * p); }
  if (d < 1600) sound.boom(d, p);
  if (d < 220) fx.shake = Math.min(1, fx.shake + (1 - d / 220) * 0.4 * p);
}
/** Bom, đạn rơi xuống sông: chớp lửa dưới nước, cột nước trắng vọt lên, bụi nước văng, vòng bọt loang;
 *  thuyền gần đó chòng chành mạnh, người bơi gần đó ngụp xuống rồi trồi lên. (Hạt có trọng lực dừng ở y = 0 nên cho sinh trên y = 0.) */
function splash(x, z, p = 0.8) {
  const d = camera.position.distanceTo(milV.set(x, WATER_Y, z));
  glowP.emit(x, WATER_Y + 1.1, z, 0, 0, 0, 6 * p, 8, 0.1, 2.6, 1.9, 1.2, 0.7, 1, 0, 0);
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * 6.283, r = Math.random() * 2.5 * p;
    smokeP.emit(x + Math.cos(a) * r, 0.2, z + Math.sin(a) * r, Math.cos(a) * 1.5, (20 + Math.random() * 24) * p, Math.sin(a) * 1.5, (2.5 + Math.random() * 2.5) * p, 4.5, 2 + Math.random() * 1.2, 0.86, 0.89, 0.91, 0.85, 0.985, 16, 0.3);
  }
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * 6.283, v = (5 + Math.random() * 11) * p;
    smokeP.emit(x, 0.3, z, Math.cos(a) * v, (8 + Math.random() * 16) * p, Math.sin(a) * v, 1.1, 1.4, 1.3, 0.9, 0.92, 0.94, 0.8, 0.99, 20, 0.2);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.283 + Math.random() * 0.3;
    smokeP.emit(x, WATER_Y + 0.3, z, Math.cos(a) * 6 * p, 0.2, Math.sin(a) * 6 * p, 2.5 * p, 4, 3.5, 0.9, 0.93, 0.94, 0.45, 0.975, 0, 0);
  }
  if (d < 900) { flashLight.position.set(x, 12, z); flashLight.intensity = Math.max(flashLight.intensity, 1800 * p); }
  if (d < 1600) sound.boom(d, p * 0.85);
  if (d < 200) fx.shake = Math.min(1, fx.shake + (1 - d / 200) * 0.3 * p);
  for (const b of mil.crossers.items) { const q = Math.hypot(b.x - x, b.z - z); if (q < 70) b.kick = Math.min(0.7, b.kick + (1 - q / 70) * 0.5 * p); }
  for (const s of mil.swim.items) if (Math.hypot(s.x - x, s.z - z) < 16) s.dive = 1.2 + Math.random() * 1.6;
}
/** Hẹn một tiếng nổ sau t giây: big là bom (explode), còn lại là blast; rơi xuống sông thì là splash. */
const pend = (t, x, z, p, big = false) => mil.pending.push({ t, x, z, p, big });
const randIn = (R) => [(Math.random() - 0.5) * 2 * R, (Math.random() - 0.5) * 2 * R]; // điểm ngẫu nhiên trong thành

/** Thẻ "Xe tăng": ba xe tăng trên đường vòng trước Cổng Tiền, hai xe đi trước đang chạy, xe sau đứng chờ.
 *  Ống kính bay tới; tới nơi thì xe sau nổ máy chạy theo, ống kính đi theo đoàn xe tới khi đóng thẻ hay bay đi chỗ khác. */
function tankColumnTour() {
  if (!mil) return false;
  const R = ROUTES[0], ring = mil.tanks.items.filter((k) => k.R === R), [px, pz] = MIL.column;
  if (ring.length < 3) return false;
  let u = 0, bd = Infinity; // chỗ trên đường vòng gần MIL.column nhất
  for (let i = 0; i < R.pts.length - 1; i++) {
    const [ax, az] = R.pts[i], [bx, bz] = R.pts[i + 1], t = clamp(((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1), 0, 1);
    const d = Math.hypot(ax + (bx - ax) * t - px, az + (bz - az) * t - pz);
    if (d < bd) { bd = d; u = R.cum[i] + t * (R.cum[i + 1] - R.cum[i]); }
  }
  const u0 = u - 30, [hero, lead1, lead2, ...rest] = ring;
  [[hero, 0, 5], [lead1, 20, 2.5], [lead2, 40, 4]].forEach(([k, du, t]) => { k.u = u0 + du; k.tur = 0; k.t = t; [k.tx, k.tz] = randIn(220); k.spd = k.v; k.hold = false; });
  hero.spd = 0; hero.hold = true; hero.lead = lead1; lead1.lead = lead2; lead2.lead = null;
  rest.forEach((k, j) => { k.u = u0 + 200 + ((R.len - 400) * (j + 0.5)) / rest.length; k.spd = k.v; k.hold = false; k.lead = null; }); // các xe khác dạt xa đoàn
  // ống kính ở sau và phía ngoài xe đứng chờ, nhìn dọc đường về phía hai xe đi trước
  routeAt(R, u0, milU); routeAt(R, u0 + 5, milU1); routeAt(R, u0 - 5, milU2);
  let dx = milU1.x - milU2.x, dz = milU1.z - milU2.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  let ox = dz, oz = -dx;
  if (ox * milU.x + oz * milU.z < 0) { ox = -ox; oz = -oz; }
  const cx = milU.x - dx * 20 + ox * 16, cz = milU.z - dz * 20 + oz * 16, tx = milU.x + dx * 20 - ox * 2, tz = milU.z + dz * 20 - oz * 2;
  hero.x = milU.x; hero.z = milU.z;
  flyTo([cx, groundH(cx, cz) + 9, cz], [tx, groundH(tx, tz) + 1.5, tz]);
  mil.follow = { k: hero, kind: "tank", started: false, x: hero.x, z: hero.z };
  return true;
}
/** Thẻ "Vượt sông Thạch Hãn": ống kính bay tới một tốp bộ đội vừa xuống nước ở bờ tây, đi theo tốp bơi sang bờ phía thành; bom rơi quanh. */
function swimTour() {
  if (!mil) return false;
  const S = mil.swim, uc = (S.u0 + S.u1) / 2, g = S.groups.reduce((a, b) => (Math.abs(b.u - uc) < Math.abs(a.u - uc) ? b : a));
  g.w = 60; riverPt(g.u, g.w, milU); g.x = milU.x; g.z = milU.z;
  for (const s of S.items) if (s.g === g) { s.dive = 0; s.sub = 0; }
  const nx = -milU.tz, nz = milU.tx; // hướng về bờ tây, sau lưng tốp bơi
  const cx = g.x + nx * 15 + milU.tx * 11, cz = g.z + nz * 15 + milU.tz * 11;
  flyTo([cx, WATER_Y + 6, cz], [g.x - nx * 10, WATER_Y, g.z - nz * 10]);
  mil.follow = { k: g, kind: "swim", started: false, x: g.x, z: g.z, bomb: 3 };
  return true;
}
/** Thẻ có "follow" (Xe tăng, Vượt sông): dựng cảnh, bay ống kính tới rồi đi theo; trả false thì openInfo bay tới camera của thẻ như thường. */
function milTour(kind) {
  if (kind === "doan-xe-tang") return tankColumnTour();
  if (kind === "to-boi") return swimTour();
  if (kind === "xung-phong") return assaultTour();
  return false;
}
/** Thẻ "Bộ đội xung phong": ống kính hạ xuống gần một tổ xung kích trong thành (squad.groups, tổ có leap), rồi đi theo tâm cả tổ
 *  lúc tổ vọt tiến, quỳ, nằm bắn rồi vọt tiếp. Không có tổ nào thì trả false để openInfo bay tới camera của thẻ. */
function assaultTour() {
  const Gs = (mil && squad?.groups || []).filter((G) => G.members?.length);
  if (!Gs.length) return false;
  const pool = Gs.some((G) => G.leap) ? Gs.filter((G) => G.leap) : Gs, center = (G, o) => {
    let x = 0, z = 0;
    for (const m of G.members) { x += m.x; z += m.z; }
    o.x = x / G.members.length; o.z = z / G.members.length;
    return o;
  };
  const G = pool.reduce((a, b) => (Math.hypot(center(b, milU1).x - 47, milU1.z - 209) < Math.hypot(center(a, milU2).x - 47, milU2.z - 209) ? b : a));
  const c = center(G, { x: 0, z: 0 });
  let fx = 0, fz = 0; // hướng tiến: từ đầu tới cuối đường chạy của từng người
  for (const m of G.members) { const P = m.as?.pts; if (P?.length > 1) { fx += P[P.length - 1][0] - P[0][0]; fz += P[P.length - 1][1] - P[0][1]; } }
  const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  if (Math.hypot(fx, fz) < 0.5) { fx = 0; fz = -1; }
  if (typeof G.t === "number") G.t = Math.min(G.t, 2); // tổ đang chờ thì sắp vọt lên
  const cx = c.x - fx * 15 + fz * 6, cz = c.z - fz * 15 - fx * 6, gy = ground72(c.x, c.z);
  flyTo([cx, ground72(cx, cz) + 7, cz], [c.x + fx * 8, gy + 1, c.z + fz * 8]);
  const k = { x: c.x, z: c.z };
  mil.follow = { k, kind: "squad", started: false, x: c.x, z: c.z, upd: (dt) => { center(G, milU1); const a = Math.min(1, dt * 2); k.x += (milU1.x - k.x) * a; k.z += (milU1.z - k.z) * a; } };
  return true;
}

function updateMilitary(dt, time, all = false) {
  if (!mil) return;
  if (all || eraGroups.nay.visible) {
    mil.moored.items.forEach((b, i) => placeBoat(mil.moored, i, b.x, WATER_Y - 0.3 + Math.sin(time * 1.2 + i * 1.7) * 0.05, b.z, b.ry, Math.sin(time * 0.9 + i) * 0.025, 0.25 + Math.sin(time * 0.5 + i) * 0.1));
    fleetDone(mil.moored);
  }
  if (!all && !eraGroups[1972].visible) {
    // rời năm 1972 thì thôi mọi tiếng nổ đang chờ và tốp máy bay ném bom (ngoài phim)
    mil.pending.length = 0; mil.flak.length = 0;
    if (mil.follow) { mil.follow.k.hold = false; mil.follow = null; }
    if (fx.planes && !film.on) { scene.remove(fx.planes.g); fx.planes = null; fx.carpet.length = 0; }
    return;
  }
  const live = !all && Boolean(glowP), cam = camera.position, busy = film.on ? 0.6 : 1;
  if (live) sound.setWar(busy);
  // máy bay phản lực: bay vòng, bổ nhào qua thành thì ném bom, bắn rốc két
  mil.jets.forEach((j, i) => {
    j.a += j.w * dt;
    const pos = (a) => milA.set(j.cx + Math.cos(a) * j.R, j.lo + (j.hi - j.lo) * (1 - Math.cos(a - j.a0)) / 2, j.cz + Math.sin(a) * j.R);
    milD.position.copy(pos(j.a));
    milD.lookAt(pos(j.a + j.dir * 0.02));
    milD.rotateZ(0.45 * j.dir);
    milD.scale.setScalar(JET_K); milD.updateMatrix();
    mil.jetMesh.setMatrixAt(i, milD.matrix);
    if (!live) return;
    const d = angDiff(j.a, j.a0) * j.dir, p = milD.position;
    if (Math.abs(d) > 0.6) j.armed = true;
    if (j.armed && d > -0.14 && d < 0) {
      j.armed = false;
      for (let b = 0; b < (j.river ? 3 : 2); b++) { // tốp ném xuống sông rải ba quả, lệch ngang để rơi khắp lòng sông
        const ang = j.a0 + j.dir * (j.river ? 0.02 + 0.06 * b : 0.03 + 0.07 * b), sc = j.river ? 70 : 0;
        const gx = j.cx + Math.cos(ang) * j.R + (Math.random() - 0.5) * sc, gz = j.cz + Math.sin(ang) * j.R + (Math.random() - 0.5) * sc;
        smokeP.emit(p.x, p.y - 1, p.z, (gx - p.x) / 1.6, 0, (gz - p.z) / 1.6, 1.2, 0, 1.5, 0.05, 0.05, 0.05, 1, 1, 60, 0); // quả bom rơi
        pend(1.3 + 0.35 * b, gx, gz, 0.9, true);
      }
      const [rx, rz] = [p.x + (Math.random() - 0.5) * 60 - Math.sin(j.a) * 40, p.z + (Math.random() - 0.5) * 60];
      glowP.emit(p.x, p.y - 1, p.z, (rx - p.x) / 0.8, -p.y / 0.8, (rz - p.z) / 0.8, 2.2, 0, 0.8, 2.6, 1.6, 0.7, 1, 1, 0, 0); // rốc két
      pend(0.8, rx, rz, 0.5);
      const dc = cam.distanceTo(p);
      if (dc < 900) sound.whoosh(dc);
    }
  });
  mil.jetMesh.instanceMatrix.needsUpdate = true;
  // trực thăng: lượn vòng, cánh quạt quay, thỉnh thoảng bắn rốc két vào thành
  mil.helis.forEach((h, i) => {
    h.a += (h.dir * 35 * dt) / h.R; h.rot += dt * 9;
    const x = h.cx + Math.cos(h.a) * h.R, z = h.cz + Math.sin(h.a) * h.R, y = h.h + Math.sin(time * 0.7 + i) * 4;
    milE.set(0.1, Math.atan2(-Math.sin(h.a) * h.dir, Math.cos(h.a) * h.dir), 0.2 * h.dir, "YXZ"); milQ.setFromEuler(milE);
    milM.compose(milP.set(x, y, z), milQ, milW.setScalar(HELI_K));
    mil.heliBody.setMatrixAt(i, milM);
    milO.multiplyMatrices(milM, milR.makeTranslation(0, 1.62, 0.2)).multiply(milR.makeRotationY(h.rot));
    mil.heliRotor.setMatrixAt(i, milO);
    if (!live) return;
    h.t -= dt;
    if (h.t <= 0) {
      h.t = 6 + Math.random() * 5;
      const [tx, tz] = randIn(250), T1 = Math.hypot(tx - x, tz - z, y) / 260;
      for (const o of [-1, 1]) glowP.emit(x + o * 1.2, y - 0.4, z, (tx - x) / T1, -y / T1, (tz - z) / T1, 2.2, 0, T1, 2.6, 1.6, 0.7, 1, 1, 0, 0);
      pend(T1, tx, tz, 0.55);
    }
  });
  mil.heliBody.instanceMatrix.needsUpdate = mil.heliRotor.instanceMatrix.needsUpdate = true;
  // xe tăng chạy vòng, bụi tung sau xe, tháp pháo quay về mục tiêu trong thành rồi nã đạn
  const TK = mil.tanks;
  TK.items.forEach((k, i) => {
    // xe đứng chờ (hold) thì dừng; xe trong đoàn (lead là xe phía trước) giữ cách xe trước chừng 20 m
    let go = k.hold ? 0 : k.v;
    if (!k.hold && k.lead) { const gap = (((k.lead.u - k.u) % k.R.len) + k.R.len) % k.R.len; if (gap < 300) go = clamp(k.v + (gap - 20) * 0.3, 0, k.v + 4); }
    k.spd += clamp(go - k.spd, -4 * dt, 2.5 * dt);
    k.u += k.spd * dt;
    routeAt(k.R, k.u, milU); routeAt(k.R, k.u + 5, milU1); routeAt(k.R, k.u - 5, milU2);
    const x = milU.x, z = milU.z, yaw = Math.atan2(milU1.x - milU2.x, milU1.z - milU2.z);
    k.x = x; k.z = z; k.yaw = yaw;
    if (all || (k.tx === 0 && k.tz === 0)) [k.tx, k.tz] = randIn(220);
    const want = angDiff(Math.atan2(k.tx - x, k.tz - z) - yaw, 0);
    k.tur += clamp(angDiff(want, k.tur), -dt * 0.7, dt * 0.7);
    milE.set(0, yaw, 0); milQ.setFromEuler(milE); milM.compose(milP.set(x, groundH(x, z), z), milQ, milW.setScalar(TANK_K));
    for (const me of TK.hull) me.setMatrixAt(i, milM);
    milO.multiplyMatrices(milM, TURRET_AT).multiply(milR.makeRotationY(k.tur));
    for (const me of TK.top) me.setMatrixAt(i, milO);
    if (!live) return;
    const dc = Math.hypot(cam.x - x, cam.z - z);
    k.dust -= dt;
    if (k.dust <= 0 && dc < 1500 && k.spd > 1) { k.dust = 0.3; smokeP.emit(x - Math.sin(yaw) * 3.6 * TANK_K, 0.7, z - Math.cos(yaw) * 3.6 * TANK_K, 0, 0.9, 0, 2.2, 3, 3, 0.3, 0.25, 0.19, 0.26, 0.98, 0, 0.6); }
    k.t -= dt;
    if (k.t <= 0 && Math.abs(angDiff(want, k.tur)) < 0.08) {
      const m = MUZZLE_TANK.clone().applyMatrix4(milO), fd = milV.set(Math.sin(yaw + k.tur), 0, Math.cos(yaw + k.tur));
      glowP.emit(m.x, m.y, m.z, fd.x * 20, 0, fd.z * 20, 5, 25, 0.15, 3, 2.2, 1.1, 1, 0.9, 0, 0);
      for (let s = 0; s < 6; s++) smokeP.emit(m.x + fd.x * s, m.y, m.z + fd.z * s, fd.x * 6 + (Math.random() - 0.5) * 2, 1 + Math.random(), fd.z * 6 + (Math.random() - 0.5) * 2, 2.2, 3, 2.5, 0.5, 0.48, 0.45, 0.5, 0.95, 0, 0.7);
      if (dc < 1600) sound.boom(dc, 0.35);
      pend(Math.hypot(k.tx - m.x, k.tz - m.z) / 700, k.tx, k.tz, 0.6);
      [k.tx, k.tz] = randIn(220); k.t = 6 + Math.random() * 6;
    } else if (k.t < -8) { [k.tx, k.tz] = randIn(220); k.t = 1; }
  });
  for (const me of [...TK.hull, ...TK.top]) me.instanceMatrix.needsUpdate = true;
  // thẻ "Xe tăng", "Vượt sông": ống kính tới nơi thì đi theo đoàn xe (xe sau nổ máy chạy theo hai xe đi trước) hay tốp bộ đội đang bơi (bom rơi quanh)
  const F = mil.follow;
  if (F && live) {
    if (film.on || state.walk || infoBox.hidden || (F.started && flight)) { F.k.hold = false; mil.follow = null; } // đóng thẻ, bay đi chỗ khác
    else if (!F.started) {
      if (!flight) {
        F.started = true; F.k.hold = false; F.x = F.k.x; F.z = F.k.z;
        const bx = F.k.x - Math.sin(F.k.yaw || 0) * 3.3, bz = F.k.z - Math.cos(F.k.yaw || 0) * 3.3;
        if (F.kind === "tank") for (let s = 0; s < 8; s++) smokeP.emit(bx, 1.5, bz, (Math.random() - 0.5) * 1.2, 1.2 + Math.random() * 1.5, (Math.random() - 0.5) * 1.2, 1, 2.4, 2.4, 0.12, 0.11, 0.1, 0.6, 0.96, 0, 0.6); // khói nổ máy
      }
    } else {
      F.upd?.(dt); // tổ xung kích: tâm cả tổ, làm mượt
      const dx = F.k.x - F.x, dz = F.k.z - F.z; // dời ống kính và tâm xoay cùng một đoạn: người xem vẫn kéo xoay, lăn chuột được
      camera.position.x += dx; camera.position.z += dz; controls.target.x += dx; controls.target.z += dz;
      F.x = F.k.x; F.z = F.k.z;
      if (F.kind === "swim" && (F.bomb -= dt) <= 0) { // bom rơi quanh tốp bơi: cột nước, người ở gần ngụp xuống rồi trồi lên
        F.bomb = 2.5 + Math.random() * 3;
        const a = Math.random() * 6.283, d = 18 + Math.random() * 30;
        pend(0, F.k.x + Math.cos(a) * d, F.k.z + Math.sin(a) * d, 0.8 + Math.random() * 0.3, true);
      }
    }
  }
  // thuyền vượt sông: sang bờ thành, quay đầu, trở lại
  const W = RIVER_HALF - 6, T0 = 96;
  mil.crossers.items.forEach((b, i) => {
    const f = (((time + b.off) % T0) + T0) % T0 / T0, p = riverAt(b.u);
    let w, h = Math.atan2(p.tz, -p.tx), moving = true;
    if (f < 0.42) w = lerp(W, -W, ease(f / 0.42));
    else if (f < 0.5) { w = -W; h += Math.PI * smooth(0.42, 0.5, f); moving = false; }
    else if (f < 0.92) { w = lerp(-W, W, ease((f - 0.5) / 0.42)); h += Math.PI; }
    else { w = W; h += Math.PI + Math.PI * smooth(0.92, 1, f); moving = false; }
    // chòng chành: sóng lắc ngang, chúi mũi, nhấp nhô; bom nổ gần (kick) thì lắc mạnh rồi dịu dần
    b.x = p.x - p.tz * w; b.z = p.z + p.tx * w; b.kick *= Math.exp(-dt * 0.8);
    const roll = Math.sin(time * 1.6 + i * 2) * 0.05 + Math.sin(time * 2.7 + i) * 0.025 + b.kick * Math.sin(time * 6.5 + i);
    const pitch = Math.sin(time * 1.2 + i * 1.7) * 0.035 + b.kick * 0.6 * Math.sin(time * 5.2 + i * 3);
    const heave = Math.sin(time * 1.4 + i) * 0.07 + b.kick * 0.35 * Math.sin(time * 4.3 + i);
    placeBoat(mil.crossers, i, b.x, WATER_Y - 0.3 + heave, b.z, h, roll, moving ? Math.sin(time * 2.4 + i) * 0.45 : 0.1, pitch);
  });
  fleetDone(mil.crossers);
  updateSwimmers(dt, time, live, all);
  if (!live) return;
  // pháo cao xạ quay theo máy bay gần nhất, bắn từng loạt đạn vạch đường, nổ khói đen trên trời
  for (const g of mil.aas) {
    let best = null, bd = Infinity;
    for (let i = 0; i < mil.jets.length; i++) {
      mil.jetMesh.getMatrixAt(i, milM); milA.setFromMatrixPosition(milM);
      const d = milA.distanceTo(g.base);
      if (d < bd) { bd = d; best = milB.copy(milA); }
    }
    const dx = best.x - g.base.x, dy = best.y - g.base.y, dz = best.z - g.base.z, k = Math.min(1, dt * 2.5);
    g.yaw.rotation.y += angDiff(Math.atan2(dx, dz), g.yaw.rotation.y) * k;
    g.pitch.rotation.x += (Math.max(-1.45, -Math.atan2(dy, Math.hypot(dx, dz))) - g.pitch.rotation.x) * k;
    g.t -= dt;
    if (g.t > 0) continue;
    if (g.left > 0) {
      g.left--; g.t = 0.17; g.side = -g.side;
      if (bd > 1900) continue;
      g.yaw.updateMatrixWorld(true);
      const mz = g.pitch.localToWorld(milB.set(g.side, 0.02, 4.2)), d = milC.set(0, 0, 1).transformDirection(g.pitch.matrixWorld);
      d.x += (Math.random() - 0.5) * 0.04; d.y += (Math.random() - 0.5) * 0.04; d.z += (Math.random() - 0.5) * 0.04; d.normalize();
      glowP.emit(mz.x, mz.y, mz.z, 0, 0, 0, 3.2, 0, 0.07, 3, 2, 1, 1, 1, 0, 0);
      glowP.emit(mz.x, mz.y, mz.z, d.x * 650, d.y * 650, d.z * 650, 2.4, 0, 1.6, 2.4, 1.3, 0.45, 1, 1, 0, 0);
      const ft = 1.45 + Math.random() * 0.2;
      mil.flak.push({ t: ft, x: mz.x + d.x * 650 * ft, y: mz.y + d.y * 650 * ft, z: mz.z + d.z * 650 * ft });
    } else {
      g.left = 4 + Math.floor(Math.random() * 5); g.t = 1.2 + Math.random() * 2.5;
      const dc = cam.distanceTo(g.base);
      if (bd < 1900 && dc < 1400) sound.gun(dc, g.left, 0.17, 2.2, g.t);
    }
  }
  for (const f of mil.flak) {
    f.t -= dt;
    if (f.t > 0) continue;
    glowP.emit(f.x, f.y, f.z, 0, 0, 0, 9, 12, 0.14, 3, 1.8, 0.8, 1, 1, 0, 0);
    smokeP.emit(f.x, f.y, f.z, 0, 0, 0, 9, 5, 5, 0.12, 0.11, 0.1, 0.85, 1, 0, 0.6);
  }
  mil.flak = mil.flak.filter((f) => f.t > 0);
  // súng máy phòng không: từng loạt ngắn đạn vạch đường lên trời
  for (const h of mil.hmgs) {
    h.t -= dt;
    if (h.t > 0) continue;
    if (h.left > 0) {
      h.left--; h.t = 0.08;
      const m = h.muzzle, d = h.dir;
      glowP.emit(m.x, m.y, m.z, 0, 0, 0, 1.6, 0, 0.05, 3, 2.3, 1.1, 1, 1, 0, 0);
      glowP.emit(m.x, m.y, m.z, (d.x + (Math.random() - 0.5) * 0.06) * 520, (d.y + (Math.random() - 0.5) * 0.06) * 520, (d.z + (Math.random() - 0.5) * 0.06) * 520, 1.3, 0, 1.3, 2.4, 1.4, 0.5, 1, 1, 0, 0);
    } else {
      h.left = 6 + Math.floor(Math.random() * 5); h.t = (1.5 + Math.random() * 3) / busy;
      const dc = cam.distanceTo(h.muzzle);
      if (dc < 900) sound.gun(dc, h.left, 0.08, 1.4, h.t);
    }
  }
  // súng cối: phụt khói lên, mấy giây sau đạn rơi ngoài thành
  for (const mo of mil.mortars) {
    mo.t -= dt;
    if (mo.t > 0) continue;
    mo.t = (4 + Math.random() * 5) / busy;
    const m = mo.muzzle;
    glowP.emit(m.x, m.y, m.z, 0, 3, 0, 1.2, 4, 0.08, 3, 2.1, 1, 1, 0.9, 0, 0);
    for (let s = 0; s < 4; s++) smokeP.emit(m.x, m.y + 0.3, m.z, (Math.random() - 0.5) * 1.5, 3 + Math.random() * 3, (Math.random() - 0.5) * 1.5, 1.4, 2.5, 2.5, 0.6, 0.58, 0.55, 0.45, 0.96, 0, 0.6);
    const dc = cam.distanceTo(m);
    if (dc < 700) sound.boom(dc, 0.15);
    const a = mo.ry + (Math.random() - 0.5) * 0.9, D = 380 + Math.random() * 360;
    pend(5 + Math.random() * 2, Math.sin(a) * D, Math.cos(a) * D, 0.5);
  }
  // pháo mặt đất: cứ chừng một hai giây một khẩu nhả đạn ra phía ngoài thành
  mil.nextGun -= dt;
  if (mil.nextGun <= 0) {
    mil.nextGun = ((WAR.gunGap + Math.random() * 1.8) * Math.sqrt(6 / mil.guns.length)) / busy; // nhiều ụ thì bắn dày hơn
    const { muzzle: m, dir: d } = mil.guns[Math.floor(Math.random() * mil.guns.length)];
    glowP.emit(m.x, m.y, m.z, d.x * 30, d.y * 30, d.z * 30, 7, 30, 0.16, 3, 2.2, 1.1, 1, 0.9, 0, 0);
    for (let i = 0; i < 10; i++) {
      const v = 8 + Math.random() * 10;
      smokeP.emit(m.x + d.x * i * 0.6, m.y + d.y * i * 0.6, m.z + d.z * i * 0.6, d.x * v + (Math.random() - 0.5) * 3, d.y * v + Math.random() * 2, d.z * v + (Math.random() - 0.5) * 3, 2.5, 3.5, 3 + Math.random() * 2, 0.55, 0.53, 0.5, 0.55, 0.95, 0, 0.7);
    }
    flashLight.position.set(m.x, m.y + 4, m.z); flashLight.intensity = Math.max(flashLight.intensity, 2600);
    const dist = cam.distanceTo(m), hl = Math.hypot(d.x, d.z) || 1, D = 650 + Math.random() * 300;
    sound.boom(dist, 0.45);
    if (dist < 120) fx.shake = Math.min(1.2, fx.shake + 0.25);
    pend(4, m.x + (d.x / hl) * D, m.z + (d.z / hl) * D, 0.7);
  }
  // bom, đạn pháo rơi dày xuống khúc sông bộ đội đang vượt
  mil.nextRiver -= dt;
  if (mil.nextRiver <= 0) {
    mil.nextRiver = (WAR.riverGap + Math.random() * 2) / busy;
    riverPt(lerp(mil.swim.u0, mil.swim.u1, Math.random()), (Math.random() - 0.5) * 140, milU);
    pend(0, milU.x, milU.z, 0.6 + Math.random() * 0.5);
  }
  // tiếng nổ đã hẹn (bom, đạn pháo, rốc két): ống kính rung nhẹ hơn explode() để còn nhìn được; rơi xuống sông thì thành cột nước
  for (const e of mil.pending) {
    e.t -= dt;
    if (e.t > 0) continue;
    if (riverDist(e.x, e.z) < RIVER_HALF - 4) splash(e.x, e.z, e.big ? 1 : e.p);
    else if (e.big) {
      const s0 = fx.shake;
      explode(e.x, e.z, e.p, cam.distanceTo(milV.set(e.x, 0, e.z)) > 1600);
      fx.shake = s0 + (fx.shake - s0) * 0.35;
    } else blast(e.x, e.z, e.p);
  }
  mil.pending = mil.pending.filter((e) => e.t > 0);
  // thỉnh thoảng một tốp máy bay ném bom lớn bay qua rải thảm (ngoài phim; trong phim do chương "b52" gọi)
  if (!film.on) {
    mil.nextB52 -= dt;
    if (mil.nextB52 <= 0 && !fx.planes) { startPlanes(); mil.nextB52 = 55 + Math.random() * 30; }
  }
}

// ---------- Bầu trời, ánh sáng ngày, chiều, đêm ----------
const skyMat = new THREE.ShaderMaterial({
  uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() }, glow: { value: 1 }, fogCol: { value: new THREE.Color() }, fogMix: { value: 1 }, flash: { value: 0 } },
  vertexShader: "varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }",
  fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; uniform float glow; uniform vec3 fogCol; uniform float fogMix; uniform float flash; varying vec3 vDir;
    void main(){ vec3 d = normalize(vDir); float h = d.y;
      vec3 col = mix(horizon, top, pow(smoothstep(0.0, 1.0, max(h, 0.0)), 0.55));
      col = mix(col, bottom, smoothstep(0.0, -0.25, h));
      col = mix(col, fogCol, fogMix * (1.0 - smoothstep(-0.03, 0.16, h))); // chân trời cùng màu sương: vật ở xa tan vào trời
      float s = max(dot(d, normalize(sunDir)), 0.0);
      col += sunColor * (pow(s, 900.0) * 6.0 + pow(s, 10.0) * 0.28 * glow + pow(s, 3.0) * 0.08 * glow);
      col += vec3(0.55, 0.64, 0.95) * flash * (0.3 + 0.7 * smoothstep(-0.05, 0.6, h)); // chớp sáng trên mây khi có sấm (chỉ lúc mưa)
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  side: THREE.BackSide, depthWrite: false, fog: false,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), skyMat);
sky.renderOrder = -10; sky.frustumCulled = false;
scene.add(sky);
const stars = (() => {
  const r = rng(4), n = 1400, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, y = 0.08 + r() * 0.92, rr = Math.sqrt(1 - y * y);
    p.set([Math.cos(a) * rr * 8500, y * 8500, Math.sin(a) * rr * 8500], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const s = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe6ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
  s.frustumCulled = false; s.visible = false;
  return s;
})();
scene.add(stars);

const PRESETS = {
  ngay: { elev: 48, az: 140, sun: 0xfff1d6, sunI: 3.1, sky: [0x3f7fd0, 0xbcd4ea, 0x7c8c6c], hemi: [0xbfd9ff, 0x5b6b3e, 0.65], fog: [0xc3d3e0, 1200, 9000], exp: 1, env: 0.85, glow: 1, water: 0x4a675f, far: 0x5a7f3c, hill: 0x46644e },
  khoi: { elev: 34, az: 150, sun: 0xffcf9a, sunI: 1.9, sky: [0x78838d, 0xc6a585, 0x5a4a3c], hemi: [0xb8a68f, 0x4a3b2e, 0.6], fog: [0xa18c78, 340, 3400], exp: 1.02, env: 0.6, glow: 1.6, water: 0x3b4237, far: 0x5c4c3c, hill: 0x6b5a48 },
  chieu: { elev: 5, az: 255, sun: 0xff8448, sunI: 2.6, sky: [0x26345e, 0xff9554, 0x3a2a2a], hemi: [0x6a5a8a, 0x3a2a22, 0.5], fog: [0x8c5f4c, 300, 2800], exp: 0.95, env: 0.5, glow: 2.4, water: 0x2e3135, far: 0x3e3329, hill: 0x4a3330 },
  dem: { elev: 38, az: 120, sun: 0xa3bcff, sunI: 0.6, sky: [0x040917, 0x1c2d52, 0x05070a], hemi: [0x2c4278, 0x10141c, 0.6], fog: [0x0e1830, 600, 5200], exp: 1.3, env: 0.45, glow: 0.25, water: 0x1a2a3a, far: 0x1a2416, hill: 0x070b16 },
};
const envCache = new Map();
let pmrem, envScene;
function envFor(key) {
  if (envCache.has(key)) return envCache.get(key);
  pmrem ??= new THREE.PMREMGenerator(renderer);
  if (!envScene) { envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat)); }
  const flash0 = skyMat.uniforms.flash.value;
  skyMat.uniforms.fogMix.value = 0; // ánh sáng phản chiếu lấy màu trời và đất thật, không lấy màu sương
  skyMat.uniforms.flash.value = 0;
  const t = pmrem.fromScene(envScene, 0.04, 1, 500).texture;
  skyMat.uniforms.fogMix.value = 1;
  skyMat.uniforms.flash.value = flash0;
  envCache.set(key, t);
  return t;
}
// Trời mưa: cùng bốn lúc trong ngày nhưng nắng tắt, trời xám, sương dày. Hệ số theo từng lúc để chiều vẫn tối hơn ngày, đêm vẫn tối nhất.
const RAIN_LOOK = {
  ngay: { sun: 0.3, hemi: 1.25, near: 0.35, far: 0.36, dark: 0.84, env: 0.8 },
  khoi: { sun: 0.4, hemi: 1.35, near: 0.55, far: 0.55, dark: 0.88, env: 0.85 },
  chieu: { sun: 0.4, hemi: 1.7, near: 0.65, far: 0.65, dark: 0.85, env: 1 },
  dem: { sun: 1, hemi: 1.5, near: 0.7, far: 0.7, dark: 1.5, env: 1.1 },
};
/** Màu hex nhạt bớt sắc (t = mức xám đi) rồi tối đi (dark); tính trên màu tuyến tính nên pha trộn đúng. */
function grayHex(hex, dark = 1, t = 0.8) {
  const c = new THREE.Color(hex), l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  return c.lerp(new THREE.Color(l * 0.96, l, l * 1.06), t).multiplyScalar(dark).getHex();
}
function rainyPreset(P, key) {
  const R = RAIN_LOOK[key];
  return {
    ...P,
    sun: grayHex(P.sun, 1, 0.75), sunI: P.sunI * R.sun,
    sky: [grayHex(P.sky[0], R.dark * 0.95), grayHex(P.sky[1], R.dark), grayHex(P.sky[2], R.dark)],
    hemi: [grayHex(P.hemi[0], 1, 0.6), grayHex(P.hemi[1], 1, 0.5), P.hemi[2] * R.hemi],
    fog: [grayHex(P.fog[0], R.dark, 0.75), P.fog[1] * R.near, P.fog[2] * R.far],
    glow: P.glow * 0.05, env: P.env * R.env,
    water: grayHex(P.water, 0.8, 0.4), far: grayHex(P.far, 0.78, 0.4), hill: grayHex(P.hill, 0.9, 0.5),
  };
}
/** Màu của vật ngoài bảng PRESETS (mặt hào, nền xa) khi trời mưa: xám và tối đi. */
const wetHex = (hex) => (state.rain ? grayHex(hex, 0.78, 0.35) : hex);
let preset = null;
const sunDir = new THREE.Vector3();
function applyPreset(key) {
  const P = state.rain ? rainyPreset(PRESETS[key], key) : PRESETS[key];
  preset = { key, ...P };
  const el = THREE.MathUtils.degToRad(P.elev), az = THREE.MathUtils.degToRad(P.az);
  sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  skyMat.uniforms.top.value.setHex(P.sky[0]); skyMat.uniforms.horizon.value.setHex(P.sky[1]); skyMat.uniforms.bottom.value.setHex(P.sky[2]);
  skyMat.uniforms.sunDir.value.copy(sunDir); skyMat.uniforms.sunColor.value.setHex(P.sun); skyMat.uniforms.glow.value = P.glow;
  skyMat.uniforms.fogCol.value.setHex(P.fog[0]);
  sun.color.setHex(P.sun); sun.intensity = P.sunI;
  hemi.color.setHex(P.hemi[0]); hemi.groundColor.setHex(P.hemi[1]); hemi.intensity = P.hemi[2];
  scene.fog = new THREE.Fog(P.fog[0], P.fog[1], P.fog[2]);
  renderer.toneMappingExposure = P.exp;
  flashLight.distance = key === "dem" ? 420 : 700; // ban đêm ánh chớp của bom chỉ soi quanh chỗ nổ, không sáng bừng cả vùng
  scene.environment = envFor(state.rain ? `${key}-mua` : key); // ánh sáng phản chiếu lấy từ trời mưa xám, không phải trời xanh có nắng
  scene.environmentIntensity = P.env;
  if (waterMat) waterMat.color.setHex(state.era === "1972" ? wetHex(0x3b4237) : P.water);
  if (moatMat) moatMat.color.setHex(wetHex(key === "dem" ? 0x1a2624 : key === "chieu" ? 0x3e4030 : 0x566040)); // mặt hào hôm nay: nước nâu ngả rêu, tối hơn bãi cỏ
  if (farMat) farMat.color.setHex(state.era === "1972" && key !== "dem" ? wetHex(0x5c4c3c) : state.era === "nguyen" && key === "ngay" ? wetHex(0x7aa04a) : P.far);
  if (hillMat) hillMat.color.setHex(P.hill);
  stars.visible = key === "dem" && !state.rain; // mưa thì mây che kín sao
  for (const m of pointMats) { m.uniforms.fogColor.value.copy(scene.fog.color); m.uniforms.fogNear.value = P.fog[1]; m.uniforms.fogFar.value = P.fog[2]; }
}

// ---------- Hạt: khói, lửa, chớp nổ, hoa đăng ----------
const pointMats = [];
function pointsMat(map, additive) {
  const m = new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, scale: { value: 600 }, viewH: { value: 800 }, fogColor: { value: new THREE.Color() }, fogNear: { value: 300 }, fogFar: { value: 4000 }, time: { value: 0 }, bias: { value: 0 }, lift: { value: 0 } },
    // bias: đẩy độ sâu của đốm sáng về phía ống kính (mét). lift: dời đốm lên (dương) hay xuống (âm) theo phần cỡ đốm trên màn hình,
    // để đốm đặt trên mặt nước hay mặt đất không bị chính mặt ấy cắt mất nửa dưới khi nhìn xiên.
    vertexShader: `attribute float size; attribute vec4 tint; uniform float scale; uniform float viewH; uniform float fogNear; uniform float fogFar; uniform float bias; uniform float lift; varying vec4 vTint; varying float vFog;
      void main(){ vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = max(size * scale / -mv.z, 0.0); gl_Position = projectionMatrix * mv; vFog = smoothstep(fogNear, fogFar, -mv.z);
        if (bias > 0.0) { vec4 pb = projectionMatrix * vec4(mv.xy, min(mv.z + bias, mv.z * 0.5), 1.0); gl_Position.z = pb.z / pb.w * gl_Position.w; }
        gl_Position.y += lift * gl_PointSize * 2.0 / viewH * gl_Position.w; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 fogColor; varying vec4 vTint; varying float vFog;
      void main(){ vec4 t = texture2D(map, gl_PointCoord); float a = vTint.a * t.a; if (a < 0.004) discard;
        ${additive ? "gl_FragColor = vec4(vTint.rgb * t.rgb * a * (1.0 - vFog), 1.0);" : "gl_FragColor = vec4(mix(vTint.rgb * t.rgb, fogColor, vFog), a);"}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  pointMats.push(m);
  return m;
}
class Particles {
  constructor(max, map, additive) {
    this.max = max; this.i = 0; this.any = false;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.grow = new Float32Array(max); this.tint = new Float32Array(max * 4);
    this.alpha = new Float32Array(max); this.life = new Float32Array(max); this.span = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.wind = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("tint", new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    this.mat = pointsMat(map, additive);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = additive ? 4 : 3;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, size, grow, life, r, g, b, a, drag = 0.985, grav = 0, wind = 1) {
    const i = this.i; this.i = (i + 1) % this.max; const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.size[i] = size; this.grow[i] = grow; this.life[i] = this.span[i] = life; this.alpha[i] = a;
    this.tint[i * 4] = r; this.tint[i * 4 + 1] = g; this.tint[i * 4 + 2] = b; this.tint[i * 4 + 3] = 0;
    this.drag[i] = drag; this.grav[i] = grav; this.wind[i] = wind; this.any = true;
  }
  clear() { this.life.fill(0); this.tint.fill(0); this.size.fill(0); this.any = true; }
  update(dt) {
    if (!this.any) return;
    let alive = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      const l = (this.life[i] -= dt);
      if (l <= 0) { this.tint[i * 4 + 3] = 0; this.size[i] = 0; continue; }
      alive = true;
      const k = i * 3, d = Math.pow(this.drag[i], dt * 60);
      this.vel[k] *= d; this.vel[k + 1] = this.vel[k + 1] * d - this.grav[i] * dt; this.vel[k + 2] *= d;
      this.pos[k] += (this.vel[k] + WIND.x * this.wind[i]) * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += (this.vel[k + 2] + WIND.z * this.wind[i]) * dt;
      if (this.grav[i] && this.pos[k + 1] < 0) { this.pos[k + 1] = 0; this.vel[k] = this.vel[k + 1] = this.vel[k + 2] = 0; }
      this.size[i] += this.grow[i] * dt;
      const t = 1 - l / this.span[i];
      this.tint[i * 4 + 3] = this.alpha[i] * Math.min(1, t * 10) * Math.pow(1 - t, 1.3);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.size.needsUpdate = a.tint.needsUpdate = true;
    this.any = alive;
  }
}
let smokeP, glowP;
/** Đốm sáng đứng yên hoặc trôi (nến, đèn phố, hoa đăng): nhấp nháy bằng thời gian trong shader. */
function glowPoints(list, size, colorFn, parent, bias = 1.5, lift = 0) {
  const n = list.length, pos = new Float32Array(n * 3), sz = new Float32Array(n), tint = new Float32Array(n * 4), c = new THREE.Color();
  list.forEach((p, i) => { pos.set(p, i * 3); sz[i] = size * (0.7 + ((i * 7919) % 100) / 160); colorFn(c, i); tint.set([c.r, c.g, c.b, 1], i * 4); });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("size", new THREE.BufferAttribute(sz, 1));
  g.setAttribute("tint", new THREE.BufferAttribute(tint, 4));
  const pts = new THREE.Points(g, pointsMat(TX.glow, true));
  pts.material.uniforms.bias.value = bias + size * 0.5;
  pts.material.uniforms.lift.value = lift;
  pts.frustumCulled = false; pts.renderOrder = 5;
  parent.add(pts);
  return pts;
}

// ---------- Âm thanh: tiếng nền, tiếng nổ, nhạc phim tổng hợp bằng Web Audio (không tải tệp) ----------
const sound = (() => {
  let ctx = null, master, music, amb, sfx, verb, noiseBuf, on = true, beds = [], timers = [], pads = null, war = 1, raining = false, rainBus = null;
  const now = () => ctx.currentTime;
  function start() {
    if (ctx) { ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = on ? 0.9 : 0;
    const comp = ctx.createDynamicsCompressor(); // nhiều tiếng nổ cùng lúc không bị rè
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25;
    master.connect(comp); comp.connect(ctx.destination);
    verb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    verb.buffer = ir; const vg = ctx.createGain(); vg.gain.value = 0.35; verb.connect(vg); vg.connect(master);
    music = ctx.createGain(); music.gain.value = 0; music.connect(master); music.connect(verb);
    amb = ctx.createGain(); amb.gain.value = 0.9; amb.connect(master);
    sfx = ctx.createGain(); sfx.gain.value = 0.9; sfx.connect(master); sfx.connect(verb);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.5 + last * 3; }
    if (raining) rain(true); // bật mưa trước khi người xem chạm vào trang lần đầu: giờ mới có âm thanh để phát
  }
  const noiseSrc = (loop = true) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = loop; return s; };
  function stopBeds() { beds.forEach((b) => { try { b.g.gain.setTargetAtTime(0, now(), 0.5); setTimeout(() => b.nodes.forEach((n) => n.stop?.()), 2500); } catch { /* đã dừng */ } }); beds = []; timers.forEach(clearInterval); timers = []; }
  function bed(freq, type, gain, q = 0.7) {
    const s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(amb); s.start(); g.gain.setTargetAtTime(gain, now(), 1.2);
    beds.push({ g, nodes: [s] });
    return g;
  }
  function chirp() {
    if (!ctx || !on || raining) return; // trời mưa thì chim im
    const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null, t = now(), f = 2600 + Math.random() * 2600;
    o.type = "sine"; o.frequency.setValueAtTime(f, t);
    for (let i = 0; i < 3; i++) { o.frequency.linearRampToValueAtTime(f * (1.25 + Math.random() * 0.3), t + 0.04 + i * 0.09); o.frequency.linearRampToValueAtTime(f, t + 0.08 + i * 0.09); }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.018 + Math.random() * 0.02, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    o.connect(g); if (p) { p.pan.value = Math.random() * 2 - 1; g.connect(p); p.connect(amb); } else g.connect(amb);
    o.start(t); o.stop(t + 0.4);
  }
  function crickets() {
    if (!ctx || !on || raining) return;
    const t = now();
    for (let k = 0; k < 3; k++) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 4300 + Math.random() * 500;
      g.gain.setValueAtTime(0, t + k * 0.11); g.gain.linearRampToValueAtTime(0.006, t + k * 0.11 + 0.02); g.gain.linearRampToValueAtTime(0, t + k * 0.11 + 0.07);
      o.connect(g); g.connect(amb); o.start(t + k * 0.11); o.stop(t + k * 0.11 + 0.1);
    }
  }
  function crackle() {
    if (!ctx || !on) return;
    const n = 5 + Math.floor(Math.random() * 9), pan = Math.random() * 2 - 1, base = now();
    for (let i = 0; i < n; i++) {
      const s = noiseSrc(false), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = base + i * (0.07 + Math.random() * 0.06);
      f.type = "bandpass"; f.frequency.value = 900 + Math.random() * 700; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      s.connect(f); f.connect(g);
      if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(sfx); } else g.connect(sfx);
      s.start(t, Math.random()); s.stop(t + 0.08);
    }
  }
  /** Tiếng mưa: ba lớp nhiễu lọc (rì rào cao, lộp độp giữa, ù trầm), lúc dày lúc thưa. Bật khi chưa có âm thanh thì chờ start(). */
  function rain(v) {
    raining = v;
    if (!ctx) return;
    if (v) {
      if (!rainBus) {
        const out = ctx.createGain(); out.gain.value = 0; out.connect(amb);
        const layer = (type, freq, q, gain) => {
          const s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain();
          f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain;
          s.connect(f); f.connect(g); g.connect(out); s.start(0, Math.random() * 1.5);
          return { s, g };
        };
        const hiss = layer("bandpass", 6200, 0.4, 0.4), patter = layer("bandpass", 2200, 0.7, 0.5), roar = layer("lowpass", 420, 0.5, 0.45);
        const tick = setInterval(() => { // cơn mưa lúc nặng hạt, lúc thưa hạt
          const k = 0.75 + Math.random() * 0.5;
          patter.g.gain.setTargetAtTime(0.5 * k, now(), 1.4); hiss.g.gain.setTargetAtTime(0.4 * (1.75 - k * 0.75), now(), 1.4);
        }, 1500);
        rainBus = { out, nodes: [hiss.s, patter.s, roar.s], tick };
      }
      rainBus.out.gain.setTargetAtTime(0.18, now(), 1.4); // mưa dày dần (khoảng -29 dBFS, nhỏ hơn lời thuyết minh chừng 12 dB)
    } else if (rainBus) {
      const b = rainBus; rainBus = null;
      clearInterval(b.tick);
      b.out.gain.setTargetAtTime(0, now(), 0.3);
      setTimeout(() => { b.nodes.forEach((n) => { try { n.stop(); } catch { /* đã dừng */ } }); b.out.disconnect(); }, 2500);
    }
  }
  /** Sấm: vài đợt ù trầm nối nhau, tới sau tia chớp delay giây (sấm xa thì muộn và nhỏ). */
  function thunder(delay = 1.5, power = 1) {
    if (!ctx || !on) return;
    const t0 = now() + delay;
    for (let k = 0; k < 4; k++) {
      const t = t0 + k * (0.4 + Math.random() * 0.6), s = noiseSrc(false), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = "lowpass"; f.frequency.setValueAtTime(240 + Math.random() * 160, t); f.frequency.exponentialRampToValueAtTime(48, t + 2.8);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, (0.27 - k * 0.05) * power), t + 0.15 + Math.random() * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4 + Math.random() * 1.6);
      s.connect(f); f.connect(g); g.connect(sfx); s.start(t, Math.random() * 1.5); s.stop(t + 4.4);
    }
  }
  function scene({ era, time }) {
    if (!ctx) return;
    stopBeds();
    if (era === "1972") {
      const g = bed(130, "lowpass", 0.22);
      timers.push(setInterval(() => g.gain.setTargetAtTime(0.12 + Math.random() * 0.2, now(), 0.8), 1800));
      timers.push(setInterval(() => { if (Math.random() < 0.9 * war) crackle(); }, 1100)); // súng nổ liên tục khắp thành
    } else if (time === "dem") {
      bed(650, "bandpass", 0.035, 0.6);
      timers.push(setInterval(crickets, 900));
    } else {
      bed(420, "lowpass", 0.045);
      timers.push(setInterval(() => { if (Math.random() < 0.7) chirp(); }, era === "nguyen" ? 1100 : 1500));
    }
  }
  function boom(dist, power = 1) {
    if (!ctx || !on) return;
    const t = now() + Math.min(dist / 343, 3.5), v = clamp(power * 260 / (dist + 120), 0.02, 1);
    const s = noiseSrc(false), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = "lowpass"; f.frequency.setValueAtTime(1400 * clamp(300 / (dist + 50), 0.25, 1), t); f.frequency.exponentialRampToValueAtTime(90, t + 1.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4 + power);
    s.connect(f); f.connect(g); g.connect(sfx); s.start(t, Math.random()); s.stop(t + 3.6 + power);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.8);
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(v * 0.9, t + 0.02); og.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(og); og.connect(sfx); o.start(t); o.stop(t + 1.2);
  }
  /** Tiếng súng: n phát cách nhau gap giây, bắt đầu sau delay giây; xa thì nhỏ, trầm và đến muộn hơn. */
  function gun(dist, n = 1, gap = 0.1, power = 1, delay = 0) {
    if (!ctx || !on) return;
    const base = now() + delay + Math.min(dist / 343, 2.5), v = Math.max(0.0002, clamp((power * 34) / (dist + 40), 0.004, 0.2) * war);
    const cut = 6000 * clamp(160 / (dist + 60), 0.12, 1), tail = 0.08 + dist / 5000;
    for (let i = 0; i < Math.min(n, 12); i++) {
      const t = base + i * gap * (0.85 + Math.random() * 0.3), s = noiseSrc(false), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = "lowpass"; f.frequency.value = cut;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + tail);
      s.connect(f); f.connect(g); g.connect(sfx); s.start(t, Math.random() * 1.5); s.stop(t + tail + 0.05);
    }
  }
  /** Tiếng máy bay phản lực vụt qua. */
  function whoosh(dist) {
    if (!ctx || !on) return;
    const t = now(), s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain(), v = Math.max(0.0002, clamp(90 / (dist + 60), 0.01, 0.35) * war);
    f.type = "bandpass"; f.Q.value = 0.8;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(1500, t + 1.4); f.frequency.exponentialRampToValueAtTime(250, t + 3.2);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 1.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
    s.connect(f); f.connect(g); g.connect(sfx); s.start(t, Math.random()); s.stop(t + 3.5);
  }
  /** Độ dày tiếng súng năm 1972 (0..1): trong phim bớt đi cho nghe rõ thuyết minh. */
  function setWar(v) { war = clamp(v, 0, 1); }
  function drone(seconds) {
    if (!ctx || !on) return;
    const t = now(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 380; g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + seconds * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    f.connect(g); g.connect(sfx);
    for (const fr of [54, 55.7, 82]) { const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(fr * 1.04, t); o.frequency.linearRampToValueAtTime(fr * 0.95, t + seconds); o.connect(f); o.start(t); o.stop(t + seconds + 0.1); }
    const s = noiseSrc(false); s.connect(f); s.start(t); s.stop(t + seconds);
  }
  // Nhạc nền phim: bốn hợp âm thứ trầm, chuyển chậm
  const CHORDS = [[146.8, 174.6, 220, 293.7], [116.5, 146.8, 174.6, 233.1], [130.8, 164.8, 196, 261.6], [110, 130.8, 164.8, 220]];
  function musicOn(v) {
    if (!ctx) return;
    if (v && !pads) {
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 760; lp.connect(music);
      const osc = CHORDS[0].map((fr, i) => { const o = ctx.createOscillator(); o.type = i % 2 ? "triangle" : "sawtooth"; o.frequency.value = fr; o.detune.value = (i - 1.5) * 4; const g = ctx.createGain(); g.gain.value = i === 0 ? 0.05 : 0.032; o.connect(g); g.connect(lp); o.start(); return o; });
      let k = 0;
      const tick = setInterval(() => { k = (k + 1) % CHORDS.length; osc.forEach((o, i) => o.frequency.setTargetAtTime(CHORDS[k][i], now(), 1.2)); }, 7000);
      pads = { osc, tick, lp };
      music.gain.setTargetAtTime(0.55, now(), 2);
    } else if (!v && pads) {
      const p = pads; pads = null;
      music.gain.setTargetAtTime(0, now(), 1);
      clearInterval(p.tick);
      setTimeout(() => p.osc.forEach((o) => o.stop()), 4000);
    }
  }
  function duck(v) { if (ctx && pads) music.gain.setTargetAtTime(v ? 0.22 : 0.55, now(), 0.6); }
  function mute(m) { on = !m; if (ctx) master.gain.setTargetAtTime(on ? 0.9 : 0, now(), 0.15); }
  return { start, scene, boom, gun, whoosh, setWar, drone, musicOn, duck, mute, rain, thunder, get on() { return on; }, get ready() { return Boolean(ctx); } };
})();

// ---------- Trạng thái chung ----------
const state = { era: "nay", time: "ngay", labels: true, mode: "load", walk: false, rain: false };
let DATA = null, SITE = null, NARR = [], L = null;
const labelsBox = $("#kg-labels");
let labelEls = [];
const toastBox = $("#kg-toasts");
function toast(html) {
  const el = document.createElement("div");
  el.className = "kg-toast"; el.innerHTML = html;
  toastBox.append(el);
  while (toastBox.children.length > 3) toastBox.firstElementChild.remove();
  setTimeout(() => el.remove(), 4200);
}
const fade = $("#kg-fade");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function transition(fn, ms = 560) {
  if (REDUCED) { fn(); return; }
  fade.classList.add("is-on"); await wait(ms);
  fn();
  await wait(60); fade.classList.remove("is-on");
}

function presetKey() { return state.time === "dem" ? "dem" : state.time === "chieu" ? "chieu" : state.era === "1972" ? "khoi" : "ngay"; }
function setEra(era, time = state.time) {
  state.era = era; state.time = time;
  for (const [k, g] of Object.entries(eraGroups)) { g.visible = k === era; nightGroups[k].visible = k === era && time === "dem"; }
  applyPreset(presetKey());
  document.querySelectorAll("[data-era]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.era === era)));
  $("#kg-night").setAttribute("aria-pressed", String(time === "dem"));
  $("#kg-era-note").textContent = DATA?.eras?.[era]?.note || "";
  fx.ambient = era === "1972";
  smokeP.clear(); glowP.clear(); fx.flares.length = 0;
  if (era === "1972") for (let i = 0; i < 60; i++) fxSmokeTick(1 / 6, true);
  sound.scene({ era, time });
  buildViews(); refreshLabels();
  if (state.walk) placeWalkerOnGround();
}

// ---------- Hiệu ứng năm 1972 và đêm hoa đăng ----------
const fx = { ambient: false, nextBoom: 2, flares: [], planes: null, carpet: [], shake: 0, lanterns: null, smokeT: 0, burst: 0 };
function explode(x, z, power = 1, quiet = false) {
  const y = 0.5;
  glowP.emit(x, y + 4, z, 0, 0, 0, 34 * power, 30, 0.28, 3, 2.1, 1.2, 1, 1, 0, 0);
  for (let i = 0; i < 10; i++) glowP.emit(x + (Math.random() - 0.5) * 6, y + 2, z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 14, 8 + Math.random() * 16, (Math.random() - 0.5) * 14, 7 + Math.random() * 8, 8, 0.5 + Math.random() * 0.5, 2.2, 1.1, 0.35, 0.9, 0.93, 0, 0);
  for (let i = 0; i < 12; i++) smokeP.emit(x + (Math.random() - 0.5) * 8, y + 2, z + (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 9, 5 + Math.random() * 12, (Math.random() - 0.5) * 9, 8 + Math.random() * 6, 6 + Math.random() * 4, 4 + Math.random() * 4, 0.16, 0.14, 0.12, 0.75, 0.96, 0, 1);
  for (let i = 0; i < 10; i++) smokeP.emit(x, y + 1, z, (Math.random() - 0.5) * 30, 14 + Math.random() * 22, (Math.random() - 0.5) * 30, 1.4, 0, 1.6, 0.1, 0.08, 0.06, 1, 0.995, 22, 0);
  flashLight.position.set(x, 30, z); flashLight.intensity = 9000 * power;
  const d = camera.position.distanceTo(new THREE.Vector3(x, 0, z));
  if (!quiet) sound.boom(d, power);
  if (d < 320) fx.shake = Math.min(1.6, fx.shake + (1 - d / 320) * 0.9 * power);
}
function fxSmokeTick(dt, warm = false) {
  for (const s of L.smoke) {
    if (Math.random() > dt * (LOW ? 3 : 5)) continue;
    const age = warm ? Math.random() * 10 : 0;
    smokeP.emit(s.x + (Math.random() - 0.5) * 6, 2 + age * 4, s.z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 1.5, 4 + Math.random() * 3, (Math.random() - 0.5) * 1.5, 7 + age * 3, 3.2, 14 - age, 0.2, 0.18, 0.16, 0.6, 0.99, 0, 1);
    if (s.fire && !warm) glowP.emit(s.x + (Math.random() - 0.5) * 5, 1.5, s.z + (Math.random() - 0.5) * 5, 0, 2 + Math.random() * 3, 0, 6 + Math.random() * 5, -1, 0.9, 2, 0.8, 0.25, 0.9, 0.98, 0, 0.3);
  }
}
function startPlanes() {
  if (fx.planes) scene.remove(fx.planes.g); // phim gọi lúc tốp máy bay tự bay còn trên trời
  const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: 0x3c3f44, roughness: 0.6 });
  const plane = bomberGeo();
  for (const [x, z] of [[0, 0], [-70, 60], [70, 60], [-140, 120], [140, 120], [0, 120]].slice(0, WAR.b52)) { const m = new THREE.Mesh(plane, mat); m.position.set(x * B52_K, 0, z * B52_K); m.scale.setScalar(B52_K); g.add(m); }
  scene.add(g);
  fx.planes = { g, t: 0, dur: 17, from: new THREE.Vector3(1500, 430, 1500), to: new THREE.Vector3(-1500, 430, -1500), dropped: false };
  sound.drone(17);
}
const _flareTo = new THREE.Vector3();
function updateFx(dt, time) {
  smokeP.update(dt); glowP.update(dt);
  const sc = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  for (const m of pointMats) { m.uniforms.scale.value = sc; m.uniforms.viewH.value = renderer.domElement.height; m.uniforms.time.value = time; }
  flashLight.intensity *= Math.pow(0.004, dt);
  updateMilitary(dt, time);
  if (state.era === "1972") {
    fxSmokeTick(dt);
    const rate = film.on ? (film.fx.has("phao") ? 1.1 : film.fx.has("b52") ? 3.5 : 2.6) : 2.2;
    fx.nextBoom -= dt;
    if (fx.nextBoom <= 0) {
      fx.nextBoom = rate * (0.4 + Math.random());
      const inside = Math.random() < 0.7, a = Math.random() * 6.283, d = inside ? Math.random() * 300 : 300 + Math.random() * 500;
      explode(Math.cos(a) * d, Math.sin(a) * d, 0.5 + Math.random() * 0.8, !film.on && !state.walk && camera.position.length() > 1800);
    }
    if (Math.random() < dt * 0.6) { const a = Math.random() * 6.283; glowP.emit(Math.cos(a) * 1700, 20, Math.sin(a) * 1700, 0, 0, 0, 90, 40, 0.5, 2.4, 1.3, 0.6, 0.5, 1, 0, 0); }
  }
  if (fx.planes) {
    const p = fx.planes; p.t += dt;
    const k = p.t / p.dur;
    p.g.position.lerpVectors(p.from, p.to, k);
    p.g.lookAt(p.to);
    p.g.children.forEach((m) => { if (Math.random() > dt * 14) return; const w = m.getWorldPosition(new THREE.Vector3()); smokeP.emit(w.x, w.y, w.z, 0, 0, 0, 4, 2.4, 9, 0.85, 0.85, 0.88, 0.35, 1, 0, 0.4); });
    if (!p.dropped && k > 0.36) {
      p.dropped = true;
      for (let i = 0; i < 34; i++) {
        const t = 1.4 + i * 0.13, f = -380 + i * 23;
        fx.carpet.push({ t, x: (f / Math.SQRT2) + (Math.random() - 0.5) * 120, z: (f / Math.SQRT2) + (Math.random() - 0.5) * 120 });
      }
    }
    if (k >= 1) { scene.remove(p.g); fx.planes = null; }
  }
  if (fx.carpet.length) {
    for (const c of fx.carpet) { c.t -= dt; if (c.t <= 0 && !c.done) { c.done = true; explode(-c.x, -c.z, 1.1 + Math.random() * 0.5); } }
    fx.carpet = fx.carpet.filter((c) => !c.done);
  }
  // pháo sáng: lơ lửng rơi chậm, soi cảnh đổ nát. Ban đêm chỉ vài quả, đèn yếu và tắt dần, để đêm vẫn tối chứ không sáng như ban ngày.
  const nightFx = state.time === "dem";
  if ((film.on && film.fx.has("phao-sang")) || (state.era === "1972" && state.time !== "ngay")) {
    if (fx.flares.length < (nightFx ? 2 : 4) && Math.random() < dt * (nightFx ? 0.2 : 0.5)) fx.flares.push({ x: (Math.random() - 0.5) * 600, y: 260 + Math.random() * 80, z: (Math.random() - 0.5) * 500 + 80, life: 22, age: 0 });
  }
  let best = null, bestK = 0;
  for (const f of fx.flares) {
    f.life -= dt; f.age += dt; f.y -= 3.2 * dt; f.x += WIND.x * dt;
    glowP.emit(f.x, f.y, f.z, 0, 0, 0, 26 + Math.random() * 6, 0, 0.09, 2.6, 2.4, 1.9, 1, 1, 0, 0);
    if (Math.random() < dt * 8) smokeP.emit(f.x, f.y + 2, f.z, 0, 1, 0, 3, 2, 6, 0.75, 0.74, 0.72, 0.25, 1, 0, 0.6);
    const k = Math.max(0, Math.min(1, f.age / 1.5, f.life / 4)); // sáng dần lúc bắn lên, tắt dần lúc cháy hết
    if (!best || k > bestK || (k === bestK && f.life > best.life)) { best = f; bestK = k; }
  }
  fx.flares = fx.flares.filter((f) => f.life > 0 && f.y > 20);
  flareLight.intensity = best ? (nightFx ? 550 : 5200) * bestK * (0.85 + Math.random() * 0.15) : 0;
  if (best) { if (flareLight.position.y < 1) flareLight.position.set(best.x, best.y, best.z); else flareLight.position.lerp(_flareTo.set(best.x, best.y, best.z), 1 - Math.exp(-dt * 3)); }
  // hoa đăng trôi trên sông, phản chiếu mờ dưới nước
  if (fx.lanterns && nightGroups.nay.visible) {
    const Lt = fx.lanterns, pos = Lt.pts.geometry.attributes.position, ref = Lt.ref.geometry.attributes.position;
    for (let i = 0; i < Lt.items.length; i++) {
      const it = Lt.items[i];
      it.u -= it.v * dt;
      if (it.u < Lt.u0) it.u = Lt.u1;
      const p = riverAt(it.u), w = it.w + Math.sin(time * 0.3 + it.ph) * 2;
      const x = p.x - p.tz * w, z = p.z + p.tx * w;
      pos.setXYZ(i, x, WATER_Y + 0.15, z); ref.setXYZ(i, x, WATER_Y - 0.1, z);
    }
    pos.needsUpdate = ref.needsUpdate = true;
  }
}
// ---------- Mưa ----------
// Vạch mưa: mỗi giọt là một dải mỏng quay mặt về ống kính, vị trí rơi tính hết trong shader nên CPU không phải cập nhật từng giọt.
// Các giọt nằm trong một khối hộp bao quanh đoạn từ ống kính tới điểm đang nhìn. Ống kính ra xa thì khối hộp to lên (vạch dài hơn, rơi nhanh hơn)
// nên đứng sát hay bay trên cao đều thấy mưa phủ khung hình với cùng độ dày trên màn hình.
// Cả cảnh khi mưa: nắng tắt, trời xám, sương dày (rainyPreset); vật ướt sẫm màu, bóng hơn (applyWet); mặt nước gợn vòng (addRipples);
// tiếng mưa, thỉnh thoảng có chớp và sấm xa (sound.rain, sound.thunder). Mưa chỉ là thời tiết minh họa, không gắn với một ngày nào trong tư liệu.
const RAIN = { far: null, near: null, meshes: [], amount: 0, phase: 0, flash: -1, nextFlash: 0, wet: [] };
const RAIN_N = LOW && !SOFT ? 9000 : 15000; // vẽ bằng phần mềm chậm vì cảnh chứ không phải vì mưa (đã đo: thêm mưa không đổi thời gian một khung hình)
const RAIN_NEAR = { half: 13, H: 9, vel: [1.8, -11.5, -0.7] }; // lớp gần: hộp 26 × 9 × 26 m, giọt rơi 11,5 m/s như mưa thật
const RAIN_VS = `attribute vec2 corner; attribute vec4 seed; attribute vec4 prop;
  uniform vec3 origin; uniform vec3 size; uniform vec3 vn; uniform float phase; uniform float amount; uniform float lenK; uniform float scaleK;
  uniform float widthPx; uniform float viewH; uniform float fogNear; uniform float fogFar;
  varying float vA; varying float vT; varying float vX;
  void main() {
    // vị trí giọt trong khối hộp (0..1) trôi theo thời gian rồi quay vòng lên đỉnh; mỗi giọt một tốc độ riêng
    vec3 u = fract(seed.xyz + vn * (0.85 + 0.3 * prop.x) * phase);
    vec3 head = origin + u * size;
    vec3 dirW = normalize(vn * size);
    vec4 hv = viewMatrix * vec4(head, 1.0);
    float depth = max(-hv.z, 0.05);
    float len = min((0.6 + 0.8 * prop.y) * lenK, depth * 0.05); // sát ống kính thì vạch ngắn lại, kẻo một giọt kéo dài nửa màn hình
    vec4 tv = viewMatrix * vec4(head - dirW * len, 1.0);
    vec3 axis = tv.xyz - hv.xyz, mid = 0.5 * (hv.xyz + tv.xyz);
    vec3 sd = cross(mid, axis); // vuông góc cả vạch lẫn tia nhìn; thứ tự này giữ mặt trước dải hướng về ống kính
    sd /= max(length(sd), 1e-6);
    float wpp = depth / (0.5 * viewH * projectionMatrix[1][1]); // mét ứng với một điểm ảnh ở độ sâu này
    vec3 pv = mix(hv.xyz, tv.xyz, corner.y) + sd * (corner.x * 0.5 * widthPx * wpp);
    gl_Position = projectionMatrix * vec4(pv, 1.0);
    vec2 q = abs(u.xz - 0.5) * 2.0;
    float edgeF = 1.0 - smoothstep(0.72, 1.0, max(q.x, q.y));   // mờ dần ở rìa khối hộp để lúc quay vòng không thấy giọt biến mất
    float topF = 1.0 - smoothstep(0.9, 1.0, u.y);
    float nearF = smoothstep(1.2 * scaleK, 4.5 * scaleK, depth);
    float fogF = smoothstep(fogNear, fogFar, depth);
    vA = step(seed.w, amount) * edgeF * topF * nearF * (0.45 + 0.55 * prop.z) * (1.0 - 0.85 * fogF); // mưa dày dần: giọt nào có seed.w nhỏ hơn "amount" mới hiện
    vT = corner.y; vX = corner.x;
  }`;
const RAIN_FS = `uniform vec3 tint; varying float vA; varying float vT; varying float vX;
  void main() {
    float a = vA * (1.0 - 0.92 * vT) * (1.0 - 0.5 * vX * vX);   // đầu giọt đậm, đuôi nhạt dần; hai mép dải mờ
    if (a < 0.003) discard;
    gl_FragColor = vec4(tint, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
function buildRain() {
  const n = RAIN_N, r = rng(310);
  const corner = new Float32Array(n * 8), seed = new Float32Array(n * 16), prop = new Float32Array(n * 16), index = new Uint32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const s = [r(), r(), r(), r()], p = [r(), r(), r(), r()];
    for (let v = 0; v < 4; v++) {
      corner.set([v & 1 ? 1 : -1, v >> 1], (i * 4 + v) * 2);
      seed.set(s, (i * 4 + v) * 4); prop.set(p, (i * 4 + v) * 4);
    }
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
  }
  const attrs = {
    position: new THREE.BufferAttribute(new Float32Array(n * 12), 3), // không dùng tới, three.js cần có
    corner: new THREE.BufferAttribute(corner, 2), seed: new THREE.BufferAttribute(seed, 4), prop: new THREE.BufferAttribute(prop, 4),
  };
  const layer = (count, name) => {
    const g = new THREE.BufferGeometry();
    for (const k in attrs) g.setAttribute(k, attrs[k]);
    g.setIndex(new THREE.BufferAttribute(index.slice(0, count * 6), 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        origin: { value: new THREE.Vector3() }, size: { value: new THREE.Vector3(1, 1, 1) }, vn: { value: new THREE.Vector3(0.03, -0.3, -0.012) },
        phase: { value: 0 }, amount: { value: 0 }, lenK: { value: 1.5 }, scaleK: { value: 1 }, widthPx: { value: 1.3 }, viewH: { value: 800 },
        fogNear: { value: 300 }, fogFar: { value: 4000 }, tint: { value: new THREE.Color(0.8, 0.85, 0.92) },
      },
      vertexShader: RAIN_VS, fragmentShader: RAIN_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false; mesh.name = name;
    scene.add(mesh);
    return mesh;
  };
  RAIN.far = layer(n, "mua-xa");
  RAIN.near = layer(Math.round(n * 0.3), "mua-gan");
  RAIN.near.material.uniforms.vn.value.set(RAIN_NEAR.vel[0] / (RAIN_NEAR.half * 2), RAIN_NEAR.vel[1] / RAIN_NEAR.H, RAIN_NEAR.vel[2] / (RAIN_NEAR.half * 2));
  RAIN.meshes = [RAIN.far, RAIN.near];
}
/** Ghi nhớ màu và độ nhám gốc của mọi vật liệu đặc (gạch, ngói, đất, cây, nhân vật…) để mưa làm chúng sẫm và bóng hơn rồi trả lại như cũ. */
function collectWet() {
  const seen = new Set([waterMat, moatMat, farMat]); // nước và nền xa đã có màu riêng theo từng lúc trong ngày
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      if (m.isMeshStandardMaterial && !seen.has(m)) { seen.add(m); RAIN.wet.push({ m, c: m.color.clone(), r: m.roughness }); }
    }
  });
}
function applyWet(on) {
  for (const w of RAIN.wet) {
    w.m.color.copy(w.c).multiplyScalar(on ? 0.78 : 1);
    w.m.roughness = on ? Math.min(w.r, Math.max(0.34, w.r * 0.58)) : w.r;
  }
  waterMat?.normalScale.setScalar(on ? 0.55 : 0.3);
  moatMat?.normalScale.setScalar(on ? 0.3 : 0.12);
}
function setRain(on, look = true) {
  on = Boolean(on);
  if (state.rain === on) return;
  state.rain = on;
  RAIN.amount = 0; RAIN.flash = -1; skyMat.uniforms.flash.value = 0;
  RAIN.nextFlash = 9 + Math.random() * 14;
  applyWet(on);
  if (look) applyPreset(presetKey());
  sound.rain(on);
  $("#kg-rain").setAttribute("aria-pressed", String(on));
}
const _rainTint = new THREE.Color(), _rainWhite = new THREE.Color(0.86, 0.9, 0.97);
const RAIN_BRIGHT = { ngay: 1, khoi: 0.9, chieu: 0.75, dem: 0.5 };
const flashPulse = (t, t0, a, tau) => (t < t0 ? 0 : a * Math.exp(-(t - t0) / tau));
function updateRain(dt, time) {
  RIP.uTime.value = time;
  RAIN.amount = state.rain ? Math.min(1, RAIN.amount + dt / 2.8) : 0;
  RIP.uRain.value = RAIN.amount;
  if (state.rain && TX.water) { TX.water.offset.x += dt * 0.012; TX.water.offset.y += dt * 0.008; } // nước xao động nhanh hơn lúc thường
  // chớp: trời mưa thỉnh thoảng lóe sáng hai ba nhịp, sấm đến sau vài giây (người bật "giảm chuyển động" chỉ nghe sấm, không thấy lóe)
  if (state.rain && !film.on) {
    RAIN.nextFlash -= dt;
    if (RAIN.nextFlash <= 0) { RAIN.nextFlash = 22 + Math.random() * 45; RAIN.flash = 0; sound.thunder(0.5 + Math.random() * 3.5, 0.5 + Math.random() * 0.5); }
  }
  let f = 0;
  if (RAIN.flash >= 0) {
    RAIN.flash += dt;
    const t = RAIN.flash;
    f = REDUCED ? 0 : Math.max(flashPulse(t, 0, 1, 0.07), flashPulse(t, 0.16, 0.7, 0.06), flashPulse(t, 0.36, 0.45, 0.2));
    skyMat.uniforms.flash.value = f;
    hemi.intensity = preset.hemi[2] + f * 1.5; sun.intensity = preset.sunI + f * 2.2;
    if (t > 1.8) { RAIN.flash = -1; skyMat.uniforms.flash.value = 0; hemi.intensity = preset.hemi[2]; sun.intensity = preset.sunI; }
  }
  const on = RAIN.amount > 0.001;
  if (!on) { for (const m of RAIN.meshes) m.visible = false; return; }
  RAIN.phase = (RAIN.phase + dt) % 900;
  const tgt = state.walk ? walk.pos : controls.target, cp = camera.position, D = cp.distanceTo(tgt);
  const tint = _rainTint.copy(scene.fog.color).lerp(_rainWhite, 0.45).multiplyScalar((RAIN_BRIGHT[preset.key] ?? 1) * (1 + f * 2.5));
  const common = (m, amount, lenK, scaleK) => {
    const u = m.material.uniforms;
    m.visible = amount > 0.001;
    u.phase.value = RAIN.phase; u.amount.value = amount; u.lenK.value = lenK; u.scaleK.value = scaleK;
    u.widthPx.value = Math.max(1, 1.25 * pixelRatio); u.viewH.value = renderer.domElement.height;
    u.fogNear.value = scene.fog.near; u.fogFar.value = scene.fog.far;
    u.tint.value.copy(tint);
    return u;
  };
  // lớp xa: khối hộp bao đoạn từ ống kính tới điểm đang nhìn, to lên theo khoảng cách (xem chú thích đầu mục)
  const half = Math.max(32, 0.66 * D), H = Math.max(40, 0.9 * D), s = half / 32;
  const uf = common(RAIN.far, RAIN.amount, 1.1 * s, s);
  uf.origin.value.set((cp.x + tgt.x) / 2 - half, -3, (cp.z + tgt.z) / 2 - half);
  uf.size.value.set(half * 2, H, half * 2);
  // lớp gần: hộp nhỏ sát đất ngay quanh ống kính, để đứng dưới đất (nhập vai) thấy mưa cả nửa dưới khung hình; ống kính ra xa thì tắt dần
  const k = Math.min(0.5, 8 / Math.max(D, 1)), nh = RAIN_NEAR.half;
  const un = common(RAIN.near, RAIN.amount * (1 - smooth(30, 90, D)), 1.1, 0.4);
  un.origin.value.set(cp.x + (tgt.x - cp.x) * k - nh, -3, cp.z + (tgt.z - cp.z) * k - nh);
  un.size.value.set(nh * 2, RAIN_NEAR.H, nh * 2);
}
function buildNight(L) {
  // đèn nhà và đèn đường hôm nay
  glowPoints(L.lights, 4.2, (c, i) => c.setRGB(1.3, i % 5 ? 0.85 : 1.05, i % 5 ? 0.42 : 0.75), nightGroups.nay);
  // nến trên quảng trường quanh đài và dọc lối vào hầm chính; đèn trục đường, quanh quảng trường; ánh đèn trong hầm
  const candles = [], r = rng(27);
  for (let i = 0; i < 230; i++) { const a = r() * 6.283, d = MEM.R0 + 1 + r() * 8.5; candles.push([Math.sin(a) * d, 0.62, Math.cos(a) * d]); }
  for (let i = 0; i < 30; i++) candles.push([(r() < 0.5 ? -1 : 1) * (0.9 + r() * 0.6), 0.62, MEM.portal + 1 + r() * 8]);
  glowPoints(L.lamps.map(([x, z]) => [x, 4.95, z]), 1.7, (c) => c.setRGB(1.4, 1.25, 0.95), nightGroups.nay, 1, 0.25);
  glowPoints([[0, 1.7, MEM.portal - 0.5]], 5, (c) => c.setRGB(1.8, 1.1, 0.5), nightGroups.nay, 1, 0);
  glowPoints(candles, 1.05, (c) => c.setRGB(1.5, 0.9, 0.32), nightGroups.nay, 1, 0.35);
  // hoa đăng
  const n = LOW ? 300 : 620, items = [], total = RIVER_CUM[RIVER_CUM.length - 1];
  const u0 = total * 0.3, u1 = total * 0.62;
  for (let i = 0; i < n; i++) items.push({ u: lerp(u0, u1, r()), w: (r() - 0.5) * 1.6 * (RIVER_HALF - 8), v: 0.6 + r() * 0.9, ph: r() * 6.283 });
  const pts = glowPoints(items.map(() => [0, 0, 0]), 4.2, (c, i) => { const k = i % 4; c.setRGB(2.2, k === 1 ? 0.9 : 1.35, k === 2 ? 0.75 : 0.4); }, nightGroups.nay, 1.5, 0.33);
  const ref = glowPoints(items.map(() => [0, 0, 0]), 5.5, (c) => c.setRGB(0.6, 0.35, 0.12), nightGroups.nay, 6, -0.42); // bóng đèn dưới nước
  fx.lanterns = { items, pts, ref, u0, u1 };
  // đèn lồng trên các cổng thời Nguyễn
  glowPoints(GATES.flatMap((g) => [-4, 4].map((o) => [g.x + g.ax * o + g.ox * 3, 6.5, g.z + g.az * o + g.oz * 3])), 3, (c) => c.setRGB(2.2, 1.1, 0.4), nightGroups.nguyen);
}

// ---------- Tên địa điểm và thẻ tư liệu ----------
const hotspotsFor = () => (DATA?.hotspots || []).filter((h) => !h.eras || h.eras.includes(state.era));
const hsText = (h) => h.texts?.[state.era] || h.text || "";
function refreshLabels() {
  labelsBox.innerHTML = "";
  labelEls = hotspotsFor().map((h) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "kg-label"; b.textContent = h.label; b.setAttribute("aria-expanded", "false");
    b.addEventListener("click", () => openInfo(h));
    labelsBox.append(b);
    return { h, el: b, v: new THREE.Vector3(...h.at) };
  });
}
const infoBox = $("#kg-info");
// Lời đọc của từng địa điểm: MP3 tạo sẵn bằng Vbee (npm run: node scripts/tao-thuyet-minh.js --khong-gian), lưu ở assets/audio/khong-gian/<mã>.json.
// Khóa là mã địa điểm, hoặc "<mã>@<thời kỳ>" khi địa điểm có lời riêng cho thời kỳ đó. Lời đã đổi mà chưa tạo lại MP3 thì không đọc.
const hsKey = (h) => (h.texts?.[state.era] ? `${h.id}@${state.era}` : h.id);
const hsSpoken = (h) => String((h.texts?.[state.era] ? h.says?.[state.era] : h.say) || hsText(h)).trim();
const hsAudio = new Audio();
hsAudio.preload = "auto";
let hsPlaying = false;
function hsSetListenBtn() {
  infoBox.classList.toggle("is-speaking", hsPlaying); // thẻ đang thu gọn hiện vạch sóng khi còn đọc
  const b = $("#kg-info-body [data-listen]");
  if (!b) return;
  b.textContent = hsPlaying ? "⏹ Dừng đọc" : "🔊 Nghe đọc";
  b.setAttribute("aria-pressed", String(hsPlaying));
}
function hsStop() {
  hsAudio.pause(); hsAudio.removeAttribute("src");
  if (hsPlaying) { hsPlaying = false; sound.duck(false); }
  hsSetListenBtn();
}
function hsPlay(h) {
  const rec = HS_AUDIO[hsKey(h)];
  if (!rec || rec.text !== hsSpoken(h)) return false;
  hsAudio.pause();
  hsAudio.src = rec.audio; hsAudio.muted = !sound.on; hsAudio.currentTime = 0;
  hsAudio.onended = hsAudio.onerror = () => { if (hsPlaying) { hsPlaying = false; sound.duck(false); hsSetListenBtn(); } };
  hsPlaying = true; sound.duck(true); hsSetListenBtn();
  hsAudio.play().catch(() => { if (hsPlaying) { hsPlaying = false; sound.duck(false); hsSetListenBtn(); } });
  return true;
}
function openInfo(h, fly = false) {
  hsStop();
  labelEls.forEach((l) => l.el.setAttribute("aria-expanded", String(l.h === h)));
  const eraLabel = DATA.eras?.[state.era]?.label;
  const hasVoice = Boolean(HS_AUDIO[hsKey(h)] && HS_AUDIO[hsKey(h)].text === hsSpoken(h));
  $("#kg-info-era").textContent = eraLabel || "";
  $("#kg-info-mini").textContent = h.label || h.title || ""; // dòng tên ngắn khi thẻ thu gọn
  $("#kg-info-body").innerHTML = `<h3>${esc(h.title || h.label)}</h3><p>${esc(hsText(h))}</p>
    <p class="kg-src">Tư liệu: ${esc(h.source || DATA.source)}. Mô hình chỉ là minh họa.</p>
    <div class="kg-info-btns">${hasVoice ? '<button type="button" class="kg-btn kg-btn-gold kg-btn-sm" data-listen aria-pressed="false">🔊 Nghe đọc</button>' : ""}
    <button type="button" class="kg-btn kg-btn-line kg-btn-sm" data-fly>Đến vị trí này</button></div>`;
  const go = () => { if (!milTour(h.follow)) flyTo(h.camera, h.target || h.at); }; // thẻ có "follow" (Xe tăng, Vượt sông): bay theo cảnh đang chạy
  $("#kg-info-body [data-fly]").addEventListener("click", go);
  $("#kg-info-body [data-listen]")?.addEventListener("click", () => { if (hsPlaying) hsStop(); else { sound.start(); hsPlay(h); } });
  placeInfo();
  infoBox.hidden = false;
  if (fly || (h.follow && !state.walk)) go(); // bấm vào tên "Xe tăng" trên bản đồ cũng bay tới, để thấy xe chạy
  if (hasVoice && sound.on && !film.on) { sound.start(); hsPlay(h); } // bấm vào tên địa điểm là cử chỉ của người dùng nên trình duyệt cho phát ngay
}
function closeInfo() { hsStop(); infoBox.hidden = true; labelEls.forEach((l) => l.el.setAttribute("aria-expanded", "false")); }
$("#kg-info-x").addEventListener("click", closeInfo);
// Nút thu gọn: thẻ co lại còn một dòng tên để xem mô hình (nhất là trên điện thoại), lời đọc vẫn tiếp tục; nút × mới dừng đọc.
// Thẻ giữ kiểu thu gọn hay mở rộng cho các lần mở sau, tới khi tải lại trang.
const infoFold = $("#kg-info-fold");
let infoFolded = false;
function setInfoFold(on) {
  infoFolded = on;
  infoBox.classList.toggle("is-folded", on);
  infoFold.setAttribute("aria-expanded", String(!on));
  infoFold.setAttribute("aria-label", on ? "Mở rộng thẻ" : "Thu gọn thẻ, vẫn nghe tiếp");
  infoFold.title = on ? "Mở rộng" : "Thu gọn, vẫn nghe tiếp";
}
infoFold.addEventListener("click", () => setInfoFold(!infoFolded));
infoBox.addEventListener("click", (e) => { if (infoFolded && !e.target.closest("button")) setInfoFold(false); }); // bấm vào dòng tên của thẻ đang thu gọn cũng mở ra
// Thẻ nằm ngay dưới hàng nút trên cùng. Hàng nút xuống hai dòng hay không là tùy bề ngang màn hình, số nút, tên thời kỳ, nên đo thật thay vì đoán.
function placeInfo() { const bar = $("#kg-top .kg-tools"); if (bar) infoBox.style.top = `${Math.round(bar.getBoundingClientRect().bottom + 8)}px`; }
if ("ResizeObserver" in window) new ResizeObserver(placeInfo).observe($("#kg-top"));
addEventListener("resize", placeInfo);
// Thanh "Đi tới" chỉ giữ sự kiện và địa điểm lớn; bốn cổng, pháo đài góc, tường thành, hào nước, sông Thạch Hãn, xe tăng, máy bay rơi vẫn có tên trong cảnh 3D để bấm đọc thẻ.
const VIEW_SKIP = new Set(["cong-tien", "cong-hau", "cong-ta", "cong-huu", "phao-dai", "tuong-thanh", "hao-nuoc", "song-thach-han", "xe-tang", "may-bay"]);
function buildViews() {
  const list = $("#kg-views-list");
  list.innerHTML = "";
  const add = (label, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", () => { list.querySelectorAll("button").forEach((x) => x.removeAttribute("aria-current")); b.setAttribute("aria-current", "true"); fn(); }); list.append(b); };
  add("Toàn cảnh", () => { closeInfo(); if (state.walk) setWalk(false); flyTo(DATA.home.camera, DATA.home.target); });
  for (const h of hotspotsFor()) if (!VIEW_SKIP.has(h.id)) add(h.label, () => { if (state.walk) setWalk(false); openInfo(h, true); });
}
const _v = new THREE.Vector3();
function updateLabels() {
  if (!state.labels || state.mode === "film" || state.mode === "load") return;
  const w = innerWidth, h = innerHeight, vis = [], placed = [];
  const hide = (l) => { if (l.el.style.opacity !== "0") { l.el.style.opacity = "0"; l.el.style.pointerEvents = "none"; } };
  for (const l of labelEls) {
    _v.copy(l.v).project(camera);
    const d = camera.position.distanceTo(l.v);
    const show = _v.z < 1 && _v.z > -1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1 && (!state.walk || d < 320);
    if (show) vis.push({ l, d, x: (_v.x * 0.5 + 0.5) * w, y: (-_v.y * 0.5 + 0.5) * h }); else hide(l);
  }
  // tên ở gần đặt trước; tên ở xa đè lên tên đã đặt thì ẩn (trừ tên đang mở thẻ tư liệu)
  vis.sort((a, b) => (b.l.el.getAttribute("aria-expanded") === "true") - (a.l.el.getAttribute("aria-expanded") === "true") || a.d - b.d);
  for (const o of vis) {
    const bw = (o.l.bw ||= o.l.el.offsetWidth), bh = (o.l.bh ||= o.l.el.offsetHeight);
    const r = { x0: o.x - bw / 2 - 4, x1: o.x + bw / 2 + 4, y0: o.y - bh * 1.3 - 2, y1: o.y - bh * 0.3 + 2 };
    if (placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0)) { hide(o.l); continue; }
    placed.push(r);
    o.l.el.style.opacity = String(clamp(1.25 - o.d / 2400, 0.35, 1)); o.l.el.style.pointerEvents = "auto";
    o.l.el.style.transform = `translate(${o.x.toFixed(1)}px, ${o.y.toFixed(1)}px) translate(-50%, -130%)`;
  }
}

// ---------- Bay ống kính ----------
let flight = null;
function flyTo(pos, target, seconds) {
  const p0 = camera.position.clone(), t0 = controls.target.clone(), p1 = new THREE.Vector3(...pos), t1 = new THREE.Vector3(...target);
  const dist = p0.distanceTo(p1);
  flight = { p0, t0, p1, t1, t: 0, dur: seconds ?? clamp(dist / 450, 1.2, 3.2), lift: clamp(dist * 0.18, 0, 260) };
  controls.autoRotate = false;
}
function updateFlight(dt) {
  if (!flight) return;
  flight.t += dt;
  const k = ease(clamp(flight.t / flight.dur, 0, 1));
  camera.position.lerpVectors(flight.p0, flight.p1, k);
  camera.position.y += Math.sin(k * Math.PI) * flight.lift;
  controls.target.lerpVectors(flight.t0, flight.t1, k);
  if (flight.t >= flight.dur) flight = null;
}

// ---------- Thuyết minh: MP3 của chặng 01, giọng máy, hoặc chạy chữ ----------
const readMs = (text) => clamp(text.length * 68, 6000, 26000);
let viVoice = null;
let HS_AUDIO = {};
function findVoice() {
  if (!("speechSynthesis" in window)) return null;
  const vs = speechSynthesis.getVoices();
  return vs.find((v) => /^vi(-|_|$)/i.test(v.lang)) || null;
}
if ("speechSynthesis" in window) { viVoice = findVoice(); speechSynthesis.addEventListener?.("voiceschanged", () => { viVoice = findVoice(); }); }
const narAudio = new Audio();
narAudio.preload = "auto";
function narrate(scene, onEnd) {
  const say = scene.say || scene.text, rec = NARR.find((n) => n.text === say);
  let done = false, timer = null;
  const finish = () => { if (done) return; done = true; clearTimeout(timer); sound.duck(false); onEnd(); };
  const ctl = { duration: readMs(say) / 1000, pause() {}, resume() {}, stop() { done = true; clearTimeout(timer); narAudio.pause(); if ("speechSynthesis" in window) speechSynthesis.cancel(); sound.duck(false); } };
  const byTimer = (ms) => {
    let left = ms, startAt = performance.now();
    timer = setTimeout(finish, left);
    ctl.pause = () => { clearTimeout(timer); left -= performance.now() - startAt; };
    ctl.resume = () => { startAt = performance.now(); timer = setTimeout(finish, Math.max(0, left)); };
  };
  const tts = () => {
    if (!viVoice || !sound.on) { byTimer(readMs(say)); return; }
    const u = new SpeechSynthesisUtterance(say);
    u.voice = viVoice; u.lang = viVoice.lang; u.rate = 1;
    u.onend = finish; u.onerror = () => { if (!done) byTimer(3000); };
    speechSynthesis.cancel(); speechSynthesis.speak(u);
    timer = setTimeout(finish, readMs(say) + 8000);
    ctl.pause = () => speechSynthesis.pause(); ctl.resume = () => speechSynthesis.resume();
  };
  sound.duck(true);
  if (rec) {
    narAudio.src = rec.audio; narAudio.muted = !sound.on; narAudio.currentTime = 0;
    narAudio.onended = finish;
    narAudio.onerror = () => { if (!done) tts(); };
    narAudio.onloadedmetadata = () => { if (isFinite(narAudio.duration)) { ctl.duration = narAudio.duration; film.onDuration?.(); } };
    narAudio.play().catch(() => { if (!done) tts(); });
    timer = setTimeout(finish, 60000);
    ctl.pause = () => narAudio.pause(); ctl.resume = () => narAudio.play().catch(() => {});
  } else tts();
  return ctl;
}

// ---------- Phim có thuyết minh ----------
const filmEl = $("#kg-film"), subEl = $("#kg-sub"), chapterEl = $("#kg-chapter");
const film = { on: false, paused: false, idx: -1, kind: "", t: 0, dur: 1, path: null, narr: null, narrDone: true, fx: new Set(), seen: new Set(), userCam: null, blend: 0, token: 0, onDuration: null };
function curves(path) {
  const ps = path.map((p) => new THREE.Vector3(p[0], p[1], p[2])), ts = path.map((p) => new THREE.Vector3(p[3], p[4], p[5]));
  if (ps.length === 1) { ps.push(ps[0].clone()); ts.push(ts[0].clone()); }
  return { pos: new THREE.CatmullRomCurve3(ps, false, "centripetal"), tgt: new THREE.CatmullRomCurve3(ts, false, "centripetal") };
}
function scenes() { return SITE?.story?.scenes || []; }
function buildDots() {
  const ol = $("#kg-film-dots");
  ol.innerHTML = DATA.chapters.map((c, i) => `<li><button type="button" data-ch="${i}" aria-label="Cảnh ${i + 1}: ${esc(scenes()[c.scene]?.title)}"></button></li>`).join("");
  ol.querySelectorAll("[data-ch]").forEach((b) => b.addEventListener("click", () => filmGo(Number(b.dataset.ch))));
}
function markDots() {
  $("#kg-film-dots").querySelectorAll("[data-ch]").forEach((b, i) => {
    b.setAttribute("aria-current", String(i === film.idx && film.kind === "chapter"));
    b.classList.toggle("is-seen", film.seen.has(i));
  });
}
function showChapter(kicker, title, ms = 4200) {
  chapterEl.querySelector(".kg-chapter-kicker").textContent = kicker || "";
  chapterEl.querySelector(".kg-chapter-title").textContent = title || "";
  chapterEl.classList.add("is-on");
  clearTimeout(showChapter.t);
  showChapter.t = setTimeout(() => chapterEl.classList.remove("is-on"), ms);
}
function setFilmUI(on) {
  document.body.classList.toggle("is-film", on);
  filmEl.hidden = !on;
  controls.enabled = !on;
  if (on) { closeInfo(); if (state.walk) setWalk(false); }
}
function filmStart(from = 0) {
  sound.start(); sound.musicOn(true);
  setRain(false, false); // phim luôn chiếu trời khô; ánh sáng trở lại ngay khi phim dựng cảnh đầu (setEra trong transition)
  film.on = true; film.paused = false; film.seen = new Set();
  state.mode = "film";
  setFilmUI(true); buildDots();
  $("#kg-end").hidden = true; hideLoad();
  if (from === 0 && DATA.intro) filmIntro(); else filmGo(from);
}
function setPath(path, dur) { film.path = curves(path); film.t = 0; film.dur = dur; film.blend = 0; }
async function filmIntro() {
  const tok = ++film.token;
  film.kind = "intro"; film.idx = -1; film.fx = new Set(); markDots();
  await transition(() => {
    setEra(DATA.intro.era || "nguyen", DATA.intro.time || "ngay");
    setPath(DATA.intro.path, DATA.intro.seconds);
    subEl.classList.remove("is-on");
    showChapter(SITE?.rank || "", SITE?.name || DATA.title, 5200);
  });
  film.narrDone = true;
  film.next = () => { if (tok === film.token) filmGo(0); };
}
async function filmGo(i) {
  if (!film.on) return;
  const tok = ++film.token;
  film.narr?.stop(); film.narr = null;
  const ch = DATA.chapters[i];
  if (!ch) { filmOutro(); return; }
  const sc = scenes()[ch.scene] || {};
  film.kind = "chapter"; film.idx = i; film.fx = new Set(ch.fx || []); film.paused = false; updatePlayBtn();
  markDots();
  await transition(() => {
    setEra(ch.era, ch.time);
    setPath(ch.path, Math.max(readMs(sc.say || sc.text || "") / 1000 + 2.4, 9));
    subEl.classList.remove("is-on");
    showChapter(sc.kicker, sc.title);
    if (film.fx.has("b52")) setTimeout(() => { if (tok === film.token) startPlanes(); }, 900);
  });
  if (tok !== film.token) return;
  film.narrDone = false;
  await wait(1100);
  if (tok !== film.token || !film.on) return;
  subEl.textContent = sc.text || ""; subEl.classList.add("is-on");
  film.onDuration = () => { if (tok === film.token && film.narr) film.dur = Math.max(film.t + 1, film.narr.duration + 3.4); };
  film.narr = narrate(sc, () => {
    if (tok !== film.token) return;
    film.narrDone = true;
    chapterSeen(i, ch.scene);
  });
  if (film.paused) film.narr.pause();
  film.next = () => { if (tok === film.token) filmGo(i + 1); };
}
async function filmOutro() {
  const tok = ++film.token;
  film.kind = "outro"; film.idx = DATA.chapters.length; film.fx = new Set(); markDots();
  subEl.classList.remove("is-on");
  setPath(DATA.outro?.path || [[camera.position.x, camera.position.y, camera.position.z, 0, 0, 0]], DATA.outro?.seconds || 5);
  showChapter("Đất lửa Quảng Trị", SITE?.tagline || "", 5600);
  film.narrDone = true;
  film.next = () => { if (tok === film.token) filmEnd(); };
}
function filmEnd() {
  film.token++;
  film.narr?.stop(); film.narr = null;
  film.on = false; sound.musicOn(false);
  setFilmUI(false); state.mode = "end";
  subEl.classList.remove("is-on"); chapterEl.classList.remove("is-on");
  const clues = SITE?.mystery?.clues || [], got = clues.filter((c) => J?.hasClue?.(ID, c.id)).length;
  $("#kg-end-title").textContent = SITE?.tagline || "Cảm ơn bạn đã xem";
  $("#kg-end-txt").textContent = clues.length
    ? `Bạn đã có ${got}/${clues.length} manh mối của bí ẩn Thành cổ. ${got < clues.length ? "Manh mối còn lại nằm ở chặng 02 – Ngược dòng thời gian trên trang hành trình." : "Đủ manh mối rồi, về trang hành trình để giải mã nhé."}`
    : "Về trang hành trình để làm thử thách và nhận Dấu ấn.";
  $("#kg-end").hidden = false;
  controls.target.set(0, 0, 0);
}
function filmStop() {
  film.token++;
  film.narr?.stop(); film.narr = null;
  film.on = false; sound.musicOn(false);
  setFilmUI(false);
  subEl.classList.remove("is-on"); chapterEl.classList.remove("is-on");
  state.mode = "free";
  controls.target.copy(film.path ? film.path.tgt.getPointAt(clamp(film.t / film.dur, 0, 1)) : new THREE.Vector3());
}
function chapterSeen(i, sceneIdx) {
  if (film.seen.has(i)) return;
  film.seen.add(i); markDots();
  if (!J) return;
  const key = `story:${sceneIdx}`;
  J.markSeen(ID, key);
  for (const c of SITE?.mystery?.clues || []) if (c.foundIn.includes(key) && J.findClue(ID, c.id)) toast(`Tìm thấy manh mối <strong>${esc(c.label)}</strong> · +${J.CLUE_POINTS} điểm`);
}
function updatePlayBtn() {
  const b = $("#kg-film-play");
  b.textContent = film.paused ? "▶" : "❚❚";
  b.setAttribute("aria-label", film.paused ? "Xem tiếp" : "Tạm dừng");
}
function filmPause(v) {
  if (!film.on || film.paused === v) return;
  film.paused = v;
  if (v) { film.narr?.pause(); controls.enabled = true; controls.target.copy(film.path.tgt.getPointAt(clamp(film.t / film.dur, 0, 1))); toast("Đã tạm dừng phim. Bạn có thể xoay xem quanh, bấm ▶ để xem tiếp."); }
  else { film.narr?.resume(); controls.enabled = false; film.userCam = { p: camera.position.clone(), t: controls.target.clone() }; film.blend = 1; }
  updatePlayBtn();
}
const _p = new THREE.Vector3(), _t = new THREE.Vector3();
function updateFilm(dt) {
  if (!film.on || !film.path) return;
  if (!film.paused) film.t += dt;
  const k = ease(clamp(film.t / film.dur, 0, 1));
  if (film.paused) return;
  film.path.pos.getPointAt(k, _p); film.path.tgt.getPointAt(k, _t);
  if (film.blend > 0 && film.userCam) {
    film.blend = Math.max(0, film.blend - dt / 1.2);
    const b = ease(film.blend);
    _p.lerp(film.userCam.p, b); _t.lerp(film.userCam.t, b);
  }
  camera.position.copy(_p); controls.target.copy(_t); camera.lookAt(_t);
  if (film.t >= film.dur && film.narrDone && film.next) { const n = film.next; film.next = null; n(); }
}

// ---------- Đi bộ trong thành ----------
// ---------- Nhân vật: chú bộ đội dựng bằng mã (không dùng tệp mô hình nào) ----------
// Trang phục theo ảnh tư liệu bộ đội năm 1972: mũ cối đan nan có quân hiệu (nền đỏ, sao vàng), vòng lá ngụy trang và quai mũ;
// áo trấn thủ chần trám khoác ngoài áo vải xắn tay; dây buộc ngang lưng; quần vải; dép cao su; ba lô vải lớn; súng trường báng gỗ.
// Tỉ lệ người thật, cao chừng 1,7 m kể cả mũ, mặt hướng +z. Khung xương: hông → đùi → gối → cổ chân; eo → vai → khuỷu; cổ → đầu.
// Chân và tay đặt bằng IK hai đoạn: bàn chân bám đất khi bước, hai tay luôn nắm súng. Các tư thế hòa vào nhau theo trọng số.
const LEG = { a: 0.39, b: 0.4 }, ARM = { a: 0.29, b: 0.27 }; // đùi, cẳng chân; cánh tay, cẳng tay tới giữa nắm tay (mét)
// kết cấu vẽ bằng canvas, dùng chung cho nhân vật và đồng đội: sợi vải sờn bẩn, áo trấn thủ chần trám, nan mũ đan, khuôn mặt
const SOLDIER_TEX = (() => {
  const r = rng(1972);
  const grainC = (() => {
    const [c, g] = makeCanvas(128), img = g.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) { const v = 200 + r() * 55; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
    for (let k = 0; k < 46; k++) { g.fillStyle = `rgba(70,58,40,${0.05 + r() * 0.08})`; g.beginPath(); g.ellipse(r() * 128, r() * 128, 3 + r() * 14, 2 + r() * 8, r() * 3, 0, 7); g.fill(); }
    return c;
  })();
  const quilt = (() => {
    const [c, g] = makeCanvas(256);
    g.drawImage(grainC, 0, 0, 256, 256);
    g.strokeStyle = "rgba(38,44,24,0.6)"; g.lineWidth = 3;
    for (let k = -256; k <= 256; k += 64) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 256, 256); g.stroke();
      g.beginPath(); g.moveTo(k + 256, 0); g.lineTo(k, 256); g.stroke();
    }
    const t = tex(c, true, 1); t.repeat.set(3, 1.4); return t;
  })();
  const weaveC = (() => {
    const [c, g] = makeCanvas(128);
    g.fillStyle = "#4d3a20"; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      const x = i * 8, y = j * 8, odd = (i + j) % 2;
      g.fillStyle = odd ? "#d9bd85" : "#c6a66b";
      if (odd) { g.fillRect(x + 0.4, y + 0.7, 7.2, 2.8); g.fillRect(x + 0.4, y + 4.5, 7.2, 2.8); }
      else { g.fillRect(x + 0.7, y + 0.4, 2.8, 7.2); g.fillRect(x + 4.5, y + 0.4, 2.8, 7.2); }
    }
    return c;
  })();
  const weave = tex(weaveC, true, 1); weave.repeat.set(9, 2.5);
  const weaveBrim = tex(weaveC, true, 1); weaveBrim.repeat.set(16, 1);
  const face = (() => { // trải quanh khối cầu đầu: chính giữa mặt (hướng +z) ở x = 128, ngang tầm mắt ở y = 124
    const [c, g] = makeCanvas(512, 256), cx = 128;
    g.fillStyle = "#a96f4b"; g.fillRect(0, 0, 512, 256);
    const glow = (x, y, rad, col) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x - rad, y - rad, 2 * rad, 2 * rad); };
    glow(cx - 42, 152, 26, "rgba(165,70,48,0.28)"); glow(cx + 42, 152, 26, "rgba(165,70,48,0.28)");
    glow(cx - 33, 124, 19, "rgba(60,30,18,0.4)"); glow(cx + 33, 124, 19, "rgba(60,30,18,0.4)");
    glow(cx, 198, 36, "rgba(40,28,20,0.22)");
    g.strokeStyle = "#241913"; g.lineWidth = 5; g.lineCap = "round";
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 17, 111); g.quadraticCurveTo(cx + s * 33, 103, cx + s * 49, 110); g.stroke(); }
    for (const s of [-1, 1]) {
      const ex = cx + s * 33;
      g.fillStyle = "#e6d8c4"; g.beginPath(); g.ellipse(ex, 124, 11, 4.3, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#22160e"; g.beginPath(); g.ellipse(ex + s * 1.5, 124, 5.2, 4.3, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#35221a"; g.lineWidth = 2.4; g.beginPath(); g.ellipse(ex, 124.5, 11.6, 4.8, 0, Math.PI, Math.PI * 2); g.stroke();
    }
    g.strokeStyle = "rgba(88,44,26,0.55)"; g.lineWidth = 3;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 6, 130); g.quadraticCurveTo(cx + s * 9, 150, cx + s * 13, 157); g.stroke(); }
    g.fillStyle = "rgba(58,26,16,0.75)";
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 7, 159, 3.6, 2.1, 0, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = "#6a382a"; g.lineWidth = 4; g.beginPath(); g.moveTo(cx - 19, 177); g.quadraticCurveTo(cx, 182, cx + 19, 176); g.stroke();
    g.fillStyle = "rgba(118,58,44,0.5)"; g.beginPath(); g.ellipse(cx, 182, 13, 3.3, 0, 0, Math.PI * 2); g.fill();
    return tex(c, true, 1);
  })();
  return { grainC, grain: tex(grainC, true, 2), quilt, weave, weaveBrim, face };
})();
const SOLDIER_MAT = (() => {
  const K = SOLDIER_TEX, M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...o });
  return {
    shirt: M(0x9c9a78, { map: K.grain }), vest: M(0x6c7852, { map: K.quilt }), pants: M(0x77786a, { map: K.grain }), pack: M(0x78764e, { map: K.grain }),
    strap: M(0x5f5d3e, { map: K.grain }), rope: M(0x86835b), skin: M(0xae7552, { roughness: 0.72 }), face: M(0xffffff, { map: K.face, roughness: 0.72 }),
    hair: M(0x1d1814, { roughness: 0.85 }), straw: M(0xffffff, { map: K.weave, roughness: 0.88 }), brim: M(0xffffff, { map: K.weaveBrim, roughness: 0.88, side: THREE.DoubleSide }),
    sole: M(0x1c1a18, { roughness: 0.6 }), cord: M(0x3b3326), wood: M(0x6d2618, { roughness: 0.42 }), steel: M(0x2c2c2a, { roughness: 0.4, metalness: 0.65 }),
    red: M(0xd2281d, { roughness: 0.45, emissive: 0x3a0603 }), gold: M(0xf3c22a, { roughness: 0.32, metalness: 0.45, emissive: 0x2e2000 }),
    leaf: M(0x4f802b, { side: THREE.DoubleSide, roughness: 0.75 }), leaf2: M(0x3a6820, { side: THREE.DoubleSide, roughness: 0.75 }),
  };
})();
/** Dựng một chú bộ đội: khung xương (các Group) và khối hình gắn vào. lo: bản ít đa giác để nhân bản thành đồng đội. */
function buildSoldier(lo = false) {
  const C = SOLDIER_MAT, r = rng(1973), S = (n) => (lo ? Math.max(3, Math.round(n / 2)) : n);
  const root = new THREE.Group();
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cap = (rad, len, seg = 12) => new THREE.CapsuleGeometry(rad, len, lo ? 2 : 4, S(seg));
  const ball = (seg = 16) => new THREE.SphereGeometry(1, S(seg), Math.max(4, Math.round(S(seg) * 0.7)));
  const sph = (rad, w, h) => new THREE.SphereGeometry(rad, S(w), Math.max(3, S(h)));
  const cyl = (a, b, h, seg) => new THREE.CylinderGeometry(a, b, h, S(seg));
  const torus = (R, t, rs, ts) => new THREE.TorusGeometry(R, t, Math.max(3, S(rs)), S(ts));
  const part = (geo, m, x, y, z, parent, rx = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z); o.rotation.set(rx, 0, rz);
    o.castShadow = o.receiveShadow = true;
    parent.add(o); return o;
  };
  const pivot = (x, y, z, parent) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  // hông (cao 0,88 m): cả người xoay quanh đây khi nằm xuống
  const hips = pivot(0, 0.88, 0, root);
  part(ball(), C.pants, 0, -0.01, 0, hips).scale.set(0.165, 0.11, 0.115);
  // chân: legs[0] là chân phải (phía −x). Ống quần rộng, để hở cổ chân, dép cao su quai chéo
  const legs = [-1, 1].map((sd) => {
    const hip = pivot(0.09 * sd, -0.02, 0, hips);
    part(cap(0.074, 0.26), C.pants, 0, -0.195, 0, hip);
    const knee = pivot(0, -LEG.a, 0, hip);
    part(sph(0.07, 12, 8), C.pants, 0, 0, 0, knee);
    part(cyl(0.064, 0.075, 0.36, 12), C.pants, 0, -0.19, 0, knee);
    const ankle = pivot(0, -LEG.b, 0, knee);
    part(cyl(0.033, 0.036, 0.08, 8), C.skin, 0, 0.03, 0, ankle);
    part(box(0.082, 0.045, 0.2), C.skin, 0, -0.035, 0.045, ankle);
    part(box(0.08, 0.03, 0.05), C.skin, 0, -0.043, 0.16, ankle);
    part(box(0.1, 0.018, 0.255), C.sole, 0, -0.061, 0.05, ankle);
    for (const a of [-0.55, 0.55]) part(box(0.112, 0.012, 0.022), C.sole, 0, -0.011, 0.085, ankle).rotation.y = a;
    part(box(0.106, 0.012, 0.02), C.sole, 0, 0.002, -0.045, ankle);
    return { hip, knee, ankle };
  });
  // thân (eo cao 0,95 m): áo trấn thủ, vai áo, cổ áo, dây buộc ngang lưng, ba lô và quai đeo
  const torso = pivot(0, 0.07, 0, hips);
  const vestShape = [[0.15, -0.05], [0.152, 0.04], [0.158, 0.16], [0.164, 0.28], [0.16, 0.34], [0.142, 0.39], [0.1, 0.425], [0.06, 0.44], [0.001, 0.445]].map(([x, y]) => new THREE.Vector2(x, y));
  part(new THREE.LatheGeometry(vestShape, S(20)), C.vest, 0, 0, 0, torso).scale.set(1.1, 1, 0.72);
  for (const s of [-1, 1]) part(sph(0.056, 12, 8), C.shirt, 0.168 * s, 0.38, 0, torso);
  part(torus(0.056, 0.017, 6, 16), C.shirt, 0, 0.43, 0.004, torso, Math.PI / 2);
  for (const s of [-1, 1]) part(box(0.05, 0.01, 0.055), C.shirt, 0.03 * s, 0.428, 0.062, torso, -0.35, 0.45 * s);
  part(torus(0.152, 0.014, 6, 30), C.rope, 0, 0.005, 0, torso, Math.PI / 2).scale.set(1.1, 0.74, 1);
  part(sph(0.024, 8, 6), C.rope, 0.07, 0.0, 0.112, torso);
  for (const s of [-1, 1]) part(cap(0.008, 0.08, 5), C.rope, 0.07 + 0.012 * s, -0.055, 0.115, torso, 0, 0.15 * s);
  part(cap(0.14, 0.2, 12), C.pack, 0, 0.2, -0.205, torso).scale.set(1.15, 1, 0.62);
  part(box(0.31, 0.13, 0.18), C.pack, 0, 0.38, -0.2, torso, 0.12);
  part(box(0.22, 0.15, 0.05), C.strap, 0, 0.12, -0.3, torso);
  for (const s of [-1, 1]) {
    part(cap(0.05, 0.11, 8), C.pack, 0.175 * s, 0.13, -0.2, torso);
    part(box(0.036, 0.36, 0.012), C.strap, 0.1 * s, 0.24, 0.112, torso, -0.05);
    part(box(0.036, 0.012, 0.21), C.strap, 0.1 * s, 0.432, -0.02, torso);
  }
  // súng trường: gốc ở chỗ tay phải nắm (cổ báng), nòng theo +z, đầu ngắm theo +y
  const rifle = pivot(0, 0, 0, torso);
  part(box(0.042, 0.105, 0.27), C.wood, 0, -0.04, -0.2, rifle, 0.12);
  part(box(0.044, 0.108, 0.012), C.steel, 0, -0.058, -0.335, rifle, 0.12);
  part(box(0.036, 0.046, 0.12), C.wood, 0, -0.006, -0.02, rifle);
  part(box(0.04, 0.05, 0.4), C.wood, 0, -0.004, 0.25, rifle);
  part(box(0.032, 0.042, 0.17), C.steel, 0, 0.028, 0.07, rifle);
  part(cyl(0.0055, 0.0055, 0.06, 6), C.steel, -0.03, 0.03, 0.03, rifle, 0, Math.PI / 2);
  part(sph(0.011, 8, 6), C.steel, -0.06, 0.028, 0.03, rifle);
  part(cyl(0.011, 0.011, 0.44, 8), C.steel, 0, 0.032, 0.42, rifle, Math.PI / 2);
  for (const z of [0.3, 0.44]) part(box(0.046, 0.058, 0.014), C.steel, 0, 0.004, z, rifle);
  part(box(0.006, 0.022, 0.01), C.steel, 0, 0.05, 0.63, rifle);
  // đầu (gốc cổ cao 1,40 m): cổ, mặt, tóc, mũi, tai
  const head = pivot(0, 0.45, 0, torso);
  part(cyl(0.043, 0.048, 0.1, 10), C.skin, 0, 0.03, 0, head);
  part(sph(1, 28, 18), C.face, 0, 0.135, 0.004, head).scale.set(0.079, 0.105, 0.094);
  part(ball(), C.hair, 0, 0.153, -0.012, head).scale.set(0.083, 0.1, 0.094);
  part(ball(10), C.skin, 0, 0.121, 0.095, head).scale.set(0.0095, 0.017, 0.012);
  for (const s of [-1, 1]) part(ball(8), C.skin, 0.08 * s, 0.13, -0.004, head).scale.set(0.011, 0.026, 0.018);
  // mũ cối đan nan, ngả nhẹ ra sau; quân hiệu phía trước; vòng lá ngụy trang; quai mũ vòng dưới cằm
  const hat = pivot(0, 0.216, -0.004, head);
  hat.rotation.x = -0.06;
  part(new THREE.SphereGeometry(0.135, S(24), Math.max(3, S(10)), 0, Math.PI * 2, 0, Math.PI / 2), C.straw, 0, 0, 0, hat).scale.set(1, 0.8, 1.08);
  part(new THREE.CylinderGeometry(0.15, 0.215, 0.05, S(32), 1, true), C.brim, 0, -0.022, 0, hat).scale.set(1, 1, 1.08);
  part(torus(0.215, 0.006, 5, 40), C.cord, 0, -0.047, 0, hat, Math.PI / 2).scale.set(1, 1.08, 1);
  const badge = pivot(0, 0.045, 0.1335, hat);
  badge.rotation.x = -0.56;
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const k = i % 2 ? 0.0075 : 0.019, a = Math.PI / 2 + (i * Math.PI) / 5, x = Math.cos(a) * k, y = Math.sin(a) * k;
    if (i) star.lineTo(x, y); else star.moveTo(x, y);
  }
  part(new THREE.CircleGeometry(0.031, S(28)), C.gold, 0, 0, 0.001, badge);
  part(new THREE.CircleGeometry(0.026, S(28)), C.red, 0, 0, 0.003, badge);
  part(new THREE.ShapeGeometry(star), C.gold, 0, 0, 0.005, badge);
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(0.015, 0.026, 0, 0.058); leafShape.quadraticCurveTo(-0.015, 0.026, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, lo ? 2 : 3), leaves = [[], []], nLeaf = lo ? 18 : 48;
  for (let k = 0; k < nLeaf; k++) { // vòng lá giắt quanh vành mũ, vài lá rủ trên chỏm
    let a = r() * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.5) a += Math.PI * 0.35; // chừa quân hiệu phía trước
    const onBrim = k < (nLeaf * 2) / 3, y = onBrim ? 0 : 0.02 + r() * 0.07;
    const rad = onBrim ? 0.158 + r() * 0.052 : 0.135 * Math.sqrt(Math.max(0, 1 - (y / 0.108) ** 2)) + 0.004;
    const m = new THREE.Matrix4().makeTranslation(Math.sin(a) * rad, onBrim ? 0.006 - 0.77 * (rad - 0.15) : y, Math.cos(a) * rad * 1.08)
      .multiply(new THREE.Matrix4().makeRotationY(a + Math.PI + (r() - 0.5) * 1.6))
      .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2 - (onBrim ? 0.55 + (r() - 0.5) * 0.5 : 0.25 + r() * 0.45)));
    leaves[k % 2].push(leafGeo.clone().applyMatrix4(m));
  }
  part(mergeGeos(leaves[0]), C.leaf, 0, 0, 0, hat); part(mergeGeos(leaves[1]), C.leaf2, 0, 0, 0, hat);
  const strapCurve = new THREE.CatmullRomCurve3([[-0.118, -0.035, 0.012], [-0.075, -0.14, 0.05], [0, -0.183, 0.072], [0.075, -0.14, 0.05], [0.118, -0.035, 0.012]].map((p) => new THREE.Vector3(...p)));
  part(new THREE.TubeGeometry(strapCurve, S(24), lo ? 0.005 : 0.0035, lo ? 3 : 5), C.cord, 0, 0, 0, hat);
  // tay: arms[0] là tay phải. Tay áo xắn quá khuỷu, cẳng tay để trần
  const arms = [-1, 1].map((sd) => {
    const sh = pivot(0.175 * sd, 0.385, 0, torso);
    part(cap(0.047, 0.17), C.shirt, 0, -0.12, 0, sh);
    part(torus(0.045, 0.014, 6, 14), C.shirt, 0, -0.235, 0, sh, Math.PI / 2);
    const el = pivot(0, -ARM.a, 0, sh);
    part(cap(0.037, 0.17, 10), C.skin, 0, -0.115, 0, el);
    part(box(0.062, 0.082, 0.04), C.skin, 0, -0.258, 0.006, el);
    part(cap(0.012, 0.03, 6), C.skin, -0.03 * sd, -0.24, 0.02, el, 0.5);
    return { sh, el };
  });
  return { root, hips, torso, head, legs, arms, rifle };
}
// bóng mờ dưới chân (máy yếu không có bóng đổ), dùng chung cho nhân vật và đồng đội
const BLOB_TEX = (() => {
  const [c, g] = makeCanvas(64), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(0,0,0,0.55)"); grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const blobMat = () => new THREE.MeshBasicMaterial({ map: BLOB_TEX, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const hero = (() => {
  const h = buildSoldier();
  h.root.visible = false;
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMat());
  blob.renderOrder = 1; h.root.add(blob);
  scene.add(h.root);
  return { ...h, blob, phase: 0, t: 0, spd: 0, run: 0, land: 0, w: { dung: 1, khom: 0, ngoi: 0, nam: 0, bay: 0 } };
})();

// ---------- Tư thế ----------
/** Cổ chân khi bước (hệ tọa độ gốc nhân vật): chạm đất trong phần duty của mỗi vòng bước, lùi đúng bằng quãng thân đi để chân không trượt. */
function footAt(t, stride, lift, duty, x, z0 = 0, y0 = 0.07) {
  t -= Math.floor(t);
  if (t < duty) return [x, y0, z0 + stride * (0.5 - t / duty)];
  const s = (t - duty) / (1 - duty), e = s * s * (3 - 2 * s);
  return [x, y0 + lift * Math.sin(Math.PI * s), z0 + stride * (e - 0.5)];
}
// Mỗi tư thế: dy (hông hạ bao nhiêu mét), pitch (cả người ngả tới, nằm là π/2), roll, lean (cúi lưng), twist (xoay thân, âm là vai phải lùi);
// head, hy, hz: cúi, quay, nghiêng đầu; fR, fL: cổ chân phải, trái và kR, kL: hướng đầu gối (hệ gốc nhân vật);
// flat: 1 là bàn chân nằm ngang (flatR, flatL khi hai chân khác nhau);
// rp: chỗ tay phải nắm súng, rd: hướng nòng, ru: hướng đầu ngắm, gl: tay trái nắm cách tay phải bao xa dọc súng (hệ thân);
// hR, hL: tay không nắm súng mà để ở đây (hệ thân); eR, eL: hướng khuỷu tay (hệ thân); look: độ cao máy quay nhìn vào.
const PORT = { rp: [-0.075, 0, 0.17], rd: [0.38, 0.9, 0.14], ru: [0, 0.1, 1], gl: 0.26, eR: [-0.6, -0.5, -0.35], eL: [0.7, -0.4, -0.2] };
// ngắm bắn: thân xoay −0,3 nên nòng lệch +0,3 trong hệ thân là thẳng phía trước; báng tì hõm vai phải, đầu nghiêng áp má (head 0,25, hy 0,2, hz 0,38) thì mắt nằm trên đường ngắm
const AIM = { rp: [0.02, 0.5, 0.4], rd: [0.295, 0.06, 0.953], ru: [0, 1, 0], gl: 0.12, eR: [-1, -0.15, -0.3], eL: [0.15, -1, 0.25] };
const CHEEK = { head: 0.25, hy: 0.2, hz: 0.38 };
const READY = { rp: [-0.06, 0.12, 0.26], rd: [0.15, 0.3, 1], ru: [0, 1, -0.3], gl: 0.26, eR: [-0.7, -0.6, -0.1], eL: [0.7, -0.6, -0.1] }; // súng thủ thế trước bụng
const SLUNG = { rp: [0.1, 0.16, -0.33], rd: [-0.42, 0.9, -0.05], ru: [0, 0, -1], gl: 0.26 }; // súng đeo sau lưng, nòng chếch qua vai phải
const KNEEL = { dy: -0.42, pitch: 0, roll: 0, fR: [-0.11, 0.09, -0.42], fL: [0.13, 0.07, 0.34], kR: [0, -1, 0.7], kL: [0.15, 0.1, 1], flat: 1, flatR: 0, flatL: 1 }; // quỳ gối phải
const HERO_POSES = {
  dung(t, spd, run) { // đứng, đi, chạy (Shift)
    const f = 1.45 + 0.25 * run, duty = 0.42 - 0.09 * run, stride = (spd * duty) / f, lift = Math.min(1, spd / 0.6) * (0.11 + 0.08 * run), a = Math.min(1, spd / 2);
    const s = Math.sin(2 * Math.PI * t), lean = 0.03 + 0.07 * a + 0.1 * run;
    return {
      dy: -(0.025 + 0.02 * run) * a - 0.03 * a * Math.cos(4 * Math.PI * (t - duty / 2)), pitch: 0, roll: -0.07 * a * s, lean, twist: 0.06 * a * s, head: -lean * 0.7,
      fR: footAt(t, stride, lift, duty, -0.1), fL: footAt(t + 0.5, stride, lift, duty, 0.1), kR: [0, 0, 1], kL: [0, 0, 1], flat: 1,
      rp: [PORT.rp[0], PORT.rp[1] + 0.012 * a * Math.cos(4 * Math.PI * t), PORT.rp[2]], rd: PORT.rd, ru: PORT.ru, gl: PORT.gl, eR: PORT.eR, eL: PORT.eL, look: 1.32,
    };
  },
  khom(t, spd) { // đang ngồi mà di chuyển: đi khom, súng chúc xuống
    const f = 1.25, duty = 0.6, stride = (spd * duty) / f, lift = Math.min(1, spd / 0.5) * 0.09, a = Math.min(1, spd);
    return {
      dy: -0.28 - 0.015 * a * Math.cos(4 * Math.PI * t), pitch: 0, roll: -0.05 * a * Math.sin(2 * Math.PI * t), lean: 0.42, twist: 0, head: -0.38,
      fR: footAt(t, stride, lift, duty, -0.13, 0.06), fL: footAt(t + 0.5, stride, lift, duty, 0.13, 0.06), kR: [-0.25, 0, 1], kL: [0.25, 0, 1], flat: 1,
      rp: [-0.06, 0.1, 0.24], rd: [0.15, 0.35, 1], ru: [0, 1, -0.3], gl: 0.26, eR: [-0.7, -0.6, -0.1], eL: [0.7, -0.6, -0.1], look: 0.98,
    };
  },
  ngoi() { // ngồi xếp bằng nghỉ, súng gác ngang đùi
    return {
      dy: -0.74, pitch: 0, roll: 0, lean: 0.12, twist: 0, head: 0.06,
      fR: [0.12, 0.06, 0.26], fL: [-0.12, 0.1, 0.2], kR: [-1, 0.3, 0.35], kL: [1, 0.3, 0.35], flat: 0.6,
      rp: [-0.2, 0.04, 0.24], rd: [1, 0.06, 0.12], ru: [0, 1, 0], gl: 0.26, eR: [-0.8, -0.3, -0.5], eL: [0.8, -0.3, -0.5], look: 0.72,
    };
  },
  nam(t, spd) { // nằm sấp ôm súng; di chuyển thì trườn, gối co so le
    const a = Math.min(1, spd / 0.5), s = Math.sin(2 * Math.PI * t), up = Math.max(0, s) * a, dn = Math.max(0, -s) * a;
    return {
      dy: -0.73, pitch: Math.PI / 2, roll: 0.08 * a * s, lean: -0.18, twist: 0, head: -1.15,
      fR: [-0.16 - 0.16 * up, 0.08, -0.8 + 0.3 * up], fL: [0.16 + 0.16 * dn, 0.08, -0.8 + 0.3 * dn], kR: [-1, -0.2, 0.2], kL: [1, -0.2, 0.2], flat: 0,
      rp: [-0.07, 0.62 + 0.04 * a * s, 0.1], rd: [0.03, 1, 0.18], ru: [0, 0, -1], gl: 0.18, eR: [-0.6, -0.2, 0.8], eL: [0.6, -0.2, 0.8], look: 0.42,
    };
  },
  bay() { // trên không khi nhảy, rơi: co gối
    return {
      dy: 0, pitch: 0, roll: 0, lean: 0.1, twist: 0, head: -0.05,
      fR: [-0.1, 0.34, 0.1], fL: [0.1, 0.22, -0.06], kR: [0, 0, 1], kL: [0, 0, 1], flat: 0.5,
      rp: [-0.075, 0.04, 0.18], rd: PORT.rd, ru: PORT.ru, gl: PORT.gl, eR: PORT.eR, eL: PORT.eL, look: 1.32,
    };
  },
  // Các tư thế dưới đây cho đồng đội năm 1972. time: giây, cho động tác lặp lại (mỗi người lệch nhau một ít).
  xung(t, spd) { // xung phong: chạy cúi người, súng thủ thế trước ngực
    const P = HERO_POSES.dung(t, spd, 1), lean = P.lean + 0.22;
    return Object.assign(P, READY, { lean, head: -lean * 0.75, look: 1.2 });
  },
  ngam() { // đứng bắn qua mặt tường: người xoay nghiêng, chân trái trước, má áp báng súng
    return {
      dy: -0.03, pitch: 0, roll: 0, lean: 0.06, twist: -0.3, ...CHEEK,
      fR: [-0.15, 0.07, -0.14], fL: [0.13, 0.07, 0.18], kR: [-0.3, 0, 1], kL: [0.2, 0, 1], flat: 1, ...AIM, look: 1.32,
    };
  },
  quy() { return { ...KNEEL, lean: 0.1, twist: -0.3, ...CHEEK, ...AIM, look: 0.9 }; },                // quỳ bắn qua bờ thấp
  phong() { return { ...KNEEL, pitch: -0.2, lean: -0.5, twist: -0.3, ...CHEEK, ...AIM, look: 0.9 }; }, // quỳ ngửa người bắn máy bay
  san(t, spd, run, time = 0) { return { ...KNEEL, lean: 0.08, twist: 0, head: 0.05, hy: 0.5 * Math.sin(time * 0.23), ...READY, look: 0.9 }; },     // quỳ thủ thế, nhìn quanh
  trong(t, spd, run, time = 0) { return { ...KNEEL, lean: -0.08, twist: 0, head: -0.6, hy: 0.45 * Math.sin(time * 0.37), ...READY, look: 0.9 }; }, // ngước theo máy bay
  may() { // quỳ sau súng máy phòng không: hai tay nắm tay cầm, ngước theo nòng; súng trường đeo sau lưng
    return { ...KNEEL, dy: -0.4, lean: 0.24, twist: 0, head: -0.45, ...SLUNG, hR: [-0.1, 0.1, 0.4], hL: [0.1, 0.1, 0.4], eR: [-0.9, -0.5, 0], eL: [0.9, -0.5, 0], look: 0.9 };
  },
  quay(t, spd, run, time = 0) { // ngắm pháo: quỳ cạnh khóa nòng, tay phải quay tay quay nâng nòng, tay trái giữ bộ ngắm, mắt nhìn theo nòng; súng trường đeo sau lưng
    const a = time * 2.4;
    return { ...KNEEL, lean: 0.22, twist: 0.1, head: 0.08, ...SLUNG, hR: [-0.06 + 0.05 * Math.cos(a), 0.12 + 0.05 * Math.sin(a), 0.4], hL: [0.1, 0.2, 0.36], eR: [-0.9, -0.5, 0], eL: [0.9, -0.5, 0], look: 0.9 };
  },
  "quan-sat"(t, spd, run, time = 0) { // đứng quan sát: hai tay đưa ống nhòm lên mắt, khuỷu tay dang ra, thân xoay chầm chậm dò mục tiêu; súng đeo sau lưng
    return {
      dy: -0.01, pitch: 0, roll: 0, lean: -0.03, twist: 0.22 * Math.sin(time * 0.31), head: -0.05,
      fR: [-0.12, 0.07, -0.06], fL: [0.13, 0.07, 0.12], kR: [-0.15, 0, 1], kL: [0.15, 0, 1], flat: 1,
      ...SLUNG, hR: [-0.05, 0.585, 0.19], hL: [0.05, 0.585, 0.19], eR: [-0.8, -0.4, 0], eL: [0.8, -0.4, 0], look: 1.32, // tay nắm ống nhòm (BINO_AT)
    };
  },
  "ngoi-dan"(t, spd, run, time = 0) { // ngồi xếp bằng chuẩn bị đạn pháo: hai tay lau quả đạn đặt trên đùi; súng đeo sau lưng
    const w = 0.04 * Math.sin(time * 2.6);
    return { ...HERO_POSES.ngoi(), lean: 0.32, head: 0.35, ...SLUNG, hR: [-0.07 + w, 0.1, 0.3], hL: [0.09 + w, 0.1, 0.3], eR: [-0.8, -0.4, -0.2], eL: [0.8, -0.4, -0.2] };
  },
  nap(t, spd, run, time = 0) { // nạp đạn súng cối: hai tay nâng quả đạn lên miệng nòng rồi thả, lặp lại
    const u = (time / 3) % 1, k = u < 0.55 ? smooth(0, 0.55, u) : 1 - smooth(0.6, 1, u), y = 0.15 + 0.42 * k, z = 0.32 + 0.08 * k;
    return { ...KNEEL, lean: 0.18 - 0.1 * k, twist: 0, head: -0.25 * k, ...SLUNG, hR: [-0.07, y, z], hL: [0.07, y, z], eR: [-0.8, -0.5, 0], eL: [0.8, -0.5, 0], look: 0.9 };
  },
  chi(t, spd, run, time = 0) { // chỉ huy: quỳ một gối, tay trái chỉ về phía trước, thỉnh thoảng phất tay; tay phải cầm súng
    const k = Math.max(0, Math.sin(time * 1.3)) ** 3;
    return {
      ...KNEEL, lean: 0.04, twist: 0.15, head: -0.12, rp: [-0.19, 0.03, 0.14], rd: [0.12, 0.2, 1], ru: [0, 1, 0], gl: 0.26, eR: [-0.6, -0.6, -0.2],
      hL: [0.24, 0.5 + 0.12 * k, 0.5 - 0.06 * k], eL: [1, -0.2, -0.3], look: 0.9,
    };
  },
};
/** Cộng các tư thế theo trọng số; số và véc-tơ ba thành phần đều cộng từng thành phần. hR, hL chỉ tính trong các tư thế có chúng;
 *  hRw, hLw là phần trọng số của các tư thế ấy (phần còn lại tay vẫn nắm súng). */
function blendPoses(list) {
  const out = {};
  let tw = 0, wR = 0, wL = 0;
  for (const [p, w] of list) {
    tw += w;
    for (const k in p) {
      const v = p[k];
      if (Array.isArray(v)) { const o = (out[k] ||= [0, 0, 0]); o[0] += v[0] * w; o[1] += v[1] * w; o[2] += v[2] * w; }
      else out[k] = (out[k] || 0) + v * w;
    }
    if (p.flatR === undefined) { out.flatR = (out.flatR || 0) + p.flat * w; out.flatL = (out.flatL || 0) + p.flat * w; }
    if (p.hR) wR += w;
    if (p.hL) wL += w;
  }
  for (const k in out) {
    const v = out[k], d = k === "hR" ? wR : k === "hL" ? wL : tw;
    if (Array.isArray(v)) { v[0] /= d; v[1] /= d; v[2] /= d; } else out[k] = v / tw;
  }
  out.hRw = wR / tw; out.hLw = wL / tw;
  return out;
}
const _ikD = new THREE.Vector3(), _ikP = new THREE.Vector3(), _ikU = new THREE.Vector3(), _ikZ = new THREE.Vector3(), _ikX = new THREE.Vector3(), _ikY = new THREE.Vector3(), _ikM = new THREE.Matrix4();
/** IK hai đoạn. upper: xương trên (duỗi theo −y khi chưa xoay), mid: khớp giữa gập quanh trục x của nó; rootPos, target, pole cùng hệ tọa độ
 *  với khung cha của upper. bendSign = 1: khớp giữa gập về phía +z của xương trên (khuỷu tay); −1: về phía −z (đầu gối). */
function solveIK(upper, mid, rootPos, target, pole, a, b, bendSign) {
  const d = _ikD.subVectors(target, rootPos), len = clamp(d.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  d.normalize();
  const p = _ikP.copy(pole).addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1).addScaledVector(d, -d.z);
  p.normalize();
  const cosA = clamp((a * a + len * len - b * b) / (2 * a * len), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  const u = _ikU.copy(d).multiplyScalar(cosA).addScaledVector(p, sinA);
  const z = _ikZ.copy(d).multiplyScalar(sinA).addScaledVector(p, -cosA).multiplyScalar(bendSign);
  const y = _ikY.copy(u).negate(), x = _ikX.crossVectors(y, z);
  upper.quaternion.setFromRotationMatrix(_ikM.makeBasis(x, y, z));
  const cosE = clamp((a * a + b * b - len * len) / (2 * a * b), -1, 1);
  mid.rotation.set(-bendSign * (Math.PI - Math.acos(cosE)), 0, 0);
}
const _hT = new THREE.Vector3(), _hP = new THREE.Vector3(), _hX = new THREE.Vector3(), _hY = new THREE.Vector3(), _hZ = new THREE.Vector3();
const _hM = new THREE.Matrix4(), _hInv = new THREE.Matrix4(), _hQ = new THREE.Quaternion(), _hQi = new THREE.Quaternion();
/** Đặt khung xương h (nhân vật chính, hay con rối dùng chung của đồng đội) theo tư thế P. P.kick: súng giật khi vừa bắn (0…1). */
function applyPose(h, P) {
  h.hips.position.set(0, 0.88 + P.dy, 0);
  h.hips.rotation.set(P.pitch, P.roll, 0);
  h.torso.rotation.set(P.lean, P.twist, 0);
  h.head.rotation.set(P.head, P.hy || 0, P.hz || 0);
  h.hips.updateMatrix();
  // chân: đổi đích cổ chân và hướng gối từ hệ gốc sang hệ hông, rồi IK; bàn chân xoay cho nằm ngang theo mặt đất
  _hInv.copy(h.hips.matrix).invert(); _hQi.copy(h.hips.quaternion).invert();
  for (let i = 0; i < 2; i++) {
    const L = h.legs[i];
    solveIK(L.hip, L.knee, L.hip.position, _hT.fromArray(i ? P.fL : P.fR).applyMatrix4(_hInv), _hP.fromArray(i ? P.kL : P.kR).applyQuaternion(_hQi), LEG.a, LEG.b, -1);
    _hQ.copy(h.hips.quaternion).multiply(L.hip.quaternion).multiply(L.knee.quaternion).invert();
    L.ankle.quaternion.identity().slerp(_hQ, clamp((i ? P.flatL : P.flatR) ?? P.flat, 0, 1));
  }
  // súng (giật lùi, hếch nòng khi bắn), rồi hai tay: nắm súng, hoặc để ở hR, hL
  const z = _hZ.fromArray(P.rd).normalize(), y = _hY.fromArray(P.ru);
  y.addScaledVector(z, -y.dot(z)).normalize();
  h.rifle.quaternion.setFromRotationMatrix(_hM.makeBasis(_hX.crossVectors(y, z), y, z));
  h.rifle.position.fromArray(P.rp);
  if (P.kick) { h.rifle.position.addScaledVector(z, -0.05 * P.kick).addScaledVector(y, 0.012 * P.kick); h.rifle.rotateX(-0.13 * P.kick); }
  _hT.copy(h.rifle.position);
  if (P.hR) _hT.lerp(_hP.fromArray(P.hR), P.hRw ?? 1);
  solveIK(h.arms[0].sh, h.arms[0].el, h.arms[0].sh.position, _hT, _hP.fromArray(P.eR), ARM.a, ARM.b, 1);
  _hT.set(0, 0, P.gl).applyQuaternion(h.rifle.quaternion).add(h.rifle.position);
  if (P.hL) _hT.lerp(_hP.fromArray(P.hL), P.hLw ?? 1);
  solveIK(h.arms[1].sh, h.arms[1].el, h.arms[1].sh.position, _hT, _hP.fromArray(P.eL), ARM.a, ARM.b, 1);
}
/** Đặt khung xương nhân vật chính. speed: mét mỗi giây; stance: dung | ngoi | nam; air: đang ở trên không. Trả về tư thế đã trộn. */
function poseHero(dt, speed, stance, air) {
  const h = hero, moving = speed > 0.3;
  h.t += dt;
  const want = air ? "bay" : stance === "nam" ? "nam" : stance === "ngoi" ? (moving ? "khom" : "ngoi") : "dung";
  for (const k in h.w) h.w[k] += ((k === want ? 1 : 0) - h.w[k]) * Math.min(1, dt * (want === "bay" || k === "bay" ? 12 : 6));
  h.spd += (speed - h.spd) * Math.min(1, dt * 8);
  h.run += ((stance === "dung" && speed > WALK_SPEED.dung + 0.8 ? 1 : 0) - h.run) * Math.min(1, dt * 4);
  if (h.spd > 0.05) h.phase += dt * (want === "nam" ? 0.85 : want === "khom" ? 1.25 : 1.45 + 0.25 * h.run);
  h.land = Math.max(0, h.land - dt * 4);
  const list = [];
  for (const k in h.w) if (h.w[k] > 0.001) list.push([HERO_POSES[k](h.phase, h.spd, h.run), h.w[k]]);
  const P = blendPoses(list);
  P.dy -= 0.13 * h.land; P.lean += 0.12 * h.land; // vừa tiếp đất: nhún xuống
  P.lean += Math.sin(h.t * 2.1) * 0.01 * (1 - Math.min(1, h.spd)); // thở
  applyPose(h, P);
  return P;
}

// ---------- Độ cao chỗ đứng: mặt đất đúng như lưới đang vẽ (năm 1972 có hố bom), lũy đất sau tường, mặt cầu qua hào, tường đổ năm 1972 ----------
const groundMeshes = {};
/** Độ cao lưới mặt đất của một thời kỳ (mặc định là thời kỳ đang xem), nội suy theo đúng tam giác của lưới (PlaneGeometry). */
function meshGroundH(x, z, era = state.era) {
  const m = (groundMeshes[era] ||= eraGroups[era].children.find((o) => o.name === "mat-dat"));
  const g = m?.geometry, seg = g?.parameters?.widthSegments;
  if (!seg) return groundH(x, z);
  const p = g.attributes.position, step = PLAN.size / seg, row = seg + 1;
  const fx = clamp((x - PLAN.x0) / step, 0, seg - 1e-6), fz = clamp((z - PLAN.z0) / step, 0, seg - 1e-6);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, Y = (di, dj) => p.getY((j + dj) * row + i + di);
  return u + v <= 1 ? Y(0, 0) + (Y(1, 0) - Y(0, 0)) * u + (Y(0, 1) - Y(0, 0)) * v
    : Y(1, 1) + (Y(0, 1) - Y(1, 1)) * (1 - u) + (Y(1, 0) - Y(1, 1)) * (1 - v);
}
/** Cạnh tường gần (x, z) nhất: số thứ tự cạnh trong LOOP.pts và khoảng cách đo dọc tường. */
function nearestLoop(x, z) {
  const P = LOOP.pts, n = P.length;
  let best = Infinity, bi = 0, bt = 0;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n], ex = b[0] - a[0], ez = b[1] - a[1];
    const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1), d = Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z);
    if (d < best) { best = d; bi = i; bt = t; }
  }
  return { i: bi, s: LOOP.cum[bi] + (LOOP.cum[bi + 1] - LOOP.cum[bi]) * bt };
}
/** Lũy đất dốc phía trong tường (rampBand trong buildWalls): cao nhất sát mặt trong tường (hôm nay: sát bức tường mỏng 1,4 m),
 *  thoải dần tới chân lũy cách mặt ngoài tường T + 12 m; gần cổng không có. */
function rampartH(x, z, era = state.era) {
  const d = -sdOutline(x, z), d0 = era === "nay" ? 1.4 : T;
  if (!(d > d0 - 0.5 && d < T + 12)) return -Infinity;
  const { i, s } = nearestLoop(x, z), n = LOOP.pts.length;
  if (LOOP.gap[i] || LOOP.gap[(i - 1 + n) % n] || LOOP.gap[(i + 1) % n]) return -Infinity;
  const top = era === "nguyen" ? WALL_H - 0.1 : era === "1972" ? ramp72(s) ?? 0 : 1.7;
  return top * clamp((T + 12 - d) / (T + 12 - d0), 0, 1);
}
/** Mặt cầu qua hào trước mỗi cổng (bridge trong buildWalls): cao 0,9 m; năm 1972 cầu gãy, đoạn ngoài sụp nghiêng. */
function bridgeH(x, z, era = state.era) {
  for (const g of GATES) {
    const dx = x - g.x, dz = z - g.z, along = dx * g.ox + dz * g.oz, side = Math.abs(dx * g.ax + dz * g.az);
    if (side > 4 || along < 4 || along > 46) continue;
    if (era !== "1972" || along <= 19) return 0.9;
    return along >= 30 && along <= 44 ? -0.1 - (along - 37) * 0.12 : null;
  }
  return null;
}
/** Mặt tường đổ năm 1972 nếu (x, z) ở trên dải tường còn đứng: độ cao đỉnh tường (như wall72), không thì null. */
function wallTop72(x, z) {
  const sd = sdOutline(x, z);
  return sd < 0.05 && sd > -T - 0.05 ? wall72(nearestLoop(x, z).s) : null;
}
/** Độ cao chân người đứng ở (x, z) trong thời kỳ era (mặc định là thời kỳ đang xem): bậc thang, sân thượng, lòng hầm của Đài tưởng niệm
 *  (walkSurface) đi trước; năm 1972 đứng được trên mảng tường đổ. */
function standY(x, z, era = state.era) {
  const w = era === state.era ? walkSurface(x, z) : null;
  if (w && w.h !== undefined) return w.h;
  let y = meshGroundH(x, z, era);
  const r = rampartH(x, z, era);
  if (r > y) y = r;
  const b = bridgeH(x, z, era);
  if (b !== null && b > y) y = b;
  if (era === "1972") { const t = wallTop72(x, z); if (t !== null && t > y) y = t; }
  return y;
}

// ---------- Đồng đội năm 1972: nhân bản chú bộ đội ----------
// Đồng đội cùng hình với nhân vật (bản ít đa giác hơn), vẽ bằng InstancedMesh: mỗi khúc xương một khối cho mỗi loại vật liệu, cả đội chừng
// hai mươi lần vẽ, không đổ bóng (có bóng mờ dưới chân). Một con rối dùng chung được đặt tư thế cho từng người rồi chép ma trận các khúc xương
// sang bản sao của người ấy; người ở xa ít khi phải đặt lại. Kíp lính ở pháo, pháo cao xạ, súng cối, súng máy (milCrewSpots); bộ đội giữ từng
// mảng tường, dày quanh Cổng Tiền; trong chiến hào (FRONT.trenches) và hố bom lớn; hai tổ chạy đổi chỗ, dừng lại bắn máy bay trước Cổng Tiền;
// người chỉ huy; người đứng, quỳ bắn trên bốn pháo đài góc; các tổ xung kích chạy lên trận (placeAssault). Máy yếu ít người hơn. Vị trí do mô
// hình tự đặt, không phải vị trí có thật. bast: số người trên pháo đài có thẻ "Pháo đài góc" và trên mỗi pháo đài khác.
const SQUAD = SOFT ? { max: 26, band: 60, step: [10, 13], team: 2, bast: [2, 0] } : LOW ? { max: 62, band: 100, step: [8, 11], team: 3, bast: [3, 1] }
  : { max: 158, band: 150, step: [6, 8.5], team: 4, bast: [6, 4] };
const FIRE_POSE = { quy: 1, ngam: 1, nam: 1, phong: 1 }, ANIM_POSE = { san: 1, trong: 1, nap: 1, chi: 1, quay: 1, "quan-sat": 1, "ngoi-dan": 1 };
let squad = null;
const ground72 = (x, z) => standY(x, z, "1972");
/** Gộp các khối, giữ chỉ số đỉnh, có cả màu từng đỉnh. */
function mergeColored(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry(), idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
  for (const [k, size] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3]]) {
    const arr = new Float32Array(nv * size);
    let o = 0;
    for (const g of list) { const a = g.attributes[k]; if (a) arr.set(a.array, o * size); o += g.attributes.position.count; }
    out.setAttribute(k, new THREE.BufferAttribute(arr, size));
  }
  let o = 0, j = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[j++] = g.index.getX(i) + o;
    else for (let i = 0; i < n; i++) idx[j++] = i + o;
    o += n;
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
/** Bộ khối dùng chung: hình chú bộ đội ít đa giác gộp theo khúc xương và loại vật liệu; con rối chỉ còn lại khung xương. */
function soldierKit() {
  const pup = buildSoldier(true), C = SOLDIER_MAT, K = SOLDIER_TEX;
  const bones = [pup.hips, pup.torso, pup.head, pup.rifle, ...pup.legs.flatMap((l) => [l.hip, l.knee, l.ankle]), ...pup.arms.flatMap((a) => [a.sh, a.el])];
  const kindOf = (m) => (m === C.vest ? "ao" : m === C.straw || m === C.brim ? "non" : m === C.face ? "mat" : m === C.leaf || m === C.leaf2 ? "la" : m.map ? "vai" : "tron");
  const parts = new Map(), inv = new THREE.Matrix4(), rel = new THREE.Matrix4(), meshes = [];
  pup.root.updateMatrixWorld(true);
  pup.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    let b = o.parent;
    while (!bones.includes(b)) b = b.parent;
    const kind = kindOf(o.material), key = `${bones.indexOf(b)}-${kind}`, map = o.material.map, c = o.material.color, g = o.geometry.clone();
    g.applyMatrix4(rel.multiplyMatrices(inv.copy(b.matrixWorld).invert(), o.matrixWorld));
    const uv = g.attributes.uv, n = g.attributes.position.count, col = new Float32Array(n * 3);
    if (map && uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * map.repeat.x, uv.getY(i) * map.repeat.y); // độ lặp của vân ghi thẳng vào tọa độ ảnh
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (!parts.has(key)) parts.set(key, { bone: b, kind, list: [] });
    parts.get(key).list.push(g);
    o.removeFromParent(); o.geometry.dispose();
  }
  const mk = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, vertexColors: true, ...o });
  const M = { vai: mk({ map: tex(K.grainC) }), tron: mk({ roughness: 0.75 }), ao: mk({ map: tex(K.quilt.image) }), non: mk({ map: tex(K.weave.image), side: THREE.DoubleSide }), mat: mk({ map: K.face, roughness: 0.72 }), la: mk({ roughness: 0.75, side: THREE.DoubleSide }) };
  return { pup, parts: [...parts.values()].map((p) => ({ bone: p.bone, geo: mergeColored(p.list), mat: M[p.kind] })) };
}
/** Chỗ trống trong thành, sau chân lũy: không vướng ụ pháo, xác xe (spots: milSpots()), công sự, gốc cây, nhà đổ. */
function freeIn(x, z, pad, spots) {
  return sdOutline(x, z) < -(T + 13) && !spots.some(([px, pz, rr]) => Math.hypot(x - px, z - pz) < rr + pad)
    && !L.bunkers.some((b) => ((x - b.x) / (4.2 * b.s + pad)) ** 2 + ((z - b.z) / (3.2 * b.s + pad)) ** 2 < 1)
    && !L.stumps.some((t) => Math.hypot(x - t.x, z - t.z) < 0.6 * t.s + pad) && !L.bare.some((t) => Math.hypot(x - t.x, z - t.z) < 0.4 * t.s + pad)
    && !L.ruinsIn.some((q) => { const dx = x - q.x, dz = z - q.z, c = Math.cos(q.rot), sn = Math.sin(q.rot); return Math.abs(dx * c - dz * sn) < q.w * 0.65 + pad && Math.abs(dx * sn + dz * c) < q.d * 0.65 + pad; })
    && !clutterAt(x, z, pad);
}
/** Gạch vụn, tôn, chân tháp thép năm 1972 (L.clutter, ghi trong buildWalls) chia ô 8 m để tra nhanh: tâm vật nằm trong ba ô quanh điểm, r + pad < 8 m. */
let clutterGrid = null;
function clutterAt(x, z, pad) {
  const key = (i, j) => (i + 500) * 1000 + j + 500;
  if (!clutterGrid) {
    clutterGrid = new Map();
    for (const q of L.clutter || []) {
      const k = key(Math.floor(q.x / 8), Math.floor(q.z / 8));
      if (!clutterGrid.has(k)) clutterGrid.set(k, []);
      clutterGrid.get(k).push(q);
    }
  }
  const ci = Math.floor(x / 8), cj = Math.floor(z / 8);
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
    for (const q of clutterGrid.get(key(i, j)) || []) if (Math.hypot(x - q.x, z - q.z) < q.r + pad) return true;
  }
  return false;
}
/** Có trụ gạch trên mặt tường đổ năm 1972 (L.pillars) cách mép trụ dưới gap mét không: người đứng, nằm trên tường né ra kẻo súng, người lẫn vào trụ. */
const pillarNear = (x, z, gap) => (L.pillars || []).some((q) => Math.hypot(x - q.x, z - q.z) < q.r + gap);
/** Danh sách đồng đội: chỗ, hướng, tư thế. Phải bớt người thì giữ người gần Cổng Tiền (chỗ bắt đầu nhập vai) và kíp lính trước. */
function placeSquad() {
  const r = rng(1975), spots = milSpots(), st = DATA.walkStart?.at || [0, 0, 236], sx = st[0], sz = st[2];
  const gate = GATES.reduce((a, g) => (Math.hypot(g.x - sx, g.z - sz) < Math.hypot(a.x - sx, a.z - sz) ? g : a)), outA = Math.atan2(gate.ox, gate.oz);
  const free = (x, z, pad = 0.8) => freeIn(x, z, pad, spots);
  const mk = (x, z, ry, pose, o = {}) => ({
    x, z, ry, pose, y: null, tilt: 0, fire: Boolean(FIRE_POSE[pose]), t: 0.5 + r() * 5, shots: 2 + Math.floor(r() * 6), kick: 0, off: r() * 40, run: null, dirty: true,
    mz: new THREE.Vector3(), md: new THREE.Vector3(0, 0, 1), d0: Math.hypot(x - sx, z - sz), ...o,
  });
  const T1 = [], T2 = [], T3 = [], T4 = [], TB = [], TG = [];
  // giữ tường: sau mảng tường cao ngang ngực thì đứng hay quỳ bắn qua mặt tường; tường thấp hơn dốc lũy hay sập hẳn thì nằm trên dốc lũy;
  // tường cao quá thì nằm trên mặt tường (nhìn từ trên cao mới thấy) hay quỳ dưới chân tường bắn máy bay, canh chừng. Ai cũng quay ra ngoài thành.
  const wallMan = (list, s) => {
    const p = loopPoint(s);
    if (p.gap || gateDist(s) < 16 || LOOP.cum.some((c) => loopGap(c, s) < 3)) return;
    const top = wall72(s), at = (d) => [p.x + p.ix * d, p.z + p.iz * d], [x1, z1] = at(T + 0.75), rel = top === null ? -1 : top - ground72(x1, z1);
    const [pose, d, y] = rel < 0.3 ? ["nam", T + 1.9, null] : rel < 0.85 ? ["quy", T + 0.85, null] : rel < 1.35 ? ["ngam", T + 0.75, null]
      : r() < 0.5 && !pillarNear(...at(2.6), 1.4) ? ["nam", 2.6, top] : [["phong", "phong", "san", "trong"][Math.floor(r() * 4)], T + 1.1, null];
    const [x, z] = at(d);
    if (-sdOutline(x, z) < d - 0.4) return; // góc lõm: chỗ này đã thuộc dải tường của cạnh bên
    if (TB.some((q) => Math.hypot(q.x - x, q.z - z) < 2.5)) return; // đã có người đứng trên pháo đài
    list.push(mk(x, z, Math.atan2(-p.ix, -p.iz) + (r() - 0.5) * 0.25, pose, { y, kind: "tuong" }));
  };
  for (let s = gate.s - SQUAD.band; s < gate.s + SQUAD.band; s += lerp(SQUAD.step[0], SQUAD.step[1], r())) wallMan(T1, s);
  // giữ cổng: hai người đứng bắn ra qua lòng cổng (khối cổng sâu tới 10 m phía trong mặt ngoài tường), một người quỳ phía trước
  for (const [l, f, pose] of [[-1.7, 11.7, "ngam"], [1.8, 12, "ngam"], [0.2, 10.8, "quy"]]) {
    T1.push(mk(gate.x + gate.ax * l - gate.ox * f, gate.z + gate.az * l - gate.oz * f, outA + (r() - 0.5) * 0.1, pose, { kind: "cong" }));
  }
  // người chỉ huy quỳ sau tuyến giữ tường gần cổng
  {
    const s = gate.s + (r() < 0.5 ? 1 : -1) * 27, p = loopPoint(s);
    if (!p.gap) T1.push(mk(p.x + p.ix * (T + 5), p.z + p.iz * (T + 5), Math.atan2(-p.ix, -p.iz), "chi", { kind: "chi-huy" }));
  }
  // hai tổ chạy đổi chỗ trước mặt người nhập vai: chạy, dừng quỳ bắn máy bay hay quỳ thủ thế rồi chạy tiếp, theo vòng khép kín
  // (l: sang ngang, f: vào trong thành, tính từ chỗ bắt đầu; mỗi điểm dừng: giây, tư thế)
  const W = (l, f) => [sx + gate.ax * l - gate.ox * f, sz + gate.az * l - gate.oz * f];
  const FORM = [[0, 0], [1.6, 1.2], [-1.5, 1.4], [0.3, 2.7]].slice(0, SQUAD.team);
  const segFree = (a, b, pad) => { const len = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t <= len; t += 1) if (!free(lerp(a[0], b[0], t / len), lerp(a[1], b[1], t / len), pad)) return false; return true; };
  [
    [[-16, 42, 2, "san"], [-20, 16, 5.5, "phong"], [-8, 10, 4.5, "phong"], [-6, 30, 2.2, "san"]],
    [[14, 38, 2.4, "san"], [20, 13, 5, "phong"], [7, 8, 5, "phong"], [5, 26, 1.8, "san"]],
  ].forEach((wp, ti) => {
    for (const [dl, df] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -4], [10, 6], [-10, 6], [12, -3], [-12, -3]]) {
      const pts = wp.map(([l, f]) => W(l + dl, f + df)), off = FORM.map(([l, f]) => [gate.ax * l - gate.ox * f, gate.az * l - gate.oz * f]);
      if (!off.every(([ox, oz]) => pts.every((p, i) => { const q = pts[(i + 1) % pts.length]; return segFree([p[0] + ox, p[1] + oz], [q[0] + ox, q[1] + oz], 0.7); }))) continue;
      off.forEach(([ox, oz], k) => {
        const path = pts.map(([x, z], i) => {
          const [nx, nz] = pts[(i + 1) % pts.length];
          return { x: x + ox, z: z + oz, stop: wp[i][2], pose: wp[i][3], face: wp[i][3] === "phong" ? outA + (r() - 0.5) * 0.9 : Math.atan2(nx - x, nz - z) };
        });
        T1.push(mk(path[0].x, path[0].z, path[0].face, path[0].pose, { kind: "chay", run: { path, i: 0, wait: path[0].stop + k * 0.45 + ti * 1.7, w: 0, v: 0, spd: 4.6 + r() * 0.8, phase: r(), face: path[0].face } }));
      });
      break;
    }
  });
  // kíp lính ở các ụ: người đầu tiên của mỗi ụ đi trước, người khác ở gần chỗ bắt đầu cũng vậy
  if (typeof milCrewSpots === "function") {
    const per = { phao: 4, "cao-xa": 2, coi: 2, "sung-may": 2 }, ROLE = { phao: ["quay", "nap", "quan-sat", "ngoi-dan"], "cao-xa": ["trong", "trong"], coi: ["nap", "san"], "sung-may": ["may", "trong"] }, seen = {};
    for (const c of milCrewSpots()) {
      const k = (seen[c.kind] = (seen[c.kind] ?? -1) + 1) % (per[c.kind] || 1), pose = ROLE[c.kind]?.[k] || "san";
      let { x, z, ry } = c;
      if (pose === "may") { x += Math.sin(ry) * 0.2; z += Math.cos(ry) * 0.2; } // xích lên cho tay tới tay cầm súng máy
      if (pose === "nap" && c.kind === "coi") { // đứng cạnh miệng nòng súng cối, phía người ấy đang đứng, quay vào nòng
        const m = MIL.mortars.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)), mr = Math.atan2(m.x, m.z), cs = Math.cos(mr), sn = Math.sin(mr);
        const side = (x - m.x) * cs - (z - m.z) * sn < 0 ? -1 : 1, px = side * 0.47, pz = 0.73;
        x = m.x + px * cs + pz * sn; z = m.z - px * sn + pz * cs; ry = mr - (side * Math.PI) / 2;
      }
      const s = mk(x, z, ry, pose, { kind: c.kind });
      (c.kind === "phao" ? TG : k === 0 || s.d0 < 170 ? T2 : T4).push(s); // mỗi khẩu pháo luôn đủ kíp bốn người
    }
  }
  // trong hố bom lớn: quỳ bắn máy bay, ngước theo máy bay hay thủ thế, quay ngang theo vách hố cho chân bám dốc
  for (const c of bigCraters) {
    if (sdOutline(c.x, c.z) > -(T + 18)) continue;
    const a0 = r() * Math.PI * 2;
    for (let j = 0; j < (c.r > 7.5 ? 2 : 1); j++) {
      const a = a0 + j * 2.3, x = c.x + Math.sin(a) * c.r * 0.6, z = c.z + Math.cos(a) * c.r * 0.6;
      if (!free(x, z, 0.5)) continue;
      const s = mk(x, z, a + Math.PI / 2, ["phong", "phong", "trong", "san"][Math.floor(r() * 4)], { kind: "ho-bom" });
      (s.d0 < 150 ? T1 : T4).push(s);
    }
  }
  // trên bốn pháo đài góc: đứng hay quỳ bắn trên mặt tường đổ, quay ra ngoài, cách mũi pháo đài 10–90 m; pháo đài có thẻ "Pháo đài góc" đông người hơn
  const pd = (DATA.hotspots || []).find((h) => h.id === "phao-dai")?.at;
  for (const [cx, cz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    const tx = cx * (H + BAST.d), tz = cz * (H + BAST.d), vi = LOOP.pts.findIndex((q) => Math.hypot(q[0] - tx, q[1] - tz) < 0.5);
    const want = vi < 0 ? 0 : SQUAD.bast[pd && Math.hypot(tx - pd[0], tz - pd[2]) < 60 ? 0 : 1];
    for (let k = 0, tries = 0; k < want && tries < 32; tries++) {
      const s = LOOP.cum[vi] + (tries % 2 ? 1 : -1) * (10 + Math.floor(tries / 2) * 6 + r() * 3), top = wall72(s);
      if (top === null || top < 1) continue;
      const p = loopPoint(s), d = 2.6 + r() * 1.2, x = p.x + p.ix * d, z = p.z + p.iz * d;
      if (TB.some((q) => Math.hypot(q.x - x, q.z - z) < 4) || pillarNear(x, z, 1.4)) continue; // né trụ gạch trên mặt tường
      TB.push(mk(x, z, Math.atan2(-p.ix, -p.iz) + (r() - 0.5) * 0.3, r() < 0.7 ? "ngam" : "quy", { y: top, kind: "phao-dai" }));
      k++;
    }
  }
  // phần còn lại: rải đều dọc tường và trong chiến hào ngoài thành
  const rem = SQUAD.max - T1.length - T2.length - TB.length;
  if (rem > 0) {
    const nWall = Math.round(rem * 0.4), span = LOOP.len - 2 * SQUAD.band;
    for (let k = 0; k < nWall; k++) wallMan(T3, gate.s + SQUAD.band + ((k + 0.5) * span) / nWall);
    const tr = typeof FRONT === "object" && Array.isArray(FRONT.trenches) ? FRONT.trenches : [], nTr = Math.min(tr.length, Math.round(rem * 0.4));
    for (let k = 0; k < nTr; k++) {
      const [[px, pz], [qx, qz]] = tr[Math.floor(((k + 0.5) * tr.length) / nTr)], len = Math.hypot(qx - px, qz - pz) || 1, mx = (px + qx) / 2, mz = (pz + qz) / 2;
      let nx = -(qz - pz) / len, nz = (qx - px) / len;
      if (sdOutline(mx + nx, mz + nz) < sdOutline(mx - nx, mz - nz)) { nx = -nx; nz = -nz; } // quay ra phía ngoài thành
      T3.push(mk(mx + nx * 0.3, mz + nz * 0.3, Math.atan2(nx, nz), r() < 0.8 ? "quy" : "san", { kind: "chien-hao" }));
    }
  }
  const near = (a, b) => a.d0 - b.d0;
  const keep = [...T1.sort(near), ...T2.sort(near)].slice(0, SQUAD.max - TB.length); // máy yếu vẫn có người trên pháo đài
  return [...keep, ...TB, ...TG, ...T3, ...T4.sort(near)].slice(0, SQUAD.max + TG.length); // kíp pháo (TG) tính ngoài SQUAD.max
}
const _sqE = new THREE.Euler(0, 0, 0, "YXZ"), _sqQ = new THREE.Quaternion(), _sqP = new THREE.Vector3(), _sqS = new THREE.Vector3(), _sqM = new THREE.Matrix4();
/** Đặt tư thế người thứ i rồi chép ma trận các khúc xương sang bản sao của người ấy; nhớ chỗ, hướng đầu nòng để bắn. */
function poseSoldier(i, s, time) {
  const Q = squad, pup = Q.pup, R = s.run, still = () => HERO_POSES[s.pose](0, 0, 0, time + s.off);
  let P;
  if (R && R.w > 0.001) { const run = HERO_POSES.xung(R.phase, R.v); P = R.w > 0.999 ? run : blendPoses([[run, R.w], [still(), 1 - R.w]]); }
  else P = still();
  P.kick = s.kick;
  pup.root.position.set(s.x, s.y, s.z);
  pup.root.rotation.set(s.tilt, s.ry, 0, "YXZ");
  applyPose(pup, P);
  pup.root.updateMatrixWorld(true);
  for (let k = 0; k < Q.meshes.length; k++) Q.meshes[k].setMatrixAt(i, Q.bones[k].matrixWorld);
  s.mz.set(0, 0.032, 0.66).applyMatrix4(pup.rifle.matrixWorld);
  s.md.set(0, 0, 1).transformDirection(pup.rifle.matrixWorld);
  const lie = s.pose === "nam" && !(R && R.w > 0.5), f = lie ? 0.1 : 0;
  _sqM.compose(_sqP.set(s.x + Math.sin(s.ry) * f, s.y + 0.03, s.z + Math.cos(s.ry) * f), _sqQ.setFromEuler(_sqE.set(s.tilt, s.ry, 0)), _sqS.set(lie ? 0.8 : 0.7, 1, lie ? 2 : 0.7));
  Q.blob.setMatrixAt(i, _sqM);
  if (s.bino !== undefined) Q.bino.setMatrixAt(s.bino, _sqM.multiplyMatrices(pup.head.matrixWorld, BINO_AT));
}
/** Ống nhòm: hai ống tròn nối nhau, trục theo +z; BINO_AT đặt nó trước mắt (hệ khúc đầu). */
function binoGeo() {
  const tube = () => new THREE.CylinderGeometry(0.029, 0.033, 0.13, 8).rotateX(Math.PI / 2);
  return mergeGeos([tube().translate(-0.034, 0, 0), tube().translate(0.034, 0, 0), new THREE.BoxGeometry(0.05, 0.028, 0.06)]);
}
const BINO_AT = new THREE.Matrix4().makeTranslation(0, 0.14, 0.165);
function buildSquad() {
  const list = placeSquad(), { men, groups } = placeAssault(list), { pup, parts } = soldierKit(), g72 = eraGroups[1972];
  list.push(...men);
  const n = list.length;
  const meshes = parts.map((p) => {
    const m = new THREE.InstancedMesh(p.geo, p.mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.receiveShadow = true; m.name = "dong-doi";
    g72.add(m);
    return m;
  });
  const blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMat(), n);
  blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  blob.frustumCulled = false; blob.renderOrder = 1; g72.add(blob);
  const nb = list.reduce((k, s) => (s.pose === "quan-sat" ? ((s.bino = k), k + 1) : k), 0); // người đứng quan sát cầm ống nhòm
  const bino = new THREE.InstancedMesh(binoGeo(), new THREE.MeshStandardMaterial({ color: 0x23241e, roughness: 0.45, metalness: 0.35 }), Math.max(1, nb));
  bino.count = nb; bino.instanceMatrix.setUsage(THREE.DynamicDrawUsage); bino.frustumCulled = false; g72.add(bino);
  squad = { list, pup, bones: parts.map((p) => p.bone), meshes, blob, bino, frame: 0, ammo: 6, dust: 0, groups };
  for (const s of list) {
    if (s.y !== null) continue; // người nằm trên mặt tường đã có độ cao
    s.y = ground72(s.x, s.z);
    if (s.pose === "nam") { // nằm trên dốc: ngóc đầu hay chúc xuống theo mặt đất
      const fx = Math.sin(s.ry), fz = Math.cos(s.ry);
      s.tilt = -Math.atan2(ground72(s.x + fx * 0.95, s.z + fz * 0.95) - ground72(s.x - fx * 0.8, s.z - fz * 0.8), 1.75);
    }
  }
  list.forEach((s, i) => poseSoldier(i, s, 0));
  for (const m of [...meshes, blob]) m.instanceMatrix.needsUpdate = true;
}
/** Tổ chạy: chạy tới điểm kế tiếp, tới nơi thì quỳ xuống (bắn máy bay hay thủ thế) chừng ấy giây rồi chạy tiếp. */
function runStep(s, dt) {
  const R = s.run, W = R.path[R.i];
  if (R.wait > 0) {
    R.wait -= dt; R.w = Math.max(0, R.w - dt * 4);
    s.ry += angDiff(R.face, s.ry) * Math.min(1, dt * 6);
    if (R.wait <= 0) { R.i = (R.i + 1) % R.path.length; s.fire = false; }
    return;
  }
  const dx = W.x - s.x, dz = W.z - s.z, dist = Math.hypot(dx, dz);
  R.w = Math.min(1, R.w + dt * 3); R.v = R.spd * R.w;
  const step = R.v * dt;
  if (dist <= step + 0.02) {
    s.x = W.x; s.z = W.z; s.pose = W.pose; R.face = W.face; R.wait = W.stop + Math.random() * 1.5;
    s.fire = Boolean(FIRE_POSE[W.pose]); s.t = 0.4 + Math.random(); s.shots = 2 + Math.floor(Math.random() * 3);
  } else {
    s.x += (dx / dist) * step; s.z += (dz / dist) * step;
    s.ry += angDiff(Math.atan2(dx, dz), s.ry) * Math.min(1, dt * 8);
  }
  R.phase += dt * 1.7 * R.w;
  s.y = ground72(s.x, s.z);
}
// Tổ xung kích. Trong thành: mỗi tổ từ chỗ tập kết giữa thành xông lên chân lũy theo lối vọt tiến (nửa tổ chạy, nửa tổ quỳ, nằm hay bắn
// máy bay yểm trợ rồi đổi phiên), giữ chân lũy một lúc rồi chạy về và lại xông lên. Ngoài thành: tổ chạy hàng dọc trên dải đất giữa hào
// nước và chiến hào, nhảy qua bờ bao cát vào chiến hào quỳ bắn ra ngoài, lát sau chuyển sang đoạn chiến hào kia. gate: cổng làm mốc;
// off: lệch dọc tường so với cổng (m, tổ trong thành); a, b: hai đoạn chiến hào (tổ ngoài thành; chiến hào chỉ có ở x > FRONT.landX).
// Tổ nào không đủ chỗ trống thì bỏ, lấy tổ sau. Đường chạy do mô hình tự tìm, không phải đường tiến có thật.
const ASSAULT = SOFT ? { per: 5, n: 2 } : LOW ? { per: 7, n: 3 } : { per: 8, n: 7 };
const ASSAULT_SPECS = [
  { gate: "tien", off: 62 }, { gate: "tien", a: 30, b: 140 }, { gate: "tien", off: -70 }, { gate: "ta", a: 40, b: 150 },
  { gate: "ta", off: -70 }, { gate: "tien", off: -128 }, { gate: "tien", a: -18, b: -82 }, { gate: "hau", off: 60 },
];
const STRIP = MOAT_OUT + 2.6; // dải đất ngoài thành: cách mặt ngoài tường 42,6 m, giữa mép hào nước và bờ trong chiến hào
const MID_POSES = ["san", "san", "nam", "nam", "phong", "trong"]; // dừng giữa đường khi vọt tiến trong thành
const pickOf = (r, a) => a[Math.floor(r() * a.length)];
/** Đặt các tổ xung kích, tránh người đã đứng sẵn (taken) và đường chạy của hai tổ chạy đổi chỗ. Mỗi người một đường riêng: trong thành là
 *  đoạn thẳng từ chỗ tập kết tới chân lũy; ngoài thành là chiến hào → dải đất → dải đất → chiến hào. */
function placeAssault(taken) {
  const r = rng(1979), spots = milSpots(), men = [], groups = [], cell = new Map();
  const mark = (x, z) => { const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(x, z); };
  const crowd = (x, z, rr) => {
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = cell.get(`${cx + i},${cz + j}`);
      if (a) for (let k = 0; k < a.length; k += 2) if (Math.hypot(a[k] - x, a[k + 1] - z) < rr) return true;
    }
    return false;
  };
  const markPath = (pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
      for (let t = 0; t <= len; t += 1.5) mark(lerp(ax, bx, t / len), lerp(az, bz, t / len));
    }
  };
  for (const s of taken) {
    if (s.run) { const P = s.run.path.map((w) => [w.x, w.z]); markPath([...P, P[0]]); } else mark(s.x, s.z);
  }
  const segOk = (A, B, ok) => {
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    for (let t = 0; t <= len; t += 0.8) if (!ok(lerp(A[0], B[0], t / len), lerp(A[1], B[1], t / len))) return false;
    return true;
  };
  const shrub = (x, z, pad) => L.stumps.some((t) => Math.hypot(x - t.x, z - t.z) < 0.6 * t.s + pad) || L.bare.some((t) => Math.hypot(x - t.x, z - t.z) < 0.4 * t.s + pad);
  const outOk = (x, z) => !spots.some(([px, pz, rr]) => Math.hypot(x - px, z - pz) < rr + 1.5) && !shrub(x, z, 0.5) && !crowd(x, z, 1.3)
    && !GATES.some((g) => { const dx = x - g.x, dz = z - g.z; return Math.abs(dx * g.ax + dz * g.az) < 13 && dx * g.ox + dz * g.oz > 0; });
  /** Chỗ đứng trong lòng chiến hào gần điểm cách mặt ngoài tường FRONT.ring mét, ở khoảng s dọc tường (lệch 0,3 m về bờ ngoài); null nếu ở đó không có hào. */
  const trenchAt = (s) => {
    const p = loopPoint(s), x = p.x - p.ix * FRONT.ring, z = p.z - p.iz * FRONT.ring;
    let best = null, bd = 3.5;
    for (const [[ax, az], [bx, bz]] of FRONT.trenches) {
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0.15, 0.85);
      const qx = ax + ex * t, qz = az + ez * t, d = Math.hypot(qx - x, qz - z);
      if (d >= bd) continue;
      const l = Math.sqrt(l2), sg = ez * p.ix - ex * p.iz < 0 ? -1 : 1; // pháp tuyến (-ez, ex) quay ra ngoài thành
      bd = d; best = [qx - (ez * sg * 0.3) / l, qz + (ex * sg * 0.3) / l];
    }
    return best;
  };
  for (const spec of ASSAULT_SPECS) {
    if (groups.length >= ASSAULT.n) break;
    const gate = GATES.find((g) => g.side === spec.gate);
    if (!gate) continue;
    const per = ASSAULT.per, J = Array.from({ length: per }, () => [r(), r()]), inside = spec.off !== undefined;
    let best = [];
    if (inside) {
      search: for (const dc of [0, 8, -8, 16, -16, 24, -24, 32, -32, 40, -40]) for (const dS of [T + 58, T + 50, T + 66]) {
        const got = [];
        for (let k = 0; k < per; k++) {
          for (const sh of [0, 1.5, -1.5, 3, -3]) {
            const s = gate.s + spec.off + dc + (k - (per - 1) / 2) * 4.4 + sh, p = loopPoint(s);
            if (p.gap || gateDist(s) < 22 || LOOP.cum.some((c) => loopGap(c, s) < 6) || got.some((m) => Math.abs(m.s - s) < 1.4)) continue;
            const dA = dS + (J[k][0] - 0.5) * 6, dB = T + 15 + (J[k][1] - 0.5) * 2.4, out = Math.atan2(-p.ix, -p.iz);
            const A = [p.x + p.ix * dA, p.z + p.iz * dA], B = [p.x + p.ix * dB, p.z + p.iz * dB];
            if (!segOk(A, B, (x, z) => freeIn(x, z, 0.75, spots) && !crowd(x, z, 1.4))) continue;
            got.push({ s, pts: [A, B], face: [out, out] });
            break;
          }
        }
        if (got.length > best.length) best = got;
        if (best.length === per) break search;
      }
    } else {
      const dir = Math.sign(spec.b - spec.a);
      for (let k = 0; k < per; k++) {
        for (const sh of [0, 1.7, -1.7]) {
          const sa = gate.s + spec.a + dir * k * 3.4 + sh, sb = gate.s + spec.b + dir * k * 3.4 + sh;
          if (best.some((m) => Math.abs(m.s - sa) < 1.4)) continue;
          const pa = loopPoint(sa), pb = loopPoint(sb), At = trenchAt(sa), Bt = trenchAt(sb);
          if (!At || !Bt) continue;
          const As = [pa.x - pa.ix * STRIP, pa.z - pa.iz * STRIP], Bs = [pb.x - pb.ix * STRIP, pb.z - pb.iz * STRIP];
          if (!segOk(At, As, outOk) || !segOk(As, Bs, outOk) || !segOk(Bs, Bt, outOk)) continue;
          best.push({ s: sa, pts: [At, As, Bs, Bt], face: [Math.atan2(-pa.ix, -pa.iz), Math.atan2(-pb.ix, -pb.iz)] });
          break;
        }
      }
    }
    if (best.length < Math.ceil(per * 0.6)) continue;
    const far = r() < 0.5, spd = 4.3 + r() * 0.6;
    const G = {
      leap: inside, members: [], phase: far ? "giu" : "cho", t: 1 + r() * 9, mv: 0, goal: [0, 0], bound: 8, cover: null,
      hold: inside ? [8, 14] : [9, 18], wait: inside ? [3, 7] : [9, 18], fire: inside ? { phong: 1 } : { quy: 1, nam: 1, ngam: 1 },
    };
    best.forEach((m, k) => {
      const cum = [0];
      for (let i = 1; i < m.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(m.pts[i][0] - m.pts[i - 1][0], m.pts[i][1] - m.pts[i - 1][1]));
      const len = cum[cum.length - 1], e = far ? 1 : 0, at = m.pts[far ? m.pts.length - 1 : 0];
      const ends = inside ? [pickOf(r, ["san", "san", "trong"]), pickOf(r, ["phong", "phong", "trong", "san"])] : [r() < 0.8 ? "quy" : "san", r() < 0.8 ? "quy" : "san"];
      const s = {
        x: at[0], z: at[1], ry: m.face[e], pose: ends[e], y: null, tilt: 0, fire: Boolean(G.fire[ends[e]]), t: 0.5 + r() * 4, shots: 2 + Math.floor(r() * 5),
        kick: 0, off: r() * 40, dirty: true, mz: new THREE.Vector3(), md: new THREE.Vector3(0, 0, 1), d0: Infinity, kind: inside ? "xung-kich" : "co-dong",
        run: { w: 0, v: 0, phase: r() },
        as: { g: G, team: k % 2, pts: m.pts, cum, len, p: far ? len : 0, dir: 0, delay: 0, spd: inside ? 4.5 + r() * 0.9 : spd, back: inside ? 3.5 + r() * 0.7 : spd, face: m.face, ends, hop: !inside, tilt: 0, dust: r() },
      };
      G.members.push(s); men.push(s); markPath(m.pts);
    });
    groups.push(G);
  }
  return { men, groups };
}
/** Tổ ngoài thành nhảy qua bờ bao cát của chiến hào: nhấc người lên khi cách đầu chiến hào 0,75–2,6 m. */
const hopY = (A) => { if (!A.hop) return 0; const q = Math.min(A.p, A.len - A.p); return q > 0.75 && q < 2.6 ? 0.6 * Math.sin((Math.PI * (q - 0.75)) / 1.85) : 0; };
/** Một người trong tổ xung kích: chạy tới chỗ tổ đang nhắm (vọt tiến, chạy về, chuyển chiến hào); tới nơi thì quỳ, nằm hay bắn. d: cách ống kính. */
function assaultStep(s, dt, d) {
  const A = s.as, G = A.g, R = s.run;
  const goal = G.phase === "di" ? (G.leap ? Math.min(G.goal[A.team], A.len) : A.len) : G.phase === "ve" ? 0 : A.p;
  const want = goal > A.p + 0.01 ? 1 : goal < A.p - 0.01 ? -1 : 0;
  if (want !== A.dir) {
    if (want) { A.delay = Math.random() * (G.leap ? 0.5 : 0.25); s.fire = false; }
    else { // vừa tới chỗ dừng: chọn tư thế; nằm thì ngóc đầu hay chúc xuống theo mặt đất
      const end = A.p >= A.len - 0.01 ? 1 : A.p <= 0.01 ? 0 : -1, f = A.face[Math.max(end, 0)], fx = Math.sin(f), fz = Math.cos(f);
      s.pose = end >= 0 ? A.ends[end] : pickOf(Math.random, MID_POSES);
      s.fire = Boolean(G.fire[s.pose]); s.t = 0.5 + Math.random() * 0.9; s.shots = 2 + Math.floor(Math.random() * 3);
      A.tilt = s.pose === "nam" ? -Math.atan2(ground72(s.x + fx * 0.95, s.z + fz * 0.95) - ground72(s.x - fx * 0.8, s.z - fz * 0.8), 1.75) : 0;
    }
    A.dir = want;
  }
  let moving = false;
  if (A.dir && (A.delay -= dt) <= 0) {
    R.w = Math.min(1, R.w + dt * 3.2);
    const v = (A.dir > 0 ? A.spd : A.back) * smooth(0.3, 0.9, R.w);
    A.p = A.dir > 0 ? Math.min(goal, A.p + v * dt) : Math.max(goal, A.p - v * dt);
    R.v = v; R.phase += dt * 1.7 * R.w; moving = true;
  } else if (!A.dir) { R.w = Math.max(0, R.w - dt * 4); R.v = 0; }
  let i = 0;
  while (i < A.pts.length - 2 && A.cum[i + 1] < A.p) i++;
  const [ax, az] = A.pts[i], [bx, bz] = A.pts[i + 1], u = clamp((A.p - A.cum[i]) / (A.cum[i + 1] - A.cum[i] || 1), 0, 1);
  s.x = lerp(ax, bx, u); s.z = lerp(az, bz, u);
  const face = A.dir && R.w > 0.3 ? Math.atan2((bx - ax) * A.dir, (bz - az) * A.dir) : A.face[A.p > A.len / 2 ? 1 : 0];
  s.ry += angDiff(face, s.ry) * Math.min(1, dt * (A.dir ? 8 : 5));
  s.y = ground72(s.x, s.z) + hopY(A);
  s.tilt = A.tilt * (1 - R.w);
  if (moving && R.w > 0.8 && d < 420 && smokeP && (A.dust -= dt) <= 0 && squad.dust >= 1) { // bụi tung dưới chân người đang chạy: nhìn từ xa vẫn thấy tổ đang xông lên
    const fx = Math.sin(s.ry), fz = Math.cos(s.ry);
    smokeP.emit(s.x - fx * 0.3, s.y + 0.15, s.z - fz * 0.3, -fx * 0.7, 0.4, -fz * 0.7, 0.6, 2.4, 1.5, 0.66, 0.57, 0.45, 0.26, 0.92, 0, 0.5);
    A.dust = 0.25 + Math.random() * 0.2; squad.dust -= 1;
  }
}
/** Nhịp của cả tổ: chờ ở đầu này → chạy sang đầu kia (trong thành thì vọt tiến: hai nửa tổ thay nhau, nửa này tới nơi, yểm trợ một lát
 *  thì nửa kia chạy vượt lên) → giữ một lúc → chạy về. */
function assaultGroup(G, dt) {
  const M = G.members;
  if (G.phase === "cho" || G.phase === "giu") {
    if ((G.t -= dt) > 0) return;
    G.phase = G.phase === "cho" ? "di" : "ve"; G.mv = 0; G.goal = [G.bound, 0]; G.t = 9; G.cover = null;
    return;
  }
  const fwd = G.phase === "di";
  if (M.every((s) => (fwd ? s.as.p >= s.as.len - 0.01 : s.as.p <= 0.01) && s.run.w < 0.15)) {
    const [a, b] = fwd ? G.hold : G.wait;
    G.phase = fwd ? "giu" : "cho"; G.t = a + Math.random() * (b - a);
    return;
  }
  if (!fwd || !G.leap) return;
  const done = M.every((s) => s.as.team !== G.mv || (s.as.p >= Math.min(G.goal[G.mv], s.as.len) - 0.01 && s.run.w < 0.3));
  if (done && G.cover === null) G.cover = 1 + Math.random() * 1.4;
  if ((G.t -= dt) <= 0 || (done && (G.cover -= dt) <= 0)) {
    const o = 1 - G.mv;
    G.goal[o] = Math.max(G.goal[o], G.goal[G.mv]) + G.bound; G.mv = o; G.t = 9; G.cover = null;
  }
}
/** Một phát súng trường: chớp lửa đầu nòng, đôi khi đạn vạch đường, khói; tiếng súng giới hạn chừng năm phát mỗi giây cho cả đội.
 *  Chớp lửa, đạn vạch to dần theo khoảng cách d tới ống kính để nhìn từ trên cao vẫn thấy lửa đạn khắp trận địa. */
function squadShot(s, d) {
  const m = s.mz, v = s.md;
  glowP.emit(m.x, m.y, m.z, 0, 0, 0, 0.9 + d * 0.006, 0, 0.05 + d * 0.0001, 3, 2.3, 1.1, 1, 1, 0, 0);
  if (Math.random() < 0.35) glowP.emit(m.x, m.y, m.z, v.x * 380, v.y * 380, v.z * 380, 0.5 + d * 0.0025, 0, 0.6, 2.4, 1.3, 0.5, 0.8, 1, 0, 0);
  if (d < 160) smokeP.emit(m.x + v.x * 0.3, m.y + v.y * 0.3, m.z + v.z * 0.3, v.x * 1.2, 0.35, v.z * 1.2, 0.3, 1.4, 1.4, 0.62, 0.6, 0.56, 0.22, 0.95, 0, 0.6);
  if (d < 260 && squad.ammo >= 1) { squad.ammo -= 1; sound.gun(d, 1, 0.1, 0.8); }
}
function updateSquad(dt, time) {
  const Q = squad;
  if (!Q || !eraGroups[1972].visible) return;
  const cam = camera.position, live = Boolean(glowP), busy = film.on ? 0.6 : 1;
  Q.frame++;
  Q.ammo = Math.min(5, Q.ammo + dt * 5);
  Q.dust = Math.min(45, Q.dust + dt * 45);
  for (const G of Q.groups) assaultGroup(G, dt);
  let wrote = false;
  for (let i = 0; i < Q.list.length; i++) {
    const s = Q.list[i], d = Math.hypot(cam.x - s.x, cam.y - s.y, cam.z - s.z);
    if (s.as) assaultStep(s, dt, d); else if (s.run) runStep(s, dt);
    if (s.fire && live && (s.t -= dt * busy) <= 0) {
      if (--s.shots < 0) { s.shots = 4 + Math.floor(Math.random() * 5); s.t = 3 + Math.random() * 4; } // thay băng đạn
      else { s.t = Math.random() < 0.3 ? 0.25 + Math.random() * 0.1 : 1.4 + Math.random() * 2.6; s.kick = 1; squadShot(s, d); }
    }
    if (s.kick > 0) { s.kick = Math.max(0, s.kick - dt * 7); if (s.kick === 0) s.dirty = true; }
    if (!(s.dirty || ANIM_POSE[s.pose] || (s.run && s.run.w > 0.001) || (s.kick > 0 && d < 260))) continue;
    const every = d < 70 ? 1 : d < 200 ? 2 : d < 450 ? 4 : 10;
    if (!s.dirty && every > 1 && (Q.frame + i) % every) continue;
    poseSoldier(i, s, time);
    s.dirty = false; wrote = true;
  }
  if (wrote) for (const m of [...Q.meshes, Q.blob, Q.bino]) m.instanceMatrix.needsUpdate = true;
}

// ---------- Đại quân năm 1972: hàng nghìn chiến sĩ ----------
// Ngoài chừng hai trăm người dựng đủ khớp (squad), hễ chọn 1972 là thấy hàng nghìn chiến sĩ cầm súng khắp trận địa, không cần nhập vai:
// trong thành từng tốp dàn hàng ngang chạy lên, dừng quỳ, nằm hay đứng bắn rồi chạy tiếp tới chân lũy, giữ một lúc rồi lui về và lại xông lên;
// ngoài thành đông người trong chiến hào bắn ra, từng tốp chạy hàng dọc trên dải đất giữa hào nước và chiến hào. Mỗi dáng (sáu nhịp chạy,
// đứng bắn, quỳ bắn, nằm bắn) đúc sẵn một lần từ hình chú bộ đội thành một khối tô màu theo đỉnh, vẽ bằng InstancedMesh (mười lần vẽ cho cả
// đại quân, không đổ bóng); mỗi khung hình chỉ ghi lại chỗ đứng. Chớp lửa đầu súng, đạn vạch dùng chung squadShot. Máy yếu ít người hơn.
// Vị trí, đường chạy do mô hình tự đặt, không phải vị trí có thật.
const ARMY = SOFT ? { inside: 80, trench: 30, strip: 12, shots: 2 } : LOW ? { inside: 320, trench: 120, strip: 40, shots: 4 }
  : { inside: 1400, trench: 420, strip: 180, shots: 8 };
const ARMY_RUN = 6, ARMY_STILL = ["ngam", "quy", "nam"]; // khối 0–5: nhịp chạy; 6, 7, 8: đứng, quỳ, nằm bắn
let army = null;
const _amM = new THREE.Matrix4(), _amP = new THREE.Vector3(), _amQ = new THREE.Quaternion(), _amS = new THREE.Vector3(1, 1, 1), _amB = new THREE.Vector3();
const _amUp = new THREE.Vector3(0, 1, 0), _amShot = { mz: new THREE.Vector3(), md: new THREE.Vector3() };
/** Đúc các dáng: đặt con rối vào từng tư thế rồi gộp mọi khối thành một, màu vải lấy theo vật liệu (bỏ vân cho nhẹ). */
function armyKit() {
  const pup = buildSoldier(true), C = SOLDIER_MAT;
  const tint = new Map([[C.face, new THREE.Color(0xae7552)], [C.straw, new THREE.Color(0x6a6a40)], [C.brim, new THREE.Color(0x626239)]]);
  const poses = [...Array.from({ length: ARMY_RUN }, (_, k) => HERO_POSES.xung(k / ARMY_RUN, 5)), ...ARMY_STILL.map((p) => HERO_POSES[p](0, 0, 0, 0))];
  const geos = [], muzzle = [];
  for (const P of poses) {
    P.kick = 0;
    applyPose(pup, P);
    pup.root.updateMatrixWorld(true);
    const list = [];
    pup.root.traverse((o) => {
      if (!o.isMesh || o.material === C.leaf2) return; // bớt lá ngụy trang lớp dưới
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld), n = g.attributes.position.count, col = new Float32Array(n * 3);
      const c = tint.get(o.material) || o.material.color.clone().multiplyScalar(o.material.map ? 0.62 : 1); // quân phục sẫm hơn bản đủ vân để nổi trên nền đất bạc màu
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      list.push(g);
    });
    geos.push(mergeColored(list));
    for (const g of list) g.dispose();
    muzzle.push({ p: new THREE.Vector3(0, 0.032, 0.66).applyMatrix4(pup.rifle.matrixWorld), d: new THREE.Vector3(0, 0, 1).transformDirection(pup.rifle.matrixWorld) });
  }
  return { geos, muzzle };
}
/** Đường chạy: các điểm cách đều nhau (step mét) kèm độ cao mặt đất năm 1972. */
function armyLane(pts, step) {
  const n = pts.length, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  pts.forEach(([px, pz], i) => { x[i] = px; z[i] = pz; y[i] = ground72(px, pz); });
  return { x, y, z, n, step, len: (n - 1) * step };
}
function placeArmy() {
  const r = rng(1982), spots = milSpots(), cells = new Map(), key = (x, z) => Math.floor(x / 4) * 100000 + Math.floor(z / 4);
  const mark = (x, z) => { const k = key(x, z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(x, z); };
  const near = (x, z, rad) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = cells.get(key(x + i * 4, z + j * 4));
      if (c) for (let k = 0; k < c.length; k += 2) if (Math.hypot(c[k] - x, c[k + 1] - z) < rad) return true;
    }
    return false;
  };
  // chừa chỗ hai trăm người dựng đủ khớp, đường chạy của các tổ xung kích và chỗ bắt đầu nhập vai
  for (const s of squad.list) {
    mark(s.x, s.z);
    const P = s.as?.pts;
    if (P) for (let i = 0; i < P.length - 1; i++) { const l = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); for (let t = 0; t <= l; t += 1.5) mark(lerp(P[i][0], P[i + 1][0], t / l), lerp(P[i][1], P[i + 1][1], t / l)); }
  }
  const st = DATA.walkStart?.at || [0, 0, 236];
  const list = [], man = (o) => ({ p: 0, dir: 1, mode: "hold", t: r() * 4, leg: 0, ph: r(), ft: r() * 4, still: 1, ry: 0, x: 0, y: 0, z: 0, ...o });
  // trong thành: từng tốp dàn hàng ngang, chạy thẳng từ giữa thành về một mặt tường tới chân lũy. Chỗ trống tra trên lưới 2 m (freeIn một lần mỗi ô);
  // đường của mỗi người tính ngược từ chân lũy vào trong, gặp chỗ vướng thì dừng, ngắn quá thì bỏ người ấy
  const G2 = 2, NG = Math.ceil((2 * H) / G2), freeG = new Uint8Array(NG * NG);
  for (let i = 0; i < NG; i++) for (let j = 0; j < NG; j++) freeG[i * NG + j] = freeIn(-H + (i + 0.5) * G2, -H + (j + 0.5) * G2, 1, spots) ? 1 : 0;
  const isFree = (x, z) => { const i = Math.floor((x + H) / G2), j = Math.floor((z + H) / G2); return i >= 0 && j >= 0 && i < NG && j < NG && freeG[i * NG + j] === 1; };
  for (let tries = 0; list.length < ARMY.inside && tries < 3000; tries++) {
    const side = Math.floor(r() * 4), dx = [1, -1, 0, 0][side], dz = [0, 0, 1, -1][side], lx = -dz, lz = dx;
    const c = (r() * 2 - 1) * (H - 40), end = H - T - 17 - r() * 4 - (r() < 0.35 ? r() * 60 : 0), maxLen = 50 + r() * 80;
    const k = 10 + Math.floor(r() * 11), gap = 1.9 + r() * 0.8, got = [], spd = 4 + r() * 0.8, delay = r() * 6;
    for (let m = 0; m < k; m++) {
      const off = c + (m - (k - 1) / 2) * gap + (r() - 0.5) * 1.2, e = end + (r() - 0.5) * 3, bx = lx * off + dx * e, bz = lz * off + dz * e, pts = [];
      for (let i = 0; i * 2 <= maxLen; i++) {
        const x = bx - dx * i * 2, z = bz - dz * i * 2;
        if (!isFree(x, z) || near(x, z, 1.2) || Math.hypot(x - st[0], z - st[2]) < 24) break;
        pts.push([x, z]);
      }
      if (pts.length >= 11) got.push(pts.reverse());
    }
    if (got.length < 5) continue;
    for (const pts of got) {
      for (const [x, z] of pts) mark(x, z);
      const lane = armyLane(pts, 2);
      list.push(man({ lane, p: r() * lane.len, mode: r() < 0.5 ? "run" : "fire", leg: 4 + r() * 8, t: delay * r(), spd: spd + (r() - 0.5) * 0.4, still: Math.floor(r() * 3), face: Math.atan2(dx, dz), kind: "trong" }));
    }
  }
  // trong chiến hào ngoài thành: quỳ, đứng bắn ra ngoài
  const tr = FRONT.trenches;
  for (let tries = 0, n = 0; n < ARMY.trench && tr.length && tries < ARMY.trench * 8; tries++) {
    const [[px, pz], [qx, qz]] = tr[Math.floor(r() * tr.length)], t = 0.15 + r() * 0.7, len = Math.hypot(qx - px, qz - pz) || 1;
    let nx = -(qz - pz) / len, nz = (qx - px) / len;
    const mx = lerp(px, qx, t), mz = lerp(pz, qz, t);
    if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
    const x = mx + nx * 0.3, z = mz + nz * 0.3;
    if (near(x, z, 1.5)) continue;
    mark(x, z); n++;
    list.push(man({ x, z, y: ground72(x, z), ry: Math.atan2(nx, nz) + (r() - 0.5) * 0.3, still: r() < 0.75 ? 1 : 0, kind: "hao" }));
  }
  // dải đất giữa hào nước và chiến hào: từng tốp chạy hàng dọc, dừng nằm bắn ra ngoài rồi chạy ngược lại
  const ring = wallContour(STRIP, 2), ok = ring.map(([x, z]) => x > FRONT.landX + 12 && !spots.some(([sx, sz, rr]) => Math.hypot(x - sx, z - sz) < rr + 2)
    && !GATES.some((g) => { const ax = x - g.x, az = z - g.z, along = ax * g.ox + az * g.oz; return along > 0 && along < 70 && Math.abs(ax * g.ax + az * g.az) < 9; }) && !near(x, z, 1.6));
  for (let tries = 0, n = 0; n < ARMY.strip && tries < 300; tries++) {
    const i0 = Math.floor(r() * ring.length), span = 20 + Math.floor(r() * 20);
    if (i0 + span >= ring.length || !ok.slice(i0, i0 + span + 1).every(Boolean)) continue;
    const pts = ring.slice(i0, i0 + span + 1), lane = armyLane(pts, 2), k = 6 + Math.floor(r() * 5), delay = r() * 5;
    for (const [x, z] of pts) mark(x, z);
    for (let m = 0; m < k && n < ARMY.strip; m++, n++) {
      const [ex, ez] = pts[Math.floor(pts.length / 2)], onX = Math.abs(ex) > Math.abs(ez);
      list.push(man({ lane, p: Math.min(lane.len, m * 3), mode: "wait", t: delay + m * 0.35, leg: lane.len, spd: 4.4 + r() * 0.5, still: 2, face: onX ? Math.atan2(Math.sign(ex), 0) : Math.atan2(0, Math.sign(ez)), kind: "dai-dat", file: m * 3 }));
    }
  }
  return list;
}
function buildArmy() {
  const { geos, muzzle } = armyKit(), list = placeArmy(), n = list.length, g72 = eraGroups[1972];
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, vertexColors: true });
  const meshes = geos.map((g) => {
    const m = new THREE.InstancedMesh(g, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.receiveShadow = true; m.count = 0; m.name = "dai-quan";
    g72.add(m);
    return m;
  });
  const blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMat(), n);
  blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  blob.frustumCulled = false; blob.renderOrder = 1; g72.add(blob);
  army = { list, meshes, blob, muzzle, cnt: new Int32Array(meshes.length) };
  for (const m of list) if (m.lane) armyMove(m, 0);
  updateArmy(0, true);
}
/** Đặt người vào chỗ p trên đường chạy. */
function armyMove(m, dt) {
  const L = m.lane, f = clamp(m.p / L.step, 0, L.n - 1), i = Math.min(L.n - 2, Math.floor(f)), t = f - i;
  m.x = lerp(L.x[i], L.x[i + 1], t); m.y = lerp(L.y[i], L.y[i + 1], t); m.z = lerp(L.z[i], L.z[i + 1], t);
  if (m.mode === "run") m.ry = Math.atan2(L.x[i + 1] - L.x[i], L.z[i + 1] - L.z[i]) + (m.dir < 0 ? Math.PI : 0);
  else if (m.face !== undefined) m.ry = m.face;
}
/** Nhịp của một người: chạy một quãng, dừng bắn, tới cuối đường thì giữ chỗ một lúc rồi chạy ngược lại. */
function armyStep(m, dt) {
  if (m.mode === "run") {
    const d = m.spd * dt * (m.dir < 0 ? 0.8 : 1);
    m.p += d * m.dir; m.leg -= d; m.ph = (m.ph + dt * 1.75 * (m.spd / 4.5)) % 1;
    const end = m.dir > 0 ? m.p >= m.lane.len - (m.file || 0) : m.p <= (m.file || 0);
    if (end) { m.p = clamp(m.p, 0, m.lane.len); m.mode = "fire"; m.t = m.dir > 0 ? 9 + Math.random() * 14 : 3 + Math.random() * 5; m.dir = -m.dir; m.leg = 4 + Math.random() * 9; m.end = true; }
    else if (m.leg <= 0 && m.kind === "trong" && m.dir > 0) { m.mode = "fire"; m.t = 1.5 + Math.random() * 3.5; m.leg = 5 + Math.random() * 9; m.end = false; }
    if (m.mode === "fire") { m.still = m.kind === "dai-dat" ? 2 : Math.random() < 0.45 ? 1 : Math.random() < 0.6 ? 2 : 0; m.ft = Math.random() * 0.8; }
  } else if ((m.t -= dt) <= 0) {
    m.mode = "run";
    if (m.kind === "dai-dat") m.leg = m.lane.len;
  }
  armyMove(m, dt);
}
function updateArmy(dt, force = false) {
  const A = army;
  if (!A || (!force && !eraGroups[1972].visible)) return;
  const cam = camera.position, cnt = A.cnt.fill(0), live = Boolean(glowP) && dt > 0;
  let shots = 0;
  for (let i = 0; i < A.list.length; i++) {
    const m = A.list[i];
    if (m.lane && dt > 0) armyStep(m, dt);
    const run = m.mode === "run", f = run ? Math.floor(m.ph * ARMY_RUN) % ARMY_RUN : ARMY_RUN + m.still;
    _amQ.setFromAxisAngle(_amUp, m.ry);
    _amM.compose(_amP.set(m.x, m.y, m.z), _amQ, _amS);
    A.meshes[f].setMatrixAt(cnt[f]++, _amM);
    const lie = !run && m.still === 2;
    _amM.compose(_amP.set(m.x + Math.sin(m.ry) * (lie ? 0.1 : 0), m.y + 0.03, m.z + Math.cos(m.ry) * (lie ? 0.1 : 0)), _amQ, _amB.set(lie ? 0.8 : 0.7, 1, lie ? 2 : 0.7));
    A.blob.setMatrixAt(i, _amM);
    if (live && !run && m.mode !== "wait" && (m.ft -= dt) <= 0) {
      m.ft = Math.random() < 0.3 ? 0.3 + Math.random() * 0.2 : 1.6 + Math.random() * 3.4;
      if (shots < ARMY.shots) {
        shots++;
        const mz = A.muzzle[f];
        _amShot.mz.copy(mz.p).applyQuaternion(_amQ).add(_amP.set(m.x, m.y, m.z));
        _amShot.md.copy(mz.d).applyQuaternion(_amQ);
        squadShot(_amShot, cam.distanceTo(_amShot.mz));
      }
    }
  }
  for (let k = 0; k < A.meshes.length; k++) { A.meshes[k].count = cnt[k]; A.meshes[k].instanceMatrix.needsUpdate = true; }
  A.blob.instanceMatrix.needsUpdate = true;
}

// ---------- Đi trong thành bằng nhân vật ----------
const WALK_SPEED = { dung: 4.2, chay: 7.5, ngoi: 1.8, nam: 0.9 }; // mét mỗi giây: chạy bộ, chạy nhanh (Shift), đi khom, trườn
const walk = { yaw: 0, pitch: 0.2, dist: 3.4, face: 0, stance: "dung", vy: 0, keys: new Set(), joy: { x: 0, y: 0, id: null }, look: null, pos: new THREE.Vector3() };
function blocked(x, z) {
  if (!inPlan(x, z, 60)) return true;
  if (riverDist(x, z) < RIVER_HALF - 4) return true;
  if (walkSurface(x, z)?.block) return true;
  const s = sdOutline(x, z);
  let onBridge = false, broken = false;
  for (const g of GATES) {
    const dx = x - g.x, dz = z - g.z, along = dx * g.ox + dz * g.oz, side = Math.abs(dx * g.ax + dz * g.az);
    if (along > -T - 6 && along < 50 && side < 3.6) { onBridge = true; broken = state.era === "1972" && along > 19.5 && along < 29.5; }
  }
  if (onBridge) return broken; // năm 1972 cầu gãy giữa hào
  if (s > MOAT_IN + 1.5 && s < MOAT_OUT - 1.5) return true;
  if (s < 0.5 && s > (state.era === "nguyen" ? -16 : -T - 0.5)) {
    if (state.era !== "1972") return true;
    const t = wallTop72(x, z); // năm 1972 tường vỡ: trèo được mảng cao hơn chỗ đang đứng chưa tới 1,25 m, qua được chỗ sập
    return t !== null && t - walk.pos.y > 1.25;
  }
  return false;
}
function placeWalkerOnGround() { walk.pos.y = standY(walk.pos.x, walk.pos.z); walk.vy = 0; }
/** Ngồi, nằm: bấm lần nữa thì đứng dậy. */
function setStance(s) {
  walk.stance = walk.stance === s ? "dung" : s;
  document.querySelectorAll("#kg-acts [data-act]").forEach((b) => { if (b.dataset.act !== "nhay") b.setAttribute("aria-pressed", String(b.dataset.act === walk.stance)); });
}
/** Nhảy; đang ngồi hay nằm thì đứng dậy trước. */
function heroJump() {
  if (walk.stance !== "dung") { setStance("dung"); return; }
  if (walk.vy === 0 && walk.pos.y <= standY(walk.pos.x, walk.pos.z) + 0.06) walk.vy = 4.3;
}
function setWalk(on) {
  state.walk = on;
  hero.root.visible = on;
  document.body.classList.toggle("is-walk", on);
  $("#kg-walk").setAttribute("aria-pressed", String(on));
  $("#kg-joy").hidden = !(on && COARSE);
  $("#kg-acts").hidden = !on;
  controls.enabled = !on && !film.on;
  camera.near = on ? 0.2 : 1; camera.updateProjectionMatrix();
  walk.stance = "dung"; setStance("dung"); // vào hay ra đều đứng dậy
  if (on) {
    closeInfo();
    const s = DATA.walkStart || { at: [0, 0, 236], look: [0, 0, 0] };
    walk.pos.set(s.at[0], 0, s.at[2]); placeWalkerOnGround();
    walk.yaw = Math.atan2(-(s.look[0] - s.at[0]), -(s.look[2] - s.at[2])); walk.pitch = 0.2;
    walk.face = walk.yaw + Math.PI; hero.spd = 0; // nhân vật quay lưng về phía máy quay, nhìn cùng hướng
    flight = null;
    canvasEl.focus({ preventScroll: true }); // để Space, C, Z điều khiển nhân vật thay vì bấm lại nút vừa chọn
    $("#kg-help").textContent = COARSE
      ? "Kéo cần tròn để đi · kéo màn hình để xoay góc nhìn · nút bên phải: nhảy, ngồi, nằm"
      : "W A S D để đi · Shift chạy nhanh · Space nhảy · C ngồi · Z nằm, trườn · kéo chuột xoay góc nhìn · lăn chuột lại gần, ra xa · Esc thoát";
    toast("Bạn là chú bộ đội, đang đứng trong Cổng Tiền.");
  } else {
    const f = new THREE.Vector3(-Math.sin(walk.yaw), 0, -Math.cos(walk.yaw));
    controls.target.copy(walk.pos).addScaledVector(f, 40).setY(0);
    flyTo([walk.pos.x - f.x * 120, 90, walk.pos.z - f.z * 120], [controls.target.x, 0, controls.target.z], 1.6);
    $("#kg-help").textContent = "Giữ chuột và kéo để đổi góc nhìn · lăn chuột hoặc dùng hai ngón tay để lại gần · bấm vào tên một địa điểm để đọc thêm";
  }
}
function updateWalk(dt) {
  if (!state.walk) return;
  const k = walk.keys, fwd = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0) - walk.joy.y;
  const str = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0) + walk.joy.x;
  const vmax = walk.stance === "nam" ? WALK_SPEED.nam : walk.stance === "ngoi" ? WALK_SPEED.ngoi : k.has("shift") ? WALK_SPEED.chay : WALK_SPEED.dung;
  const speed = vmax * dt, sx = -Math.sin(walk.yaw), sz = -Math.cos(walk.yaw);
  let dx = (sx * fwd - sz * str) * speed, dz = (sz * fwd + sx * str) * speed;
  const len = Math.hypot(dx, dz); if (len > speed) { dx *= speed / len; dz *= speed / len; }
  const x0 = walk.pos.x, z0 = walk.pos.z;
  if (!blocked(walk.pos.x + dx, walk.pos.z + dz)) { walk.pos.x += dx; walk.pos.z += dz; }
  else if (!blocked(walk.pos.x + dx, walk.pos.z)) walk.pos.x += dx;
  else if (!blocked(walk.pos.x, walk.pos.z + dz)) walk.pos.z += dz;
  const mx = walk.pos.x - x0, mz = walk.pos.z - z0, v = Math.hypot(mx, mz) / Math.max(dt, 1e-4);
  // nhân vật quay mặt theo hướng đi (đang nằm thì xoay chậm); đứng yên thì giữ hướng cũ
  if (v > 0.2) {
    const goal = Math.atan2(mx, mz);
    walk.face += Math.atan2(Math.sin(goal - walk.face), Math.cos(goal - walk.face)) * Math.min(1, dt * (walk.stance === "nam" ? 4 : 10));
  }
  // nhảy, rơi xuống chỗ thấp hơn, bám theo mặt đứng (bậc thang, lũy đất, mặt cầu)
  const ground = standY(walk.pos.x, walk.pos.z);
  if (walk.vy !== 0 || walk.pos.y > ground + 0.05) {
    walk.vy -= 14 * dt; walk.pos.y += walk.vy * dt;
    if (walk.pos.y <= ground) { if (walk.vy < -2.2) hero.land = Math.min(1, -walk.vy / 6); walk.pos.y = ground; walk.vy = 0; }
  } else walk.pos.y += (ground - walk.pos.y) * Math.min(1, dt * 14);
  const air = walk.vy > 0 || walk.pos.y > ground + 0.12;
  hero.root.position.copy(walk.pos);
  hero.root.rotation.y = walk.face;
  const P = poseHero(dt, v, walk.stance, air);
  // bóng mờ dưới chân: luôn nằm trên mặt đất, nhạt dần khi nhảy cao, dài ra khi nằm
  const hb = walk.pos.y - ground, wn = hero.w.nam;
  hero.blob.position.set(0, 0.03 - hb, 0);
  hero.blob.scale.set(0.62 + 0.1 * wn, 1, 0.62 + 1.3 * wn);
  hero.blob.material.opacity = clamp(1 - hb / 1.5, 0.25, 1);
  // máy quay đứng sau lưng nhân vật: kéo chuột để xoay quanh, lăn chuột để lại gần, ra xa; không chui xuống đất
  const ux = -Math.sin(walk.yaw), uz = -Math.cos(walk.yaw), d = walk.dist, el = walk.pitch, lookY = walk.pos.y + P.look;
  const cx = walk.pos.x - ux * d * Math.cos(el), cz = walk.pos.z - uz * d * Math.cos(el);
  camera.position.set(cx, Math.max(lookY + 0.12 + d * Math.sin(el), standY(cx, cz) + 0.4), cz);
  camera.lookAt(walk.pos.x, lookY, walk.pos.z);
}
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea")) return;
  const key = e.key.toLowerCase();
  if (state.walk && ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(key)) { walk.keys.add(key); e.preventDefault(); }
  // nhập vai: Space nhảy, C ngồi, Z nằm (nút đang được chọn bằng bàn phím thì để nút tự xử lý)
  if (state.walk && !e.target.closest?.("button, a")) {
    if (key === " ") { e.preventDefault(); if (!e.repeat) heroJump(); }
    else if (key === "c" && !e.repeat) setStance("ngoi");
    else if (key === "z" && !e.repeat) setStance("nam");
  }
  if (key === "escape") { if (state.walk) setWalk(false); else if (film.on) filmStop(); else closeInfo(); }
  if (film.on && key === " ") { e.preventDefault(); filmPause(!film.paused); }
  if (film.on && (key === "n" || key === "pagedown")) filmSkip();
});
addEventListener("keyup", (e) => walk.keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => walk.keys.clear());
canvasEl.addEventListener("pointerdown", (e) => {
  markActive();
  if (film.on && !film.paused) filmPause(true);
  if (state.walk && !(COARSE && e.target.closest?.("#kg-joy"))) { walk.look = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvasEl.setPointerCapture?.(e.pointerId); }
});
canvasEl.addEventListener("pointermove", (e) => {
  if (!state.walk || !walk.look || walk.look.id !== e.pointerId) return;
  walk.yaw -= (e.clientX - walk.look.x) * 0.0045; walk.pitch = clamp(walk.pitch - (e.clientY - walk.look.y) * 0.0035, -0.15, 1.1);
  walk.look.x = e.clientX; walk.look.y = e.clientY;
});
canvasEl.addEventListener("pointerup", () => { walk.look = null; });
canvasEl.addEventListener("pointercancel", () => { walk.look = null; });
canvasEl.addEventListener("wheel", markActive, { passive: true });
canvasEl.addEventListener("wheel", (e) => { if (state.walk) walk.dist = clamp(walk.dist * (1 + e.deltaY * 0.001), 1.6, 10); }, { passive: true });
document.querySelectorAll("#kg-acts [data-act]").forEach((b) => b.addEventListener("click", (e) => {
  markActive();
  if (b.dataset.act === "nhay") heroJump(); else setStance(b.dataset.act);
  if (e.detail) canvasEl.focus({ preventScroll: true }); // bấm bằng chuột hay ngón tay: trả bàn phím về khung vẽ
}));
const joy = $("#kg-joy"), knob = joy.querySelector("span");
joy.addEventListener("pointerdown", (e) => { walk.joy.id = e.pointerId; joy.setPointerCapture(e.pointerId); moveJoy(e); });
joy.addEventListener("pointermove", (e) => { if (walk.joy.id === e.pointerId) moveJoy(e); });
const endJoy = () => { walk.joy = { x: 0, y: 0, id: null }; knob.style.transform = ""; };
joy.addEventListener("pointerup", endJoy); joy.addEventListener("pointercancel", endJoy);
function moveJoy(e) {
  const r = joy.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), m = r.width / 2 - 12;
  const l = Math.hypot(dx, dy), k = l > m ? m / l : 1;
  walk.joy.x = (dx * k) / m; walk.joy.y = (dy * k) / m;
  knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
}

// ---------- Nút bấm ----------
let idleT = 0;
function markActive() { idleT = 0; controls.autoRotate = false; }
document.querySelectorAll("[data-era]").forEach((b) => b.addEventListener("click", () => {
  if (b.dataset.era === state.era) return;
  markActive();
  transition(() => setEra(b.dataset.era, state.time), 320);
}));
$("#kg-night").addEventListener("click", () => { markActive(); transition(() => setEra(state.era, state.time === "dem" ? "ngay" : "dem"), 320); });
$("#kg-rain").addEventListener("click", () => { markActive(); sound.start(); transition(() => setRain(!state.rain), 320); });
$("#kg-walk").addEventListener("click", () => { markActive(); setWalk(!state.walk); });
$("#kg-labels-btn").addEventListener("click", (e) => {
  state.labels = !state.labels;
  e.currentTarget.setAttribute("aria-pressed", String(state.labels));
  labelsBox.classList.toggle("is-off", !state.labels);
});
$("#kg-sound").addEventListener("click", (e) => {
  sound.start();
  const on = !sound.on; sound.mute(!on); narAudio.muted = !on; hsAudio.muted = !on;
  if (!on && "speechSynthesis" in window) speechSynthesis.cancel();
  e.currentTarget.setAttribute("aria-pressed", String(on));
  e.currentTarget.textContent = on ? "🔊 Âm thanh" : "🔇 Âm thanh";
});
if (document.fullscreenEnabled) {
  const fb = $("#kg-full"); fb.hidden = false;
  fb.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener("fullscreenchange", () => fb.setAttribute("aria-pressed", String(Boolean(document.fullscreenElement))));
}
$("#kg-film-btn").addEventListener("click", () => filmStart(0));
$("#kg-film-play").addEventListener("click", () => filmPause(!film.paused));
function filmSkip() { if (!film.on) return; if (film.kind === "intro") filmGo(0); else if (film.kind === "chapter") { chapterSeenIfHeard(); filmGo(film.idx + 1); } else filmEnd(); }
function chapterSeenIfHeard() { if (film.kind === "chapter" && film.t > film.dur * 0.6) chapterSeen(film.idx, DATA.chapters[film.idx].scene); }
$("#kg-film-next").addEventListener("click", filmSkip);
$("#kg-film-exit").addEventListener("click", () => { chapterSeenIfHeard(); filmStop(); });
function hideLoad() {
  const el = $("#kg-load");
  if (el.hidden || el.classList.contains("is-gone")) return;
  el.classList.add("is-gone");
  setTimeout(() => { el.hidden = true; }, 700);
}
document.querySelectorAll("[data-start]").forEach((b) => b.addEventListener("click", () => {
  sound.start();
  hideLoad();
  if (b.dataset.start === "film") filmStart(0);
  else enterFree();
}));
document.querySelectorAll("[data-end]").forEach((b) => b.addEventListener("click", () => {
  $("#kg-end").hidden = true;
  if (b.dataset.end === "again") filmStart(0); else enterFree();
}));
function enterFree() {
  hideLoad();
  state.mode = "free";
  if (state.era !== "nay" || state.time !== "ngay") setEra("nay", "ngay");
  flyTo(DATA.home.camera, DATA.home.target, 2.4);
  sound.scene(state);
}
document.addEventListener("visibilitychange", () => { if (document.hidden && film.on && !film.paused) filmPause(true); });
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
});

// ---------- Vòng vẽ ----------
let last = performance.now(), elapsed = 0, frames = 0, slow = 0;
function updateShadowBox() {
  const d = clamp(camera.position.distanceTo(controls.target) * 0.95, 160, 760);
  const sc = sun.shadow.camera;
  if (Math.abs(sc.right - d) > d * 0.12) { sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d; sc.updateProjectionMatrix(); }
  const c = state.walk ? walk.pos : controls.target;
  sun.target.position.set(c.x, 0, c.z);
  sun.position.set(c.x + sunDir.x * 1600, sunDir.y * 1600, c.z + sunDir.z * 1600);
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; elapsed += dt;
  if (state.mode === "free" && !state.walk && !flight) { idleT += dt; if (idleT > 30 && !REDUCED) controls.autoRotate = true; }
  updateFlight(dt);
  updateFilm(dt);
  if (!state.walk && (!film.on || film.paused)) controls.update(dt);
  updateWalk(dt);
  updateSquad(dt, elapsed);
  updateArmy(dt);
  updateFx(dt, elapsed);
  updateRain(dt, elapsed);
  let sx = 0, sy = 0;
  if (fx.shake > 0.01) { sx = (Math.random() - 0.5) * fx.shake; sy = (Math.random() - 0.5) * fx.shake; fx.shake *= Math.pow(0.02, dt); }
  camera.position.x += sx; camera.position.y += sy;
  if (TX.water) { TX.water.offset.x += dt * 0.006; TX.water.offset.y += dt * 0.004; }
  sky.position.copy(camera.position); stars.position.copy(camera.position);
  updateShadowBox();
  renderer.render(scene, camera);
  camera.position.x -= sx; camera.position.y -= sy;
  updateLabels();
  // máy chậm: giảm độ phân giải dần
  frames++; if (dt > 0.045) slow++;
  if (frames >= 90) { if (slow > 45 && pixelRatio > 0.6) { pixelRatio = Math.max(0.6, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight, false); } frames = slow = 0; }
}

// ---------- Khởi động ----------
const steps = 7;
let stepNo = 0;
async function step(label, fn) {
  loadTxt.textContent = label;
  $("#kg-fill").style.width = `${Math.round((stepNo / steps) * 100)}%`;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const out = await fn();
  stepNo++;
  $("#kg-fill").style.width = `${Math.round((stepNo / steps) * 100)}%`;
  return out;
}
const getJSON = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });
async function boot() {
  await step("Đang tải tư liệu…", async () => {
    const [d, s, n, a] = await Promise.all([
      getJSON(`assets/data/khong-gian/${ID}.json`).catch((e) => { throw new Error(/: 404$/.test(e.message) ? "CHUA_CO" : e.message); }),
      (J?.site ? J.site(ID) : getJSON(`assets/data/hanh-trinh/${ID}.json`)),
      getJSON("assets/audio/thuyet-minh/index.json").catch(() => ({})),
      getJSON(`assets/audio/khong-gian/${ID}.json`).catch(() => ({})),
    ]);
    DATA = d; SITE = s; NARR = Array.isArray(n?.[ID]) ? n[ID] : []; HS_AUDIO = a && typeof a === "object" ? a : {};
  });
  document.title = `${DATA.title} — Đất lửa Quảng Trị`;
  $("#kg-title").textContent = SITE.name || DATA.title;
  $("#kg-name").textContent = SITE.name || DATA.title;
  $("#kg-note").textContent = DATA.note || "";
  $("#kg-back").href = `di-tich.html?id=${encodeURIComponent(ID)}`;
  $("#kg-end-back").href = `di-tich.html?id=${encodeURIComponent(ID)}#giai-ma`;
  await step("Đang vẽ mặt bằng…", () => {
    L = buildLayout();
    TX = { brick: brickTex(), noise: noiseTex(256, 16, 3), groundBump: noiseTex(256, 32, 8), water: waterNormalTex(), tile: tileTex(), smoke: spriteTex("smoke"), glow: spriteTex("glow"),
      stone: stoneTex(), paveRed: paveTex("red"), paveGray: paveTex("gray"), flowers: flowerTex(), algae: algaeTex(), plan: {} };
    TX.groundBump.repeat.set(160, 160);
    Object.assign(TX, { plaster: plasterTex(), relief: reliefTex(), brickNay: mossBrickTex("nay"), brickRuin: mossBrickTex("ruin"), leaf: leafTex(), facade: facadeTex() });
    TX.relief.repeat.set(1, 1); TX.leaf.repeat.set(3, 2);
    for (const era of ["nay", "nguyen", "1972"]) TX.plan[era] = paintPlan(era, L);
    makeMats();
  });
  await step("Đang dựng địa hình, hào nước, sông…", () => { buildGround(L); buildWater(); });
  await step("Đang dựng tường thành, cổng, pháo đài…", () => {
    const B = buildWalls();
    buildInterior(B, L);
    buildFront(L); // chiến hào, mũi tên phản kích, vệt tiếp viện năm 1972 (minh họa)
    for (const era of ["nguyen", "1972", "nay"]) B[era].meshes(mats[era], eraGroups[era]);
  });
  await step("Đang dựng phố phường, cây xanh, xe pháo, bộ đội, thuyền…", () => { buildTown(L); buildVegetation(L); buildRiverStuff(); buildMilitary(L); buildSquad(); buildArmy(); });
  await step("Đang chuẩn bị khói lửa, hoa đăng…", () => {
    smokeP = new Particles(LOW ? 1400 : 3000, TX.smoke, false);
    glowP = new Particles(LOW ? 1100 : 2200, TX.glow, true);
    buildNight(L);
    buildRain();
  });
  await step("Đang thắp sáng…", async () => {
    collectWet();
    for (const k of Object.keys(PRESETS)) { applyPreset(k); envFor(k); }
    // biên dịch trước mọi vật liệu để đổi thời kỳ không bị khựng
    Object.values(eraGroups).forEach((g) => { g.visible = true; }); Object.values(nightGroups).forEach((g) => { g.visible = true; }); RAIN.meshes.forEach((m) => { m.visible = true; });
    try { await renderer.compileAsync?.(scene, camera); } catch { /* không có compileAsync thì thôi */ }
    renderer.compile(scene, camera);
    RAIN.meshes.forEach((m) => { m.visible = false; });
    setEra("nay", "ngay");
  });
  refreshLabels(); buildViews();
  $("#kg-fill").style.width = "100%";
  loadTxt.textContent = SOFT
    ? "Mô hình đã sẵn sàng. Máy đang vẽ 3D bằng phần mềm (chưa dùng được card đồ họa) nên hình sẽ chậm; bật tăng tốc phần cứng trong cài đặt trình duyệt sẽ mượt hơn."
    : "Mô hình đã sẵn sàng.";
  $("#kg-start").hidden = false; $("#kg-hint").hidden = false;
  camera.position.set(1500, 820, 2000); controls.target.set(0, 0, 0);
  requestAnimationFrame(loop);
  window.KG.ready = true;
}

window.KG = {
  ready: false, state, film, fx, walk, hero, rain: RAIN, setRain: (v) => setRain(v), hsState: () => ({ playing: hsPlaying, paused: hsAudio.paused, src: hsAudio.getAttribute("src"), t: Math.round(hsAudio.currentTime * 10) / 10, dur: Math.round(hsAudio.duration * 10) / 10, muted: hsAudio.muted }), military: () => mil, squad: () => squad,
  setEra: (e, t) => setEra(e, t ?? state.time),
  view: (id) => { const h = (DATA.hotspots || []).find((x) => x.id === id); if (h) { flight = null; camera.position.set(...h.camera); controls.target.set(...(h.target || h.at)); } },
  look: (pos, target) => { flight = null; camera.position.set(...pos); controls.target.set(...target); },
  filmStart, filmGo, filmStop, filmPause, setWalk, explode, startPlanes,
  start: (kind) => document.querySelector(`[data-start="${kind}"]`)?.click(),
  info: (id) => { const h = (DATA.hotspots || []).find((x) => x.id === id); if (h) openInfo(h); },
};
boot().catch((err) => {
  console.error(err);
  noGL(err.message === "CHUA_CO" ? "Di tích này chưa có không gian 3D." : `Không dựng được mô hình (${esc(err.message || err)}).`);
});
