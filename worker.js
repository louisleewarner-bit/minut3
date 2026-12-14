// Minut3 speech worker: runs Whisper on this device. Audio never leaves it.
import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

let asr = null;
let loadedKey = '';

const MODELS = {
  quick: ['onnx-community/whisper-tiny.en', 'Xenova/whisper-tiny.en'],
  better: ['onnx-community/whisper-base.en', 'Xenova/whisper-base.en'],
};

function progressReporter() {
  const files = new Map();
  let last = -1;
  return (p) => {
    if (!p || p.status !== 'progress' || !p.total) return;
    files.set(p.file, [p.loaded || 0, p.total]);
    let loaded = 0, total = 0;
    for (const [l, t] of files.values()) { loaded += l; total += t; }
    const pct = total ? Math.floor((loaded / total) * 100) : 0;
    if (pct !== last) { last = pct; self.postMessage({ type: 'progress', pct }); }
  };
}

async function load(quality, devices) {
  const key = quality + '|' + devices.join(',');
  if (asr && loadedKey === key) return;
  asr = null;
  let lastErr = null;
  for (const device of devices) {
    for (const model of MODELS[quality] || MODELS.quick) {
      try {
        const opts = { device, progress_callback: progressReporter() };
        opts.dtype = device === 'webgpu'
          ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
          : 'q8';
        asr = await pipeline('automatic-speech-recognition', model, opts);
        loadedKey = key;
        self.postMessage({ type: 'ready', device, model });
        return;
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw lastErr || new Error('No speech model could be loaded');
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'load') {
      await load(m.quality, m.devices);
    } else if (m.type === 'run') {
      if (!asr) throw new Error('Speech model is not loaded');
      const t0 = performance.now();
      const out = await asr(m.pcm);
      const text = (out && out.text ? String(out.text) : '').trim();
      self.postMessage({ type: 'result', id: m.id, text, ms: performance.now() - t0 });
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: m.id, stage: m.type, message: String((e && e.message) || e) });
  }
};
