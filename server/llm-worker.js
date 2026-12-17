// Tiến trình con chạy mô hình AI bằng node-llama-cpp (llama.cpp). Máy chủ web (local-llm.js) gọi qua IPC.
// Tách riêng để: mô hình lỗi hay hết bộ nhớ thì chỉ tiến trình này dừng, web vẫn chạy; và để CPU ưu tiên web trước AI.
import os from "node:os";

let engine = null;
const aborts = new Map(); // id yêu cầu -> AbortController

const send = (msg) => process.connected && process.send(msg);
process.on("disconnect", () => process.exit(0)); // máy chủ web dừng thì dừng theo

async function load(opt) {
  try {
    os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch { /* không đổi được ưu tiên thì thôi */ }
  let nlc;
  try {
    nlc = await import("node-llama-cpp");
  } catch {
    throw new Error("Chưa cài thư viện node-llama-cpp (chạy lại: npm install).");
  }
  const { getLlama, LlamaLogLevel, resolveChatWrapper, Gemma4ChatWrapper, QwenChatWrapper } = nlc;

  const open = async (gpu) => {
    // build: "never": chỉ dùng bản llama.cpp dựng sẵn đi kèm thư viện, không tự tải mã nguồn về biên dịch.
    const llama = await getLlama({ build: "never", gpu, logLevel: LlamaLogLevel.error });
    try {
      const onGpu = Boolean(llama.gpu);
      const model = await llama.loadModel({ modelPath: opt.modelPath, gpuLayers: onGpu ? "auto" : 0 });
      // Tối đa 4 luồng: trên CPU lai (nhân hiệu năng + nhân tiết kiệm điện) dùng hết các nhân lại chậm hơn.
      // Máy chủ 1–2 vCPU thì dùng hết, vì nhà cung cấp hay báo 2 vCPU thành "1 nhân vật lý".
      const cpus = os.availableParallelism();
      const threads = opt.threads || (cpus <= 2 ? cpus : Math.max(2, Math.min(4, llama.cpuMathCores)));
      const context = await model.createContext({
        contextSize: opt.contextSize,
        threads,
        // Lô lớn chiếm nhiều RAM (mỗi lô 512 tốn thêm khoảng 500 MB với từ vựng 248.000 từ) mà trên CPU không nhanh hơn.
        batchSize: opt.batchSize || (onGpu ? 512 : 128),
        // Đo thực tế: tắt thì nhanh hơn trên card Intel tích hợp (Vulkan), bật thì nhanh hơn trên CPU.
        flashAttention: opt.flashAttention ?? !onGpu,
      });
      return { llama, model, context, threads };
    } catch (err) {
      await llama.dispose().catch(() => {});
      throw err;
    }
  };

  const started = performance.now();
  let res = null;
  if (opt.gpu !== false) {
    try {
      res = await open(opt.gpu);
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
      console.warn(`AI: không dùng được card đồ họa (${err.message}), chuyển sang CPU.`);
      await res?.llama.dispose().catch(() => {});
      res = null;
    }
  }
  res ??= await open(false);

  // Các mô hình này mặc định "suy nghĩ" trước khi trả lời, chậm gấp nhiều lần với câu hỏi ngắn: tắt đi.
  let chatWrapper = resolveChatWrapper(res.model);
  const name = `${opt.modelPath} ${res.model.fileInfo?.metadata?.general?.name ?? ""}`;
  if (chatWrapper instanceof Gemma4ChatWrapper) chatWrapper = new Gemma4ChatWrapper({ reasoning: false });
  else if (chatWrapper instanceof QwenChatWrapper && /qwen[\s_-]?3/i.test(name)) {
    chatWrapper = new QwenChatWrapper({ thoughts: "discourage", variation: /qwen[\s_-]?3[._-]?5/i.test(name) ? "3.5" : "3" });
  }
  engine = { ...res, nlc, chatWrapper, sequence: res.context.getSequence(), grammars: new Map() };
  const device = res.llama.gpu ? `GPU ${res.llama.gpu}` : `CPU ${res.threads} luồng`;
  return { device, seconds: (performance.now() - started) / 1000 };
}

async function generate(id, { system, history = [], user, maxTokens = 500, temperature = 0.3, schema = null }, signal) {
  const { nlc, llama, chatWrapper, sequence, grammars } = engine;
  // Dùng chung một chuỗi ngữ cảnh: phần đầu giống lần trước (lời nhắc hệ thống) được dùng lại, không phải tính lại.
  const session = new nlc.LlamaChatSession({ contextSequence: sequence, chatWrapper, systemPrompt: system, autoDisposeSequence: false });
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
      if (!grammars.has(key)) grammars.set(key, await llama.createGrammarForJsonSchema(schema));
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
        if (t) send({ type: "text", id, t });
      },
    });
    return {
      text,
      parsed: grammar && !signal.aborted ? grammar.parse(text) : undefined,
      usage: {
        input_tokens: (meter?.usedInputTokens ?? 0) - in0,
        output_tokens: (meter?.usedOutputTokens ?? 0) - out0,
      },
    };
  } finally {
    session.dispose({ disposeSequence: false });
  }
}

process.on("message", async (msg) => {
  if (msg.type === "load") {
    try {
      send({ type: "ready", ...(await load(msg.options)) });
    } catch (err) {
      send({ type: "failed", message: err.message });
    }
  } else if (msg.type === "generate") {
    const ac = new AbortController();
    aborts.set(msg.id, ac);
    try {
      send({ type: "done", id: msg.id, result: await generate(msg.id, msg.params, ac.signal) });
    } catch (err) {
      send({ type: "error", id: msg.id, message: err.message });
    } finally {
      aborts.delete(msg.id);
    }
  } else if (msg.type === "abort") {
    aborts.get(msg.id)?.abort();
  }
});
