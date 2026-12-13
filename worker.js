// worker.js - รันโมเดล Whisper ใน Web Worker เพื่อไม่ให้หน้าเว็บค้าง
// ถ้าโหลดไลบรารีไม่ขึ้น ให้ลองเปลี่ยนเลขเวอร์ชันด้านล่างเป็นเวอร์ชันล่าสุดที่ https://www.npmjs.com/package/@huggingface/transformers
import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1";

env.allowLocalModels = false;

let asr = null;
let loadedKey = "";
const post = (type, data = {}) => self.postMessage({ type, ...data });

async function load(model, device) {
  const key = model + "|" + device;
  if (asr && key === loadedKey) return;

  const files = {};
  asr = await pipeline("automatic-speech-recognition", model, {
    device,
    dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
    progress_callback: (p) => {
      if (p.status !== "progress" || !p.total) return;
      files[p.file] = { loaded: p.loaded, total: p.total };
      let l = 0, t = 0;
      for (const f of Object.values(files)) { l += f.loaded; t += f.total; }
      post("download", { percent: Math.round((l / t) * 100) });
    },
  });
  loadedKey = key;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      post("status", { text: "กำลังเตรียมโมเดล…" });
      try {
        await load(data.model, data.device);
      } catch (e) {
        if (data.device !== "webgpu") throw e;
        post("status", { text: "ใช้ GPU ไม่ได้ สลับไปใช้ CPU แทน…" });
        await load(data.model, "wasm");
      }
      post("ready");
    } else if (data.type === "run") {
      const opts = {
        task: "transcribe",
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
      };
      if (data.language) opts.language = data.language;
      const out = await asr(data.audio, opts);
      post("result", { text: out.text, chunks: out.chunks || [] });
    }
  } catch (e) {
    post("error", { message: String((e && e.message) || e) });
  }
};
