// Tải mô hình AI chạy trên máy chủ vào thư mục models/ rồi kiểm tra mã băm SHA-256 (tải dở thì chạy lại để tải tiếp).
//   npm run ai:model               Qwen3.5 2B, 1,2 GB: hợp VPS 4 GB RAM, 2 vCPU (mặc định)
//   npm run ai:model -- nhe        Qwen3.5 0,8B, 0,5 GB: nhanh gấp đôi, cần ít RAM hơn, hay sai hơn
//   npm run ai:model -- manh       Gemma 4 E4B, 4,6 GB: tốt nhất, cần máy 16 GB RAM hoặc card đồ họa
//   npm run ai:model -- kiem-tra   chỉ kiểm tra mã băm các tệp đã có trong models/
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "models");
const MODELS = {
  vps: {
    name: "Qwen3.5 2B (Alibaba, giấy phép Apache 2.0)",
    file: "Qwen3.5-2B-Q4_0.gguf",
    url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_0.gguf",
    size: 1214873856,
    sha256: "cd70221bebaee0503e0f6717e174250cd7825aa88438b3aabec9ad55731d9bb1",
  },
  nhe: {
    name: "Qwen3.5 0,8B (Alibaba, giấy phép Apache 2.0)",
    file: "Qwen3.5-0.8B-Q4_0.gguf",
    url: "https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_0.gguf",
    size: 507154688,
    sha256: "444406ddd926550c724ec18d5120a9d40ded44908a063b0e66e9a7e5464c652c",
  },
  manh: {
    name: "Gemma 4 E4B (Google, giấy phép Apache 2.0)",
    file: "gemma-4-E4B-it-Q4_0.gguf",
    url: "https://huggingface.co/ggml-org/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-Q4_0.gguf",
    size: 4590807392,
    sha256: "a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2",
  },
};
const gb = (n) => `${(n / 1e9).toFixed(2).replace(".", ",")} GB`;

async function sha256(file) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest("hex");
}

async function verify(m, file) {
  process.stdout.write(`Kiểm tra mã băm ${path.basename(file)}… `);
  const ok = (await sha256(file)) === m.sha256;
  console.log(ok ? "đúng." : "SAI (tệp hỏng hoặc khác bản gốc).");
  return ok;
}

async function download(m) {
  const target = path.join(DIR, m.file);
  const part = `${target}.part`;
  if (fs.existsSync(target)) {
    console.log(`Đã có ${m.file}.`);
    return verify(m, target);
  }
  fs.mkdirSync(DIR, { recursive: true });
  let start = fs.existsSync(part) ? fs.statSync(part).size : 0;
  console.log(`Tải ${m.name}: ${gb(m.size)}${start ? `, tải tiếp từ ${gb(start)}` : ""}`);
  const res = await fetch(m.url, { headers: start ? { Range: `bytes=${start}-` } : {} });
  if (!res.ok) throw new Error(`Máy chủ trả lỗi ${res.status} ${res.statusText}`);
  if (start && res.status !== 206) start = 0; // máy chủ không hỗ trợ tải tiếp: tải lại từ đầu

  let done = start;
  let last = 0;
  const t0 = Date.now();
  const progress = new Transform({
    transform(chunk, _enc, cb) {
      done += chunk.length;
      if (Date.now() - last > 1000) {
        last = Date.now();
        const speed = (done - start) / 1e6 / Math.max(1, (last - t0) / 1000);
        process.stdout.write(`\r  ${((100 * done) / m.size).toFixed(1)}% · ${gb(done)} · ${speed.toFixed(1)} MB/s   `);
      }
      cb(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), progress, fs.createWriteStream(part, { flags: start ? "a" : "w" }));
  console.log(`\r  Tải xong ${gb(done)}.                         `);
  if (!(await verify(m, part))) {
    fs.rmSync(part);
    throw new Error("Tệp tải về bị hỏng, đã xóa. Chạy lại lệnh để tải lại.");
  }
  fs.renameSync(part, target);
  console.log(`Đã lưu ${path.relative(process.cwd(), target)}. Khởi động lại máy chủ (npm start) để dùng.`);
  return true;
}

const arg = (process.argv[2] || "vps").toLowerCase();
try {
  if (arg === "kiem-tra") {
    let found = 0;
    for (const m of Object.values(MODELS)) {
      const file = path.join(DIR, m.file);
      if (fs.existsSync(file)) { found++; if (!(await verify(m, file))) process.exitCode = 1; }
    }
    if (!found) console.log("Thư mục models/ chưa có mô hình nào trong danh sách.");
  } else if (MODELS[arg]) {
    if (!(await download(MODELS[arg]))) process.exitCode = 1;
    const others = fs.readdirSync(DIR).filter((f) => f.endsWith(".gguf"));
    if (others.length > 1) {
      console.log(`Thư mục models/ có ${others.length} mô hình; máy chủ dùng tệp đầu tiên theo tên (${others.sort()[0]}).` +
        " Muốn chọn tệp khác thì đặt LOCAL_MODEL_PATH trong .env.");
    }
  } else {
    console.log("Cách dùng: npm run ai:model [-- nhe | manh | kiem-tra]");
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`\nKhông tải được mô hình: ${err.message}`);
  process.exitCode = 1;
}
