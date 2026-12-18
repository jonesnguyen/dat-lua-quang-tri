// AI chạy trên chính máy chủ này (mô hình GGUF), không gọi API bên ngoài. Mô hình nằm ở tiến trình con llm-worker.js;
// file này khởi động, theo dõi tiến trình đó và xếp hàng các yêu cầu.
// Mỗi lúc chỉ tính một yêu cầu: hỏi đáp trước, soạn câu hỏi sau.
import fs from "node:fs";
import path from "node:path";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { AiUnavailableError, AiBusyError } from "./ai-errors.js";

const PRIORITY = { chat: 0, draft: 1 };
const WORKER = fileURLToPath(new URL("./llm-worker.js", import.meta.url));
const RETRY_AFTER_MS = 60_000; // nạp hỏng thì chờ chừng này mới thử lại, tránh khởi động liên tục làm máy chủ ì

let state = "idle"; // idle | loading | ready | error
let device = "";
let engine = null;
let loading = null;
let lastFailure = { at: 0, error: null };
let running = null;
let counter = 0;
const queue = [];

export function localModelName() {
  return config.localModelPath ? path.basename(config.localModelPath).replace(/\.gguf$/i, "") : "";
}

/** Trạng thái để hiện ở trang giáo viên / kiểm tra sức khỏe (không chứa đường dẫn tệp). */
export function localStatus() {
  return { model: localModelName(), state, device, busy: Boolean(running), queued: queue.length };
}

function abortError() {
  return Object.assign(new Error("Đã hủy"), { name: "AbortError" });
}

