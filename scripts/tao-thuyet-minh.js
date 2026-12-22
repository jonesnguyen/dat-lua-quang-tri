// Tạo file MP3 thuyết minh cho từng cảnh câu chuyện (chặng 01) của 7 di tích.
// Dùng được hai dịch vụ: Vbee (TTS_PROVIDER=vbee) hoặc FPT.AI (TTS_PROVIDER=fpt, mặc định).
//
//   node scripts/tao-thuyet-minh.js --dem          chỉ đếm ký tự, không gọi API, không cần khóa
//   node scripts/tao-thuyet-minh.js --giong        (Vbee) liệt kê giọng nam/nữ tiếng Việt kèm mã giọng và link nghe thử
//   node scripts/tao-thuyet-minh.js vinh-moc       chỉ một di tích (nghe thử trước khi làm cả 7)
//   node scripts/tao-thuyet-minh.js                tạo MP3 cho các cảnh chưa có hoặc đã đổi lời
//   node scripts/tao-thuyet-minh.js --lam-lai      tạo lại toàn bộ (ví dụ sau khi đổi giọng)
//   node scripts/tao-thuyet-minh.js --khong-gian   MP3 đọc từng địa điểm trong Không gian 3D (assets/data/khong-gian/<mã>.json,
//                                                  lời đọc là "say"/"says" của địa điểm) -> assets/audio/khong-gian/<mã>/<khóa>.mp3
//   node scripts/tao-thuyet-minh.js --tu-file      không gọi API: nhận các MP3 Mai tự tải về và đặt đúng tên
//                                                  assets/audio/thuyet-minh/<di-tich>/<số cảnh>.mp3
//
// Khóa đặt trong file .env (KHÔNG đưa lên GitHub, không dán vào chat):
//   Vbee:   VBEE_APP_ID, VBEE_TOKEN, VBEE_VOICE (mã giọng), VBEE_SPEED (0.25 đến 1.9, mặc định 0.95),
//           VBEE_REALTIME=1 nếu gói có Realtime TTS (gói Tiêu chuẩn không có, dùng Batch)
//   FPT.AI: FPT_API_KEY, FPT_VOICE (mặc định leminh), FPT_SPEED (-3 đến 3, mặc định -1)
//
// Lời đọc lấy từ "say" của cảnh (đã viết số thành chữ), không có thì lấy "text".
// MP3 lưu ở assets/audio/thuyet-minh/<di-tich>/<số cảnh>.mp3; danh sách ở assets/audio/thuyet-minh/index.json
// kèm đúng lời đã đọc. Không sửa file dữ liệu di tích. Sửa lời một cảnh thì trang tự quay về giọng trình duyệt
// cho cảnh đó (vì lời không còn khớp) cho đến khi chạy lại lệnh này; lệnh chỉ tạo lại những cảnh đã đổi.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "assets/data/hanh-trinh");
const SPACE_DIR = path.join(ROOT, "assets/data/khong-gian");
const AUDIO_DIR = "assets/audio/thuyet-minh";

try { process.loadEnvFile(path.join(ROOT, ".env")); } catch { /* chưa có .env thì dùng biến môi trường sẵn có */ }

const args = process.argv.slice(2);
const countOnly = args.includes("--dem");
const redo = args.includes("--lam-lai");
const fromFiles = args.includes("--tu-file");
const listVoices = args.includes("--giong");
const spaces = args.includes("--khong-gian");
const only = args.filter((a) => !a.startsWith("--"));
const env = process.env;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const spokenText = (scene) => String(scene.say || scene.text || "").trim();

