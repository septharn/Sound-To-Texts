// app.js - อ่านไฟล์เสียง แปลงเป็น 16 kHz แบ่งเป็นช่วง แล้วส่งให้ worker ถอดเสียง
const $ = (id) => document.getElementById(id);
const SR = 16000;          // Whisper ต้องการเสียง 16 kHz
const BLOCK = 60 * SR;     // ส่งทีละประมาณ 60 วินาที
const SEARCH = 5 * SR;     // หาจุดเงียบสุดใน 5 วินาทีท้ายของแต่ละช่วง เพื่อไม่ตัดกลางคำ

const state = { file: null, segs: [], busy: false, cancel: false };
const worker = new Worker("worker.js", { type: "module" });
let waiter = null;

/* ---------- worker messaging ---------- */
worker.onmessage = ({ data: m }) => {
  if (m.type === "download") return setStatus(`กำลังดาวน์โหลดโมเดล ${m.percent}%`, m.percent);
  if (m.type === "status") return setStatus(m.text);
  if (!waiter) return;
  const w = waiter;
  if (m.type === "error") { waiter = null; w.reject(new Error(m.message)); }
  else if (m.type === w.expect) { waiter = null; w.resolve(m); }
};
worker.onerror = (e) => {
  if (waiter) { const w = waiter; waiter = null; w.reject(new Error("worker โหลดไม่สำเร็จ ต้องเปิดผ่านเว็บ (https หรือ localhost) ไม่ใช่เปิดไฟล์ตรง ๆ")); }
};
const ask = (msg, expect, transfer = []) =>
  new Promise((resolve, reject) => { waiter = { resolve, reject, expect }; worker.postMessage(msg, transfer); });

/* ---------- UI helpers ---------- */
function setStatus(text, pct, isErr = false) {
  const s = $("status");
  s.textContent = text;
  s.classList.toggle("err", isErr);
  const bar = $("bar");
  bar.hidden = pct == null;
  if (pct != null) bar.value = pct;
}
function setBusy(b) {
  state.busy = b;
  $("start").disabled = b || !state.file;
  $("stop").hidden = !b;
  $("drop").classList.toggle("busy", b);
}
const wave = $("wave");
for (let i = 0; i < 40; i++) {
  const el = document.createElement("i");
  el.style.setProperty("--h", 12 + Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)) * 32 + "px");
  el.style.setProperty("--d", (i % 8) * 0.12 + "s");
  wave.append(el);
}

/* ---------- file selection ---------- */
function setFile(f) {
  if (!f) return;
  state.file = f;
  $("fname").textContent = f.name;
  $("fmeta").textContent = (f.size / 1048576).toFixed(1) + " MB";
  $("start").disabled = state.busy;
  setStatus("");
}
$("file").addEventListener("change", (e) => setFile(e.target.files[0]));
const drop = $("drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => setFile(e.dataTransfer.files[0]));

/* ---------- audio decoding ---------- */
async function decode(file) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC({ sampleRate: SR });
  try {
    const buf = await ac.decodeAudioData(await file.arrayBuffer());
    const n = buf.length, ch = buf.numberOfChannels;
    const mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / ch;
    }
    return mono;
  } finally {
    ac.close();
  }
}

function splitPoints(a) {
  const pts = [0];
  const F = SR / 20; // เฟรม 50 ms
  let s = 0;
  while (a.length - s > BLOCK + SEARCH) {
    const end = s + BLOCK;
    let best = end, bestE = Infinity;
    for (let p = end - SEARCH; p < end; p += F) {
      let e = 0;
      for (let i = p; i < p + F; i++) e += a[i] * a[i];
      if (e < bestE) { bestE = e; best = p + F / 2; }
    }
    best = Math.round(best);
    pts.push(best);
    s = best;
  }
  pts.push(a.length);
  return pts;
}

/* ---------- transcription ---------- */
function addSegments(r, offset) {
  const cs = (r.chunks || []).filter((c) => c.text && c.text.trim());
  if (!cs.length) {
    if (r.text && r.text.trim()) state.segs.push({ start: offset, end: offset, text: r.text.trim() });
    return;
  }
  for (const c of cs) {
    const [a, b] = c.timestamp;
    state.segs.push({ start: offset + (a || 0), end: offset + (b ?? a ?? 0), text: c.text.trim() });
  }
}

async function start() {
  if (!state.file || state.busy) return;
  state.segs = [];
  state.cancel = false;
  $("out").value = "";
  setBusy(true);
  try {
    setStatus("กำลังอ่านไฟล์เสียง…", 0);
    const audio = await decode(state.file);
    const device = $("gpu").checked && navigator.gpu ? "webgpu" : "wasm";
    await ask({ type: "load", model: $("model").value, device }, "ready");

    const pts = splitPoints(audio);
    const total = pts.length - 1;
    for (let i = 0; i < total; i++) {
      if (state.cancel) break;
      setStatus(`กำลังถอดเสียง ส่วนที่ ${i + 1} จาก ${total}`, (i / total) * 100);
      const chunk = audio.slice(pts[i], pts[i + 1]);
      const r = await ask({ type: "run", audio: chunk, language: $("lang").value }, "result", [chunk.buffer]);
      addSegments(r, pts[i] / SR);
      $("out").value = state.segs.map((x) => x.text).join("\n");
    }
    setStatus(state.cancel ? "หยุดแล้ว" : "ถอดเสียงเสร็จแล้ว", state.cancel ? null : 100);
  } catch (err) {
    const hint = /decode|EncodingError/i.test(err.message) ? " (เบราว์เซอร์อ่านไฟล์นี้ไม่ได้ ลองแปลงเป็น MP3 หรือ WAV)" : "";
    setStatus("เกิดข้อผิดพลาด: " + err.message + hint, null, true);
  } finally {
    setBusy(false);
  }
}
$("start").addEventListener("click", start);
$("stop").addEventListener("click", () => { state.cancel = true; setStatus("กำลังหยุดหลังจบส่วนนี้…"); });

/* ---------- export ---------- */
function save(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const base = () => (state.file ? state.file.name.replace(/\.[^.]+$/, "") : "transcript");
const ts = (sec) => {
  let ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000); ms %= 3600000;
  const m = Math.floor(ms / 60000); ms %= 60000;
  const s = Math.floor(ms / 1000); ms %= 1000;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`;
};
$("txt").addEventListener("click", () => save(base() + ".txt", $("out").value));
$("srt").addEventListener("click", () => {
  if (!state.segs.length) return setStatus("ยังไม่มีข้อมูลเวลาให้สร้าง .srt", null, true);
  const body = state.segs.map((s, i) => `${i + 1}\n${ts(s.start)} --> ${ts(Math.max(s.end, s.start + 0.5))}\n${s.text}\n`).join("\n");
  save(base() + ".srt", body);
});
$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("out").value); setStatus("คัดลอกแล้ว"); }
  catch { $("out").select(); setStatus("เลือกข้อความแล้ว กดคัดลอกได้เลย"); }
});