/** Khởi động tiến trình con và nạp mô hình. Trả về { device, generate }. */
function startWorker() {
  return new Promise((resolve, reject) => {
    const child = fork(WORKER, [], { execArgv: [], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    const jobs = new Map(); // id -> { resolve, reject, onText }
    let ready = false;
    let nextId = 1;

    const down = (why) => {
      const err = new AiUnavailableError(why);
      for (const job of jobs.values()) job.reject(err);
      jobs.clear();
      if (!ready) return reject(err);
      if (engine?.child === child) {
        engine = null;
        loading = null;
        state = "idle"; // câu hỏi sau sẽ khởi động lại
        console.error(`AI: ${why}`);
      }
    };
    child.on("error", (err) => down(`Không khởi động được tiến trình AI: ${err.message}`));
    child.on("exit", (code, sig) => down(`Tiến trình AI đã dừng (${sig || `mã ${code}`}).`));
    child.on("message", (msg) => {
      if (msg.type === "failed") {
        reject(new AiUnavailableError(`Không nạp được mô hình AI: ${msg.message}`));
        child.kill();
      } else if (msg.type === "ready") {
        ready = true;
        console.log(`AI sẵn sàng: ${localModelName()} trên ${msg.device}, nạp trong ${msg.seconds.toFixed(1)} giây.`);
        resolve({
          child,
          device: msg.device,
          generate: ({ onText, signal, ...params }) => new Promise((ok, fail) => {
            if (signal?.aborted) return fail(abortError());
            const id = nextId++;
            const stop = () => child.connected && child.send({ type: "abort", id });
            signal?.addEventListener("abort", stop, { once: true });
            const finish = (fn) => (v) => { signal?.removeEventListener("abort", stop); jobs.delete(id); fn(v); };
            jobs.set(id, { resolve: finish(ok), reject: finish(fail), onText });
            child.send({ type: "generate", id, params });
          }),
        });
      } else {
        const job = jobs.get(msg.id);
        if (!job) return;
        if (msg.type === "text") job.onText?.(msg.t);
        else if (msg.type === "done") job.resolve(msg.result);
        else if (msg.type === "error") job.reject(new Error(msg.message));
      }
    });
    child.send({
      type: "load",
      options: {
        modelPath: config.localModelPath,
        gpu: config.localGpu,
        contextSize: config.localContextSize,
        threads: config.localThreads,
        batchSize: config.localBatchSize,
        flashAttention: config.localFlashAttention,
      },
    });
  });
}

function loadEngine() {
  if (engine) return Promise.resolve(engine);
  if (loading) return loading;
  if (lastFailure.error && Date.now() - lastFailure.at < RETRY_AFTER_MS) return Promise.reject(lastFailure.error);
  if (!config.localModelPath || !fs.existsSync(config.localModelPath)) {
    state = "error";
    return Promise.reject(new AiUnavailableError("Không tìm thấy tệp mô hình AI (.gguf). Xem hướng dẫn trong models/README.md."));
  }
  state = "loading";
  loading = startWorker().then(
    (e) => {
      engine = e;
      device = e.device;
      state = "ready";
      lastFailure = { at: 0, error: null };
      return e;
    },
    (err) => {
      state = "error";
      loading = null;
      lastFailure = { at: Date.now(), error: err };
      throw err;
    },
  );
  return loading;
}

/** Nạp mô hình ngay khi máy chủ khởi động để câu hỏi đầu tiên không phải chờ. */
export function preloadLocal() {
  return loadEngine().catch((err) => console.error("AI:", err.message));
}

/** Dừng tiến trình AI (khi tắt máy chủ, hoặc khi kiểm thử xong). */
export function stopLocal() {
  const child = engine?.child;
  engine = null;
  loading = null;
  state = "idle";
  child?.kill();
}

function announce() {
  queue.forEach((job, i) => {
    const ahead = i + (running ? 1 : 0);
    if (ahead === job.ahead) return;
    job.ahead = ahead;
    try {
      job.onWait?.(ahead);
    } catch {
      /* bỏ qua */
    }
  });
}

async function pump() {
  if (running || !queue.length) return;
  const job = queue.shift();
  running = job;
  announce();
  try {
    const e = await loadEngine();
    if (job.signal?.aborted) throw abortError();
    job.resolve(await e.generate({ ...job.params, signal: job.signal }));
  } catch (err) {
    job.reject(err);
  } finally {
    running = null;
    pump();
  }
}

/** Số câu hỏi đáp đang chờ hoặc đang trả lời; dùng để quyết định có nhận thêm câu mới không. */
export function chatLoad() {
  return queue.filter((j) => j.kind === "chat").length + (running?.kind === "chat" ? 1 : 0);
}

/**
 * Xếp một yêu cầu vào hàng chờ của AI.
 * kind: chat | draft (thứ tự ưu tiên). onWait(n): báo còn n yêu cầu đứng trước.
 */
export function runLocal(kind, params, { signal, onWait } = {}) {
  if (signal?.aborted) return Promise.reject(abortError());
  if (kind === "chat" && queue.filter((j) => j.kind === "chat").length >= config.localMaxQueue) {
    return Promise.reject(new AiBusyError("Hướng dẫn viên đang trả lời nhiều bạn cùng lúc, bạn thử lại sau ít phút nhé."));
  }
  return new Promise((resolve, reject) => {
    const job = { kind, priority: PRIORITY[kind] ?? 9, n: counter++, params, signal, onWait, resolve, reject, ahead: -1 };
    queue.push(job);
    queue.sort((a, b) => a.priority - b.priority || a.n - b.n);
    signal?.addEventListener("abort", () => {
      const i = queue.indexOf(job);
      if (i === -1) return; // đang chạy: generate tự dừng nhờ signal
      queue.splice(i, 1);
      reject(abortError());
      announce();
    }, { once: true });
    announce();
    pump();
  });
}

/** Chỉ dùng trong kiểm thử: thay bộ máy thật bằng bộ giả { device, generate }. */
export function setLocalEngineForTests(fake) {
  engine = fake;
  loading = null;
  lastFailure = { at: 0, error: null };
  state = fake ? "ready" : "idle";
  device = fake?.device ?? "";
}