// ---------- FPT.AI ----------
const fpt = {
  name: "FPT.AI",
  voice: env.FPT_VOICE || "leminh",
  speed: env.FPT_SPEED ?? "-1",
  missing: () => (env.FPT_API_KEY ? "" : "FPT_API_KEY"),
  async synthesize(text) {
    const res = await fetch("https://api.fpt.ai/hmi/tts/v5", {
      method: "POST",
      headers: { api_key: env.FPT_API_KEY, voice: this.voice, speed: String(this.speed), format: "mp3", "Content-Type": "text/plain; charset=utf-8" },
      body: text,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error !== 0 || !body.async) throw new Error(`FPT.AI từ chối (${res.status}): ${body.message || JSON.stringify(body)}`);
    for (let i = 0; i < 40; i++) { // file có thể chưa sẵn sàng ngay: chờ tối đa khoảng 2 phút
      await sleep(i === 0 ? 2000 : 3000);
      const audio = await fetch(body.async);
      if (audio.ok) {
        const buf = Buffer.from(await audio.arrayBuffer());
        if (buf.length > 1000) return buf;
      }
    }
    throw new Error("Hết thời gian chờ file âm thanh từ FPT.AI.");
  },
};

// ---------- Vbee (https://api-docs.vbee.vn) ----------
const vbeeHeaders = () => ({ Authorization: `Bearer ${env.VBEE_TOKEN}`, "App-Id": env.VBEE_APP_ID, "Content-Type": "application/json" });
async function vbeeError(res) {
  const body = await res.json().catch(() => ({}));
  const e = body.error || {};
  return new Error(`Vbee từ chối (${res.status}): ${e.code || body.error_code || ""} ${e.message || body.error_message || JSON.stringify(body)}`);
}
const vbee = {
  name: "Vbee",
  voice: env.VBEE_VOICE || "",
  speed: Number(env.VBEE_SPEED || 0.95),
  missing: () => ["VBEE_APP_ID", "VBEE_TOKEN", "VBEE_VOICE"].filter((k) => !env[k]).join(", "),
  async synthesize(text) {
    const base = { text, voiceCode: this.voice, outputFormat: "mp3", bitrate: 128, speed: this.speed };
    // Gói Tiêu chuẩn chỉ có Batch TTS (async), không có Realtime. Gói có Realtime thì đặt VBEE_REALTIME=1 cho nhanh hơn.
    if (env.VBEE_REALTIME === "1" && text.length <= 300) {
      const res = await fetch("https://api.vbee.vn/v1/tts", { method: "POST", headers: vbeeHeaders(), body: JSON.stringify({ ...base, mode: "sync" }) });
      const type = res.headers.get("content-type") || "";
      if (res.ok && !type.includes("json")) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 1000) return buf;
      }
      if (res.status === 401) throw await vbeeError(res); // sai khóa thì dừng luôn
    }
    // Batch: gửi yêu cầu rồi hỏi lại kết quả vài giây một lần (không cần webhook thật).
    const res = await fetch("https://api.vbee.vn/v1/tts", {
      method: "POST",
      headers: vbeeHeaders(),
      body: JSON.stringify({ ...base, mode: "async", webhookUrl: env.VBEE_WEBHOOK || "https://example.com/khong-dung" }),
    });
    if (!res.ok) throw await vbeeError(res);
    const { requestId } = await res.json();
    if (!requestId) throw new Error("Vbee không trả requestId.");
    for (let i = 0; i < 60; i++) {
      await sleep(i === 0 ? 2000 : 3000);
      const r = await fetch(`https://api.vbee.vn/v1/tts/requests/${encodeURIComponent(requestId)}`, { headers: vbeeHeaders() });
      if (!r.ok) throw await vbeeError(r);
      const body = await r.json();
      const info = body.result || body;
      if (info.status === "FAILED") throw new Error(`Vbee báo lỗi: ${JSON.stringify(info)}`);
      if (info.status === "COMPLETED" && info.audioLink) {
        const audio = await fetch(info.audioLink); // link chỉ sống 3 phút: tải ngay
        if (!audio.ok) throw new Error(`Không tải được MP3 từ Vbee (${audio.status}).`);
        return Buffer.from(await audio.arrayBuffer());
      }
    }
    throw new Error("Hết thời gian chờ file âm thanh từ Vbee.");
  },
  async voices() {
    const out = [];
    for (const gender of ["male", "female"]) {
      let cursor = "";
      do {
        const q = new URLSearchParams({ language_code: "vi-VN", languageCode: "vi-VN", gender, limit: "100" });
        if (cursor) q.set("cursor", cursor);
        const res = await fetch(`https://vbee.vn/api/public/v1/voices?${q}`, { headers: vbeeHeaders() });
        if (!res.ok) throw await vbeeError(res);
        const body = await res.json();
        out.push(...(body.result?.voices || []));
        cursor = body.result?.pagination?.has_next_page ? body.result.pagination.next_cursor : "";
      } while (cursor);
    }
    return out;
  },
};

