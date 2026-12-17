// AI ngoại tuyến: mô hình ngôn ngữ dạng GGUF chạy ngay trong máy chủ bằng node-llama-cpp (llama.cpp),
// không cần Internet hay khóa API. Có card đồ họa (Vulkan/CUDA/Metal) thì dùng, không thì chạy bằng CPU.
// Mỗi lúc chỉ tính một yêu cầu, các yêu cầu khác xếp hàng: hỏi đáp trước, soạn câu hỏi sau, chấm bài cuối cùng.
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { AiUnavailableError, AiBusyError } from "./ai-errors.js";

const PRIORITY = { chat: 0, draft: 1, grade: 2 };

let state = "idle"; // idle | loading | ready | error
let device = "";
let engine = null;
let loading = null;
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

async function openEngine() {
  const file = config.localModelPath;
  if (!file || !fs.existsSync(file)) {
    throw new AiUnavailableError("Không tìm thấy tệp mô hình AI ngoại tuyến (.gguf). Xem hướng dẫn trong models/README.md.");
  }
  let nlc;
  try {
    nlc = await import("node-llama-cpp");
  } catch {
    throw new AiUnavailableError("Chưa cài thư viện node-llama-cpp cho AI ngoại tuyến (chạy lại: npm install).");
  }
  const { getLlama, LlamaLogLevel, LlamaChatSession, resolveChatWrapper, Gemma4ChatWrapper } = nlc;

  const open = async (gpu) => {
    // build: "never": chỉ dùng bản llama.cpp dựng sẵn đi kèm thư viện, không tự tải mã nguồn về biên dịch.
    const llama = await getLlama({ build: "never", gpu, logLevel: LlamaLogLevel.error });
    try {
      const model = await llama.loadModel({ modelPath: file, gpuLayers: gpu === false ? 0 : "auto" });
      // Tối đa 4 luồng: trên CPU lai (nhân hiệu năng + nhân tiết kiệm điện) dùng hết các nhân lại chậm hơn.
      const threads = config.localThreads || Math.max(1, Math.min(4, llama.cpuMathCores));
      const context = await model.createContext({
        contextSize: config.localContextSize,
        threads,
        flashAttention: config.localFlashAttention,
      });
      return { llama, model, context };
    } catch (err) {
      await llama.dispose().catch(() => {});
      throw err;
    }
  };

  const started = performance.now();
  let res = null;
  if (config.localGpu !== false) {
    try {
      res = await open(config.localGpu);
      if (res.llama.gpu) {
        // Tính thử một lượt ngắn: trình điều khiển đồ họa lỗi thường hỏng ngay ở bước này.
        const probe = res.context.getSequence();
        try {
          await probe.evaluateWithoutGeneratingNewTokens(res.model.tokenize("Xin chào"));
        } finally {
          probe.dispose();
        }
      }
    } catch (err) {
      console.warn(`AI ngoại tuyến: không dùng được card đồ họa (${err.message}), chuyển sang CPU.`);
      if (res) await disposeAll(res);
      res = null;
    }
  }
  try {
    res ??= await open(false);
  } catch (err) {
    throw new AiUnavailableError(`Không nạp được mô hình AI ngoại tuyến: ${err.message}`);
  }

  let chatWrapper = resolveChatWrapper(res.model);
  // Gemma 4 mặc định "suy nghĩ" trước khi trả lời (chậm gấp nhiều lần với câu hỏi ngắn): tắt đi.
  if (chatWrapper instanceof Gemma4ChatWrapper) chatWrapper = new Gemma4ChatWrapper({ reasoning: false });
  const sequence = res.context.getSequence();
  const grammars = new Map();
  const where = res.llama.gpu ? `GPU ${res.llama.gpu}` : "CPU";
  console.log(`AI ngoại tuyến sẵn sàng: ${localModelName()} trên ${where}, nạp trong ${((performance.now() - started) / 1000).toFixed(1)} giây.`);

  return {
    device: where,
    /**
     * Sinh câu trả lời. history: [{role, content}] các lượt trước; schema: JSON schema để ép đầu ra đúng dạng JSON.
     * Dùng chung một chuỗi ngữ cảnh: phần đầu giống lần trước (lời nhắc hệ thống) được dùng lại, không phải tính lại.
     */
    async generate({ system, history = [], user, maxTokens = 500, temperature = 0.3, schema = null, onText, signal }) {
      const session = new LlamaChatSession({ contextSequence: sequence, chatWrapper, systemPrompt: system, autoDisposeSequence: false });
      const meter = sequence.tokenMeter;
      const in0 = meter?.usedInputTokens ?? 0;
      const out0 = meter?.usedOutputTokens ?? 0;
      try {
        if (history.length) {
          session.setChatHistory([
            { type: "system", text: system },
            ...history.map((h) => (h.role === "user" ? { type: "user", text: h.content } : { type: "model", response: [h.content] })),
          ]);
        }
        let grammar;
        if (schema) {
          const key = JSON.stringify(schema);
          if (!grammars.has(key)) grammars.set(key, await res.llama.createGrammarForJsonSchema(schema));
          grammar = grammars.get(key);
        }
        let text = "";
        await session.prompt(user, {
          maxTokens,
          temperature,
          topP: 0.9,
          topK: 40,
          ...(grammar ? { grammar } : {}),
          budgets: { thoughtTokens: 0 },
          signal,
          stopOnAbortSignal: true,
          onTextChunk: (t) => {
            text += t;
            onText?.(t);
          },
        });
        return {
          text,
          parsed: grammar && !signal?.aborted ? grammar.parse(text) : undefined,
          usage: {
            input_tokens: (meter?.usedInputTokens ?? 0) - in0,
            output_tokens: (meter?.usedOutputTokens ?? 0) - out0,
          },
        };
      } finally {
        session.dispose({ disposeSequence: false });
      }
    },
  };
}

async function disposeAll({ llama, model, context }) {
  try {
    await context?.dispose();
    await model?.dispose();
    await llama?.dispose();
  } catch {
    /* bỏ qua */
  }
}

function loadEngine() {
  if (engine) return Promise.resolve(engine);
  if (!loading) {
    state = "loading";
    loading = openEngine().then(
      (e) => {
        engine = e;
        device = e.device;
        state = "ready";
        return e;
      },
      (err) => {
        state = "error";
        loading = null; // lần sau thử nạp lại
        throw err;
      },
    );
  }
  return loading;
}

/** Nạp mô hình ngay khi máy chủ khởi động để câu hỏi đầu tiên không phải chờ. */
export function preloadLocal() {
  return loadEngine().catch((err) => console.error("AI ngoại tuyến:", err.message));
}

function abortError() {
  return Object.assign(new Error("Đã hủy"), { name: "AbortError" });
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

/**
 * Xếp một yêu cầu vào hàng chờ của AI ngoại tuyến.
 * kind: chat | draft | grade (thứ tự ưu tiên). onWait(n): báo còn n yêu cầu đứng trước.
 */
export function runLocal(kind, params, { signal, onWait } = {}) {
  if (signal?.aborted) return Promise.reject(abortError());
  if (kind === "chat" && queue.filter((j) => j.kind === "chat").length >= config.localMaxQueue) {
    return Promise.reject(new AiBusyError("Hướng dẫn viên đang trả lời nhiều bạn cùng lúc, em thử lại sau ít phút nhé."));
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
  state = fake ? "ready" : "idle";
  device = fake?.device ?? "";
}
