/* عامل (worker) للموديل: التشغيل بيحصل هنا بعيد عن الخيط الرئيسي،
   عشان نداءات الميكروفون ما تتقطعش أثناء التفريغ. */
let rec = null;

async function init(model, tokens) {
  const { initASRModule, OfflineRecognizer } = await import('./vendor/sherpaw/index.js');
  const { loadVirtualData } = await import('./vendor/sherpaw/preloader.js');
  const asr = await initASRModule();
  loadVirtualData({ module: asr, virtualData: { 'model.int8.onnx': model, 'tokens.txt': tokens } });
  rec = new OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { zipformerCtc: { model: 'model.int8.onnx' }, tokens: 'tokens.txt', numThreads: 1, provider: 'cpu', debug: 0 },
    decodingMethod: 'greedy_search'
  }, asr);
  return true;
}

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    if (m.type === 'init') {
      await init(m.model, m.tokens);
      self.postMessage({ id: m.id, ok: true });
      return;
    }
    if (m.type === 'transcribe') {
      if (!rec) throw new Error('الموديل مش جاهز');
      const st = rec.createStream();
      st.acceptWaveform(m.sr || 16000, m.samples);
      rec.decode(st);
      const res = rec.getResult(st);
      self.postMessage({ id: m.id, ok: true, text: String((res && res.text) || '') });
      return;
    }
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, message: String((err && err.message) || err) });
  }
};