const providerName = (env.TTS_PROVIDER || (env.VBEE_TOKEN ? "vbee" : "fpt")).toLowerCase();
const provider = providerName === "vbee" ? vbee : fpt;
const fingerprint = (text, tag) => createHash("sha1").update(`${tag}|${text}`).digest("hex").slice(0, 12);
const exists = (p) => stat(p).then((s) => s.isFile() && s.size > 0, () => false);

// Không gian 3D: mỗi địa điểm (và mỗi lời riêng của từng thời kỳ) một MP3, khóa "<mã địa điểm>" hoặc "<mã địa điểm>@<thời kỳ>".
export const hotspotLines = (h) => {
  const out = [];
  const base = String(h.say || h.text || "").trim();
  if (base) out.push([h.id, base]);
  for (const [era, text] of Object.entries(h.texts || {})) out.push([`${h.id}@${era}`, String(h.says?.[era] || text).trim()]);
  return out;
};
async function mainSpaces() {
  if (provider.missing()) throw new Error(`Thiếu ${provider.missing()} trong file .env.`);
  const tag = `${provider.name}|${provider.voice}|${provider.speed}`;
  console.log(`Dịch vụ: ${provider.name}, giọng: ${provider.voice}, tốc độ: ${provider.speed}`);
  const dir = "assets/audio/khong-gian";
  let made = 0, kept = 0, total = 0;
  for (const file of (await readdir(SPACE_DIR)).filter((n) => n.endsWith(".json"))) {
    const id = file.replace(/\.json$/, "");
    if (only.length && !only.includes(id)) continue;
    const data = JSON.parse(await readFile(path.join(SPACE_DIR, file), "utf8"));
    const manifestFile = path.join(ROOT, dir, `${id}.json`);
    const manifest = JSON.parse(await readFile(manifestFile, "utf8").catch(() => "{}"));
    const keep = {};
    for (const h of data.hotspots || []) for (const [key, text] of hotspotLines(h)) {
      total += text.length;
      const rel = `${dir}/${id}/${key.replace("@", "-")}.mp3`;
      const fp = fingerprint(text, tag), old = manifest[key];
      if (!redo && old?.text === text && old?.fp === fp && (await exists(path.join(ROOT, rel)))) { keep[key] = old; kept++; continue; }
      if (countOnly) continue;
      process.stdout.write(`${id} / ${key} (${text.length} ký tự)… `);
      const mp3 = await provider.synthesize(text);
      await mkdir(path.join(ROOT, dir, id), { recursive: true });
      await writeFile(path.join(ROOT, rel), mp3);
      keep[key] = { audio: `${rel}?v=${fp}`, voice: `${provider.name} ${provider.voice}`, fp, text };
      await mkdir(path.dirname(manifestFile), { recursive: true });
      await writeFile(manifestFile, JSON.stringify({ ...manifest, ...keep }, null, 2) + "\n"); // lưu sau từng mục: lỗi giữa chừng thì lần sau làm tiếp
      made++;
      console.log(`xong, ${Math.round(mp3.length / 1024)} KB`);
    }
    if (!countOnly) await writeFile(manifestFile, JSON.stringify(keep, null, 2) + "\n");
  }
  console.log(countOnly ? `Tổng: ${total} ký tự (đã có ${kept} mục).` : `Đã tạo ${made} file, giữ nguyên ${kept} file. Tổng lời đọc: ${total} ký tự.`);
}

async function main() {
  if (spaces) return mainSpaces();
  if (listVoices) {
    if (provider !== vbee) throw new Error("--giong dùng cho Vbee: đặt TTS_PROVIDER=vbee trong .env.");
    const miss = ["VBEE_APP_ID", "VBEE_TOKEN"].filter((k) => !env[k]);
    if (miss.length) throw new Error(`Thiếu ${miss.join(", ")} trong file .env.`);
    for (const v of await vbee.voices()) console.log(`${v.gender === "male" ? "Nam" : "Nữ "}  ${v.name}\n     mã: ${v.code}\n     nghe: ${v.demo || "-"}`);
    return;
  }

  const index = JSON.parse(await readFile(path.join(DATA_DIR, "index.json"), "utf8"));
  const ids = index.sites.map((s) => s.id).filter((id) => !only.length || only.includes(id));
  if (only.length && !ids.length) throw new Error(`Không có di tích: ${only.join(", ")}`);
  const useApi = !countOnly && !fromFiles;
  if (useApi && provider.missing()) {
    throw new Error(`Thiếu ${provider.missing()} trong file .env (xem HUONG-DAN-GIONG-MC.md).`);
  }
  const tag = fromFiles ? "tu-file" : `${provider.name}|${provider.voice}|${provider.speed}`;
  if (useApi) console.log(`Dịch vụ: ${provider.name}, giọng: ${provider.voice}, tốc độ: ${provider.speed}`);

  const manifestFile = path.join(ROOT, AUDIO_DIR, "index.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8").catch(() => "{}"));
  const save = async () => {
    await mkdir(path.dirname(manifestFile), { recursive: true });
    await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  };

  let total = 0, made = 0, kept = 0, absent = 0;
  for (const id of ids) {
    const data = JSON.parse(await readFile(path.join(DATA_DIR, `${id}.json`), "utf8"));
    const scenes = data.story?.scenes || [];
    const entries = (manifest[id] ||= []);
    entries.length = scenes.length; // bỏ mục thừa nếu bớt cảnh
    for (const [i, scene] of scenes.entries()) {
      const text = spokenText(scene);
      total += text.length;
      if (countOnly) continue;
      const rel = `${AUDIO_DIR}/${id}/${i + 1}.mp3`;
      if (fromFiles) {
        if (!(await exists(path.join(ROOT, rel)))) { absent++; continue; }
        const buf = await readFile(path.join(ROOT, rel));
        const fp = createHash("sha1").update(buf).digest("hex").slice(0, 12); // đổi file thì trình duyệt tải bản mới
        entries[i] = { audio: `${rel}?v=${fp}`, voice: "tu-file", fp, text };
        made++;
        continue;
      }
      const fp = fingerprint(text, tag);
      const old = entries[i];
      if (!redo && old?.text === text && old?.fp === fp) { kept++; continue; }
      process.stdout.write(`${id} cảnh ${i + 1} (${text.length} ký tự)… `);
      const mp3 = await provider.synthesize(text);
      await mkdir(path.join(ROOT, AUDIO_DIR, id), { recursive: true });
      await writeFile(path.join(ROOT, rel), mp3);
      entries[i] = { audio: `${rel}?v=${fp}`, voice: `${provider.name} ${provider.voice}`, fp, text };
      await save(); // lưu sau từng cảnh: lỗi giữa chừng thì lần sau làm tiếp, không tốn ký tự lại
      made++;
      console.log(`xong, ${Math.round(mp3.length / 1024)} KB`);
    }
    for (let i = 0; i < entries.length; i++) entries[i] ??= null;
    if (countOnly) console.log(`${id}: ${scenes.length} cảnh, ${scenes.reduce((n, s) => n + spokenText(s).length, 0)} ký tự`);
  }
  if (!countOnly) await save();
  if (countOnly) console.log(`Tổng: ${total} ký tự.`);
  else if (fromFiles) console.log(`Đã nhận ${made} file MP3, còn thiếu ${absent} cảnh (các cảnh đó trang dùng giọng trình duyệt).`);
  else console.log(`Đã tạo ${made} file, giữ nguyên ${kept} file. Tổng lời đọc: ${total} ký tự.`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
