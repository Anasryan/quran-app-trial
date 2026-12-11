/* التسميع بالصوت — نسخة تجريبية فقط (preview).
   بيشتغل جوه شاشة التسميع الموجودة (#/tasmee) من غير ما يلمس أي ملف في التطبيق. */

const HF = 'https://huggingface.co/Abdou/quran-asr-small/resolve/main/';
const MODEL_URL = HF + 'model.int8.onnx';
const TOKENS_URL = HF + 'tokens.txt';
const MCACHE = 'asr-model-v1';
const SIZE_MB = 34.4;

let enginePromise = null;
let recorder = null;
let busy = false;

/* ---------- أدوات ---------- */
const h = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const mb = (n) => (n / 1048576).toFixed(1);

/* ---------- الموديل ---------- */
async function modelReady() {
  try {
    const c = await caches.open(MCACHE);
    return !!(await c.match(MODEL_URL)) && !!(await c.match(TOKENS_URL));
  } catch (_) { return false; }
}

async function downloadModel(onProgress) {
  const c = await caches.open(MCACHE);
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error('تحميل الموديل رجع ' + res.status);
  const total = Number(res.headers.get('content-length') || 0);
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (onProgress) onProgress(got, total);
  }
  const blob = new Blob(chunks, { type: 'application/octet-stream' });
  await c.put(MODEL_URL, new Response(blob, { headers: { 'content-type': 'application/octet-stream' } }));
  const t = await fetch(TOKENS_URL);
  if (!t.ok) throw new Error('تحميل التوكنز رجع ' + t.status);
  await c.put(TOKENS_URL, new Response(await t.text(), { headers: { 'content-type': 'text/plain' } }));
  return blob.size;
}

async function engine() {
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    const { initASRModule, OfflineRecognizer } = await import('./vendor/sherpaw/index.js');
    const { loadVirtualData } = await import('./vendor/sherpaw/preloader.js');
    const c = await caches.open(MCACHE);
    const mres = await c.match(MODEL_URL);
    const tres = await c.match(TOKENS_URL);
    if (!mres || !tres) throw new Error('الموديل مش منزّل');
    const buf = await mres.arrayBuffer();
    const tokens = await tres.text();
    let asr;
    try { asr = await initASRModule(); }
    catch (e) {
      const m = String((e && e.message) || e);
      const err = new Error('engine');
      err.engine = /Aborted|CompileError|unrecognized opcode|LinkError|wasm|RuntimeError/i.test(m) ? 'wasm' : 'other';
      err.detail = m;
      throw err;
    }
    loadVirtualData({ module: asr, virtualData: { 'model.int8.onnx': buf, 'tokens.txt': tokens } });
    return new OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: { zipformerCtc: { model: 'model.int8.onnx' }, tokens: 'tokens.txt', numThreads: 1, provider: 'cpu', debug: 0 },
      decodingMethod: 'greedy_search'
    }, asr);
  })();
  try { return await enginePromise; } catch (e) { enginePromise = null; throw e; }
}

/* ---------- التفريغ في عامل منفصل ----------
   الموديل كان بيشتغل على الخيط الرئيسي، فنداءات الميكروفون كانت بتتقطع
   أثناء التفريغ (قياس على جهاز: فراغ ٣٤ ثانية). العامل بياخد الصوت ويرجّع
   النص، والخيط الرئيسي يفضل فاضي للميكروفون. */
let asrWorker = null, wseq = 0;
const wpending = new Map();

async function workerEngine() {
  if (asrWorker) return asrWorker;
  const w = new Worker(new URL('./asr-worker.js', import.meta.url), { type: 'module' });
  w.onmessage = (e) => {
    const m = e.data || {};
    const p = wpending.get(m.id);
    if (!p) return;
    wpending.delete(m.id);
    if (m.ok) p.resolve(m.text);
    else p.reject(new Error(m.message || 'فشل التفريغ'));
  };
  w.onerror = (e) => {
    const err = new Error(String((e && e.message) || 'worker'));
    wpending.forEach((p) => p.reject(err));
    wpending.clear();
    asrWorker = null;
  };
  const c = await caches.open(MCACHE);
  const mres = await c.match(MODEL_URL);
  const tres = await c.match(TOKENS_URL);
  if (!mres || !tres) throw new Error('الموديل مش منزّل');
  const buf = await mres.arrayBuffer();
  const tokens = await tres.text();
  const id = ++wseq;
  const ready = new Promise((resolve, reject) => wpending.set(id, { resolve, reject }));
  w.postMessage({ type: 'init', id, model: buf, tokens }, [buf]);
  await ready;
  asrWorker = w;
  try { window.__asrWorker = true; } catch (_) {}
  return w;
}

async function transcribe(samples, sr) {
  const w = await workerEngine();
  const id = ++wseq;
  const copy = new Float32Array(samples); // نسخة قابلة للنقل، عشان ما نسرقش من مخزن الأب
  const done = new Promise((resolve, reject) => wpending.set(id, { resolve, reject }));
  w.postMessage({ type: 'transcribe', id, samples: copy, sr }, [copy.buffer]);
  return done;
}

/* ---------- فحص مستوى الميكروفون ----------
   بيتفتح ثانية قبل التسجيل وبيقيس أقصى حد، عشان التنبيه على القص ييجي
   قبل ما يقرأ مش بعده. */
const MIC = { clip: 0.98, quiet: 0.015, secs: 1.2 };
// أقل من كده = مفيش صوت وصل خالص (ميكروفون متكتّم أو مش بيبعت حاجة)، مش صوت واطي
const SILENT_PEAK = 0.002;

function peakRms(d) {
  let peak = 0, s = 0;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; s += d[i] * d[i]; }
  return { peak, rms: Math.sqrt(s / Math.max(1, d.length)) };
}

/* --- فتح الميكروفون: سياق صوت لازم يكون شغّال، وإلا مفيش صوت بيوصل خالص --- */
function micErr(code, tail) { const e = new Error(tail || code); e.micCode = code; return e; }

function micAr(e) {
  if (e && e.engine === 'wasm')
    return 'المتصفح ده مش قادر يشغّل موديل التفريغ (محرّك التشغيل مش مدعوم فيه). جرّب Chrome محدّث، وافتح التطبيق من المتصفح نفسه مش من جوه تطبيق تاني. باقي التطبيق شغال عادي.';
  if (e && e.engine)
    return 'موديل التفريغ مش اتحمّل على الجهاز ده. اقفل الصفحة وافتحها تاني، ولو كرّر جرّب متصفح تاني.';
  const code = e && e.micCode;
  if (code === 'ctx') return 'الميكروفون اتفتح بس الصوت مش بيوصل للتطبيق. اقفل الصفحة وافتحها تاني، ولو كرّر جرّب متصفح تاني.';
  const n = (e && e.name) || '';
  if (n === 'NotAllowedError' || n === 'SecurityError')
    return 'المتصفح رافض إذن الميكروفون. دوس على علامة القفل جنب العنوان، خلّي الميكروفون «مسموح»، وبعدين جرّب تاني.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError')
    return 'مفيش ميكروفون متاح على الجهاز.';
  if (n === 'NotReadableError' || n === 'AbortError')
    return 'الميكروفون مشغول بتطبيق تاني. اقفل أي تطبيق بيسجّل أو بيتكلم، وجرّب تاني.';
  if (n === 'NotSupportedError')
    return 'المتصفح مش بيدعم التسجيل بالطريقة اللي محتاجينها. جرّب Chrome أو Safari محدّث.';
  try { console.warn('[mic]', (e && e.name) || '', (e && e.message) || e); } catch (_) {}
  return 'مش عارفين نفتح الميكروفون على الجهاز ده. اقفل التطبيق وافتحه تاني، ولو كرّر جرّب متصفح تاني.';
}

// سياق واحد بس للتسجيل، وبيتعمل بمعدل الميكروفون نفسه.
// لو عملناه بـ16000 والستريم شغّال 48000، كروم بيرفض يوصّل الاتنين
// (AudioNodes from AudioContexts with different sample-rate). التحويل لـ16000 بعد التسجيل.
let audioCtx = null;

/* ---------- عدّادات التشخيص: بتظهر بس لما العنوان فيه diag=1 ----------
   الهدف: نعرف الصوت بيروح فين قبل الموديل. نداءات الميكروفون، العينات،
   أطول فراغ بين نداءين (علامة إن الخيط الرئيسي مشغول)، وتحويل المعدل،
   وتغطية التقطيع. */
const DIAG = { on:false, cb:0, frames:0, sec:0, maxGap:0, gaps100:0, lastT:0,
  recSamples:0, recRate:0, resIn:0, resOut:0, segs:0, covered:0, total:0, box:null, timer:null };
try { DIAG.on = /[?&#]diag=1/.test(location.href) || localStorage.getItem('asr.diag') === '1'; } catch (_) {}
function diagBox() {
  if (!DIAG.on) return null;
  if (DIAG.box && document.body.contains(DIAG.box)) return DIAG.box;
  const d = document.createElement('div');
  d.id = 'asr-diag';
  d.dir = 'rtl';
  d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;background:#111d;color:#fff;font:11px/1.5 system-ui;padding:6px 8px;border-radius:8px;max-width:70vw;white-space:pre-wrap;pointer-events:none';
  document.body.appendChild(d);
  DIAG.box = d;
  return d;
}
function diagPaint() {
  const b = diagBox(); if (!b) return;
  const k = (n) => (Math.round(n * 10) / 10).toString();
  const cov = DIAG.total ? Math.round((DIAG.covered / DIAG.total) * 100) : 0;
  b.textContent =
    'تسجيل: ' + DIAG.cb + ' نداء · ' + DIAG.frames + ' عينة · ' + k(DIAG.sec) + 'ث\n' +
    'أطول فراغ: ' + Math.round(DIAG.maxGap) + 'مث · فراغات>100مث: ' + DIAG.gaps100 + '\n' +
    'تحويل: ' + DIAG.recSamples + ' → ' + DIAG.resOut + '\n' +
    'تقطيع: ' + DIAG.segs + ' مقطع · مغطى ' + cov + '% · ضايع ' + k(DIAG.total ? (DIAG.total - DIAG.covered) / 16000 : 0) + 'ث';
}
function diagStart() {
  if (!DIAG.on || DIAG.timer) return;
  DIAG.timer = setInterval(diagPaint, 500);
}

function makeCtx(rate) {
  try { return rate ? new AudioContext({ sampleRate: rate }) : new AudioContext(); }
  catch (_) { return new AudioContext(); }
}

function streamRate(stream) {
  try {
    const t = stream && stream.getAudioTracks && stream.getAudioTracks()[0];
    const v = t && t.getSettings ? t.getSettings().sampleRate : 0;
    return v || 0;
  } catch (_) { return 0; }
}

async function getCtx(stream, reuse) {
  const want = streamRate(stream);
  if (reuse && audioCtx && audioCtx.state !== 'closed' && (!want || audioCtx.sampleRate === want)) {
    await ensureRunning(audioCtx);
    return audioCtx;
  }
  if (audioCtx && audioCtx.state !== 'closed') { try { await audioCtx.close(); } catch (_) {} audioCtx = null; }
  const ctx = makeCtx(want);
  audioCtx = ctx;
  await ensureRunning(ctx);
  return ctx;
}

async function ensureRunning(ctx) {
  if (!ctx) return;
  if (ctx.state === 'running') return;
  try { await ctx.resume(); } catch (_) {}
  if (ctx.state !== 'running') throw micErr('ctx');
}

async function checkMic(preCtx) {
  const strict = !!preCtx;
  let stream = null, ctx = preCtx || null, proc = null, src = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    if (!ctx) {
      try { ctx = await getCtx(stream, false); }
      catch (e) { if (strict) throw e; return { unknown: true, at: Date.now() }; }
    }
    try { await ensureRunning(ctx); }
    catch (e) { if (strict) throw e; return { unknown: true, at: Date.now() }; }
    src = ctx.createMediaStreamSource(stream);
    proc = ctx.createScriptProcessor(4096, 1, 1);
    let peak = 0, sum = 0, n = 0, frames = 0, clipped = 0;
    const done = new Promise((res) => {
      proc.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        const st = peakRms(d);
        if (st.peak > peak) peak = st.peak;
        if (st.peak >= MIC.clip) clipped++;
        sum += st.rms * st.rms * d.length; n += d.length;
        frames += d.length;
        if (frames >= ctx.sampleRate * MIC.secs) res(true);
      };
    });
    src.connect(proc);
    proc.connect(ctx.destination);
    let t = null;
    const watchdog = new Promise((res) => { t = setTimeout(() => res(false), Math.round(MIC.secs * 1000) + 3000); });
    const ok = await Promise.race([done, watchdog]);
    clearTimeout(t);
    if (!ok) { if (strict) throw micErr('ctx'); return { unknown: true, at: Date.now() }; }
    if (!(peak > SILENT_PEAK)) return { silent: true, peak, at: Date.now() };
    return { peak, rms: Math.sqrt(sum / Math.max(1, n)), clipped: clipped > 0, at: Date.now() };
  } catch (e) {
    if (strict || (e && e.name && e.name !== 'NotAllowedError' && e.name !== 'SecurityError')) {
      if (e && e.name === 'NotAllowedError') throw e;
      if (strict) throw e;
    }
    throw e;
  } finally {
    try { if (proc) proc.disconnect(); if (src) src.disconnect(); } catch (_) {}
    try { if (stream) stream.getTracks().forEach((x) => x.stop()); } catch (_) {}
    if (!preCtx && ctx && ctx !== audioCtx) { try { await ctx.close(); } catch (_) {} }
  }
}

function micVerdict(c) {
  if (!c) return { kind: 'none', text: '' };
  if (c.err) return { kind: 'err', text: 'ما قدرناش نفتح الميكروفون. ' + c.err };
  if (c.unknown) return { kind: 'none', text: 'هنقيس مستوى الصوت أول ما تبدأ التسجيل.' };
  if (c.silent) return { kind: 'err', text: 'الميكروفون مفتوح بس مفيش صوت وصله خالص. اتأكد إنه مش متكتّم (mute) أو مشغول بتطبيق تاني، وإن الإذن مسموح، وبعدين جرّب تاني.' };
  if (c.clipped) return { kind: 'clip', text: 'الصوت عالي جدًا وبيقصّ عند آخره. بعد شوية عن الميكروفون أو وطّي صوتك، وبعدين اقرأ.' };
  if (c.peak < MIC.quiet) return { kind: 'quiet', text: 'الصوت واطي أوي. قرّب من الميكروفون شوية، وبعدين اقرأ.' };
  if (c.peak > 0.6) return { kind: 'hot', text: 'الصوت عالي بس مش بيقصّ. لو بعدت شوية عن الميكروفون يبقى أحسن.' };
  return { kind: 'ok', text: 'مستوى الصوت تمام.' };
}

function paintMic() {
  const box = panel && panel.querySelector('.asr-mic');
  const line = box && box.querySelector('.asr-mic-line');
  if (!line) return;
  const v = micVerdict(micState);
  box.dataset.kind = v.kind || 'none';
  line.textContent = v.text || 'بنتأكد من مستوى الصوت…';
  const again = box.querySelector('.asr-mic-again');
  if (again) again.style.display = micState ? '' : 'none';
}

async function startRecording(opts) {
  opts = opts || {};
  const onTick = opts.onTick;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  });
  let ctx = opts.ctx || null;
  try { ctx = await getCtx(stream, !!opts.ctx); }
  catch (e) {
    try { stream.getTracks().forEach((x) => x.stop()); } catch (_) {}
    throw e;
  }
  try { await ensureRunning(ctx); }
  catch (e) {
    try { stream.getTracks().forEach((x) => x.stop()); } catch (_) {}
    try { await ctx.close(); } catch (_) {}
    throw e;
  }
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  if (DIAG.on) { DIAG.cb = 0; DIAG.frames = 0; DIAG.sec = 0; DIAG.maxGap = 0; DIAG.gaps100 = 0; DIAG.lastT = 0;
    DIAG.recSamples = 0; DIAG.resIn = 0; DIAG.resOut = 0; DIAG.segs = 0; DIAG.covered = 0; DIAG.total = 0; diagPaint(); }
  const chunks = [];
  const as = opts.autoStop || null;
  let frames = 0, spoke = false, quietFor = 0, peak = 0, fired = false;
  const rec = {
    sampleRate: ctx.sampleRate,
    autoStop: null,
    peak: 0,
    stop: async () => {
      try { proc.disconnect(); src.disconnect(); } catch (_) {}
      stream.getTracks().forEach((t) => t.stop());
      const sr = ctx.sampleRate;
      if (ctx !== audioCtx) { try { await ctx.close(); } catch (_) {} }
      let n = 0;
      chunks.forEach((c) => { n += c.length; });
      const all = new Float32Array(n);
      let o = 0;
      chunks.forEach((c) => { all.set(c, o); o += c.length; });
      if (DIAG.on) { DIAG.recSamples = all.length; DIAG.recRate = sr; }
      return { samples: all, sampleRate: sr };
    }
  };
  proc.onaudioprocess = (e) => {
    const d = e.inputBuffer.getChannelData(0);
    if (DIAG.on) {
      DIAG.cb++; DIAG.frames += d.length;
      const now = ctx.currentTime;
      if (DIAG.lastT) { const g = (now - DIAG.lastT) * 1000; if (g > DIAG.maxGap) DIAG.maxGap = g; if (g > 100) DIAG.gaps100++; }
      DIAG.lastT = now; DIAG.sec = now; diagStart();
    }
    chunks.push(new Float32Array(d));
    frames += d.length;
    const sec = frames / ctx.sampleRate;
    const st = peakRms(d);
    if (st.peak > peak) { peak = st.peak; rec.peak = peak; }
    if (opts.onLevel) opts.onLevel(st, sec, peak);
    if (as && !fired) {
      const loud = st.rms > 0.012;
      if (loud) { spoke = true; quietFor = 0; } else if (spoke) quietFor += d.length / ctx.sampleRate;
      if (spoke && quietFor >= as.silenceSec && sec >= as.minSec) { fired = true; rec.autoStop = 'silence'; }
      else if (!spoke && sec >= 3 && peak < SILENT_PEAK) { fired = true; rec.autoStop = 'silent'; }
      else if (sec >= as.maxSec) { fired = true; rec.autoStop = 'cap'; }
      if (fired && opts.onAutoStop) setTimeout(() => opts.onAutoStop(rec.autoStop), 0);
    }
    if (onTick) onTick(sec);
  };
  src.connect(proc);
  proc.connect(ctx.destination);
  // لو مفيش ولا فريم صوت وصل في أول ١.٥ ثانية، يبقى السياق مش شغّال: نرمي خطأ واضح بدل ما الشاشة تفضل «بنسجّل…»
  let tick = null;
  const firstFrame = await new Promise((res) => {
    tick = setInterval(() => { if (frames > 0) { clearInterval(tick); tick = null; res(true); } }, 40);
    setTimeout(() => { if (tick) { clearInterval(tick); tick = null; res(false); } }, 1500);
  });
  if (!firstFrame) {
    try { proc.disconnect(); src.disconnect(); } catch (_) {}
    try { stream.getTracks().forEach((x) => x.stop()); } catch (_) {}
    try { await ctx.close(); } catch (_) {}
    throw micErr('ctx');
  }
  return rec;
}

function resample(samples, from, to) {
  if (from === to) return samples;
  // نسب صحيحة: متوسط كل مجموعة (أفضل بكتير من الاستيفاء الخطي، اللي بيعمل تشويش)
  if (from % to === 0) {
    const k = from / to;
    const n = Math.floor(samples.length / k);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < k; j++) s += samples[i * k + j];
      out[i] = s / k;
    }
    return out;
  }
  const ratio = to / from;
  const n = Math.floor(samples.length * ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / ratio;
    const i0 = Math.floor(x);
    const i1 = Math.min(i0 + 1, samples.length - 1);
    const f = x - i0;
    out[i] = samples[i0] * (1 - f) + samples[i1] * f;
  }
  return out;
}

/* ---------- تقطيع الصوت قبل الموديل (VAD) ----------
   الموديل بيقرا مقاطع قصيرة أحسن بكتير من التسجيل كله مرة واحدة: على تسجيل
   ٣٣ ثانية بيسيب آيات كاملة. فبنقطّع عند الوقفة الحقيقية للقارئ (٠٫٨ ثانية)
   وبنسقّف المقطع عند ٢٠ ثانية، وبنرجّع نتايج كل مقطع في مكانه. */
const VAD = { pause: 0.8, cap: 20, min: 8, pad: 0.15, overlap: 0.2, hang: 0.25 };

function energyFrames(audio, sr) {
  const hop = Math.max(1, Math.round(sr * 0.01));
  const win = hop * 2;
  const n = Math.max(1, Math.floor((audio.length - win) / hop) + 1);
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * hop;
    for (let j = 0; j < win; j++) { const v = audio[o + j] || 0; s += v * v; }
    db[i] = 10 * Math.log10(s / win + 1e-10);
  }
  return { db, hop, win };
}

function pctOf(db, p) {
  const a = Array.prototype.slice.call(db).sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * p)))];
}

/* مقاطع الكلام: حدّ متكيّف من توزيع الطاقة، ٣ إطارات فوقه يبدأ، ٢٥٠ مللي تحته يقف. */
function speechRegions(audio, sr) {
  const { db, hop } = energyFrames(audio, sr);
  const p10 = pctOf(db, 0.10), p50 = pctOf(db, 0.50), p90 = pctOf(db, 0.90);
  let thr = Math.min(Math.max(p10 + 9, p50 + 4), p90 - 3);
  if (!(thr > -90)) thr = -45;
  const START = 3, END = Math.max(3, Math.round(VAD.hang / 0.01));
  const regs = [];
  let above = 0, below = 0, inS = false, start = 0;
  for (let i = 0; i < db.length; i++) {
    const hot = db[i] > thr;
    if (!inS) {
      above = hot ? above + 1 : 0;
      if (above >= START) { inS = true; start = Math.max(0, (i - above + 1) * hop); below = 0; }
    } else {
      below = hot ? 0 : below + 1;
      if (below >= END) { inS = false; regs.push([start, (i - below + 1) * hop]); }
    }
  }
  if (inS) regs.push([start, audio.length]);
  const pad = Math.round(VAD.pad * sr);
  return regs
    .filter(([s, e]) => e - s > 0.15 * sr)
    .map(([s, e]) => [Math.max(0, s - pad), Math.min(audio.length, e + pad)]);
}

/* خطة التقطيع: كل مقطع [بداية، نهاية] بالعينات. */
function planSegments(audio, sr) {
  const regs = speechRegions(audio, sr);
  if (!regs.length) return [];
  const capS = VAD.cap * sr, minS = VAD.min * sr, pauseS = VAD.pause * sr;
  const groups = [];
  let cur = null;
  for (const [s, e] of regs) {
    if (!cur) { cur = [s, e]; continue; }
    const gap = s - cur[1];
    const len = cur[1] - cur[0];
    // نكمل نفس المقطع لو مش هيعدّي السقف، وطالما مفيش وقفة حقيقية أو المقطع لسه قصير
    if (e - cur[0] <= capS && (gap < pauseS || len < minS)) cur[1] = e;
    else { groups.push(cur); cur = [s, e]; }
  }
  if (cur) groups.push(cur);
  // أي مقطع عدّى السقف: نقصّه عند أطول وقفة جواه، ولو مفيش وقفة عند أهدأ لحظة
  const { db, hop } = energyFrames(audio, sr);
  const out = [];
  for (const [gs, ge] of groups) {
    const stack = [[gs, ge]];
    while (stack.length) {
      const [x, y] = stack.shift();
      if (y - x <= capS) { out.push([x, y]); continue; }
      let cut = -1, best = 0;
      for (let i = 0; i < regs.length - 1; i++) {
        const a = regs[i][1], b = regs[i + 1][0];
        if (a >= x + minS && b <= x + capS && b - a > best) { best = b - a; cut = Math.round((a + b) / 2); }
      }
      if (cut < 0) {
        const lo = x + minS, hi = Math.min(y, x + capS);
        const f0 = Math.max(0, Math.floor(lo / hop) - 4), f1 = Math.min(db.length, Math.floor(hi / hop) + 4);
        let k = f0;
        for (let i = f0; i < f1; i++) if (db[i] < db[k]) k = i;
        cut = f1 > f0 ? k * hop : lo;
      }
      stack.unshift([cut, y]);
      stack.unshift([x, cut]);
    }
  }
  // هامش صغير حوالين كل مقطع عشان الموديل يبقى عنده سياق
  const ov = Math.round(VAD.overlap * sr);
  return out.map(([s, e]) => [Math.max(0, s - ov), Math.min(audio.length, e + ov)]);
}

/* تفريغ مقطّع: كل مقطع لوحده، والنتايج بترجع بالترتيب مع حدودها. */
async function transcribeSegments(audio, sr, onStep) {
  const plan = planSegments(audio, sr);
  if (DIAG.on) {
    DIAG.segs = plan.length; DIAG.total = audio.length;
    DIAG.covered = plan.reduce((t, p) => t + (p[1] - p[0]), 0);
    diagPaint();
  }
  if (!plan.length) return { segs: [], text: '', plan };
  const segs = [];
  for (let i = 0; i < plan.length; i++) {
    const [s, e] = plan[i];
    if (onStep) onStep(i + 1, plan.length, (e - s) / sr);
    const text = await transcribe(audio.subarray(s, e), sr);
    segs.push({ s, e, t0: s / sr, t1: e / sr, text });
  }
  return { segs, text: segs.map((x) => x.text).filter(Boolean).join(' '), plan };
}

/* ---------- المقارنة ---------- */
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u06E5\u06E6\u08F0-\u08FF]/g;
function normWord(w) {
  return w.replace(MARKS, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0626/g, '\u064A')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0629/g, '\u0647')
    .replace(/[^\u0621-\u064A]/g, '');
}

/* تنسيق نتايج المقاطع على كلمات الصفحة: كل كلمة بتاخد حالة
   ok = اتطابقت، err = اتسمعت بس مش مطابقة، skip = المقطع اللي فيه ما اتفحصش،
   none = لسه ما وصلناش لها. */
function stitch(expected, segs, totalSamples) {
  const n = expected.length;
  const state = new Array(n).fill('none');
  const rows = [];
  let ptr = 0, matched = 0, last = -1;
  for (const seg of segs) {
    const got = String(seg.text || '').split(/\s+/).map(normWord).filter(Boolean);
    const from = Math.min(n, Math.max(0, Math.round((seg.s / totalSamples) * n)));
    const to = Math.min(n, Math.max(from, Math.round((seg.e / totalSamples) * n)));
    let abs = [];
    if (got.length) {
      const hi = Math.min(n, ptr + got.length * 3 + 24);
      const win = expected.slice(ptr, hi);
      abs = lcsMatch(win, got).map((i) => i + ptr);
      for (const i of abs) state[i] = 'ok';
      matched += abs.length;
      if (abs.length) { last = Math.max(last, abs[abs.length - 1]); ptr = Math.max(ptr, last + 1); }
    }
    seg._got = got.length;
    seg._abs = abs;
    seg._from = from;
    seg._to = to;
    rows.push({ t0: seg.t0, t1: seg.t1, got: got.length, matched: abs.length, heard: got.length > 0 });
  }
  // الكلمات اللي بعد آخر كلمة اتسمعت ما اتقرتش أصلًا: ما تتعلّمش "ما اتفحصتش"
  for (const seg of segs) {
    const to = Math.min(seg._to, last + 1);
    if (!seg._got) {
      for (let i = seg._from; i < to; i++) if (state[i] === 'none') state[i] = 'skip';
    } else if (!seg._abs.length) {
      for (let i = seg._from; i < to; i++) if (state[i] === 'none') state[i] = 'err';
    }
  }
  // كلمات جوه المدى اللي اتسمع بس ما اتطابقتش = غلط (أو ناقصة)
  for (let i = 0; i <= last && i < n; i++) if (state[i] === 'none') state[i] = 'err';
  let ok = 0, wrong = 0, skip = 0;
  for (const s of state) { if (s === 'ok') ok++; else if (s === 'err') wrong++; else if (s === 'skip') skip++; }
  return { state, rows, matched: ok, wrong, skip, last, covered: last + 1 };
}

function lcsMatch(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const matched = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { matched.push(i); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return matched;
}

/* كلمات الصفحة: النص العثماني من data/quran، مش من الجليفات اللي في الـDOM
   (كل كلمة في صفحة المصحف جليف واحد، فقراءتها من الـDOM بتطلع حروف مش عربية). */
async function expectedWords() {
  const els = Array.from(document.querySelectorAll('#view .mw[data-id]'));
  if (!els.length) return [];
  const ids = els.map((e) => e.dataset.id.split(':').map(Number));
  const surahs = Array.from(new Set(ids.map((i) => i[0])));
  const data = {};
  for (const s of surahs) {
    try {
      const r = await fetch('./data/quran/' + String(s).padStart(3, '0') + '.json');
      if (!r.ok) continue;
      const d = await r.json();
      data[s] = d.verses || [];
    } catch (_) {}
  }
  return els.map((el, k) => {
    const s = ids[k][0], a = ids[k][1], w = ids[k][2];
    const v = (data[s] || []).find((x) => x.n === a);
    const words = (v && v.words) || (v && v.t ? v.t.split(/\s+/) : []);
    return { el, text: words[w] || '' };
  }).filter((x) => x.text);
}

/* ---------- الواجهة ---------- */
let panel = null;
let fab = null;

/* ---------- الوضع: آية بآية (الأساسي) أو متصل ---------- */
let mode = 'ayah';
let ayahIdx = 0;
let ayahCache = null;
let micState = null;
let micChecking = false;

function pageAyahs(words) {
  const map = new Map();
  for (const w of words) {
    const id = String(w.el.dataset.id || '').split(':').map(Number);
    const key = id[0] + ':' + id[1];
    if (!map.has(key)) map.set(key, { key, s: id[0], a: id[1], words: [] });
    map.get(key).words.push(w);
  }
  return Array.from(map.values());
}

function clearMarks() {
  document.querySelectorAll('#view .mw.err, #view .mw.skip').forEach((e) => e.classList.remove('err', 'skip'));
}

function status(t) {
  const s = panel && panel.querySelector('.asr-status');
  if (s) s.textContent = t;
}
function progress(frac) {
  const b = panel && panel.querySelector('.asr-bar > i');
  if (b) b.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
}

async function render() {
  const ready = await modelReady();
  const body = panel.querySelector('.asr-body');
  body.innerHTML = '';
  const old = panel.querySelector('.asr-out');
  if (old) old.remove();
  const bar = h('<div class="asr-bar"><i></i></div>');
  if (!ready) {
    body.appendChild(h(`<div class="asr-note">موديل التسميع حجمه ${SIZE_MB} ميجا. بينزل مرة واحدة بس، وبعد كده التسميع بيشتغل من غير نت.</div>`));
    const b = h('<button class="asr-btn">نزّل الموديل</button>');
    b.onclick = async () => {
      if (busy) return;
      busy = true; b.disabled = true;
      body.appendChild(bar);
      status('بننزّل…');
      try {
        const size = await downloadModel((got, total) => {
          progress(total ? got / total : 0);
          status('بننزّل ' + mb(got) + ' من ' + (total ? mb(total) : SIZE_MB) + ' ميجا');
        });
        status('خلص التحميل (' + mb(size) + ' ميجا). الموديل متخزّن.');
        busy = false;
        render();
      } catch (e) {
        status('فشل التحميل: ' + e.message);
        busy = false; b.disabled = false;
      }
    };
    body.appendChild(b);
  } else {
    const tabs = h('<div class="asr-modes"></div>');
    const mk = (k, label) => {
      const b = h('<button class="asr-mode' + (mode === k ? ' on' : '') + '" type="button">' + label + '</button>');
      b.onclick = () => { if (busy) return; mode = k; render(); };
      return b;
    };
    tabs.appendChild(mk('ayah', 'آية بآية'));
    tabs.appendChild(mk('flow', 'متصل'));
    body.appendChild(tabs);
    if (mode === 'ayah') {
      const words = await expectedWords();
      ayahCache = pageAyahs(words);
      if (!ayahCache.length) {
        body.appendChild(h('<div class="asr-note">افتح صفحة فيها آيات الأول، وبعدين سمّع.</div>'));
      } else {
        if (ayahIdx >= ayahCache.length) ayahIdx = ayahCache.length - 1;
        const a = ayahCache[ayahIdx];
        body.appendChild(h('<div class="asr-note">الآية ' + a.a + ' من ' + ayahCache.length + ' في الصفحة · ' + a.words.length + ' كلمة</div>'));
        body.appendChild(micBlock());
        const b = h('<button class="asr-btn">ابدأ تسجيل الآية</button>');
        b.onclick = () => toggleRecord(b);
        body.appendChild(b);
        if (ayahIdx < ayahCache.length - 1) {
          const nx = h('<button class="asr-btn ghost" type="button">الآية اللي بعدها ›</button>');
          nx.onclick = () => { if (busy) return; ayahIdx++; render(); };
          body.appendChild(nx);
        }
        body.appendChild(h('<div class="asr-note">اقرأها وخلاص: لما تسكت ثانية التسجيل بيقف لوحده، ولو كملت في اللي بعدها مش هيتحسب عليك غلط.</div>'));
        body.appendChild(h('<div class="asr-note">آية واحدة كل مرة: ده الوضع اللي الموديل فيه أدق.</div>'));
      }
    } else {
      body.appendChild(h('<div class="asr-note">متصل: اقرأ براحتك والموديل بيقطّع التسجيل لوحده. أقل دقة من آية بآية، والمقاطع اللي مفيش فيها كلام واضح بتتعلّم «ما اتفحصتش».</div>'));
      body.appendChild(micBlock());
      const b = h('<button class="asr-btn">ابدأ التسجيل المتصل</button>');
      b.onclick = () => toggleRecord(b);
      body.appendChild(b);
    }
  }
  const out = h('<div class="asr-out"></div>');
  panel.appendChild(out);
  if (!micState && !micChecking) {
    micChecking = true;
    checkMic()
      .then((c) => { micState = c; })
      .catch((e) => { micState = { err: micAr(e), at: Date.now() }; })
      .then(() => { micChecking = false; render(); });
  }
}

function micBlock() {
  const box = h('<div class="asr-mic"></div>');
  const line = h('<div class="asr-mic-line"></div>');
  const again = h('<button class="asr-mic-again" type="button">افحص الميكروفون تاني</button>');
  const paint = () => {
    const v = micVerdict(micState);
    box.dataset.kind = v.kind || 'none';
    line.textContent = v.text || 'بنتأكد من مستوى الصوت…';
    again.style.display = micState ? '' : 'none';
  };
  again.onclick = async () => {
    if (busy) return;
    micState = null;
    paint();
    let c = null;
    try { c = makeCtx(); } catch (_) { c = null; }
    try { micState = await checkMic(c); }
    catch (e) { micState = { err: micAr(e), at: Date.now() }; }
    paint();
  };
  box.appendChild(line);
  box.appendChild(again);
  paint();
  return box;
}

async function toggleRecord(btn) {
  if (busy) return;
  if (!recorder) return beginRecord(btn);
  return finishRecord(btn);
}

async function beginRecord(btn) {
  const ayahMode = mode === 'ayah';
  const ay = ayahMode && ayahCache ? ayahCache[ayahIdx] : null;
  const autoStop = ayahMode && ay
    ? { silenceSec: 1.4, minSec: 0.7, maxSec: Math.max(4, Math.min(25, ay.words.length * 2 + 2.5)) }
    : null;
  let ctx = null;
  try { ctx = makeCtx(); }
  catch (e) { ctx = null; }
  try {
    btn.textContent = 'بنستعد…';
    // السياق بيتعمل جوه الضغطة نفسها، وبعدين بنستنى يبقى شغّال قبل ما نوصّل الصوت
    if (ctx.state !== 'running') { try { await ctx.resume(); } catch (_) {} }
    let hint = '';
    recorder = await startRecording({
      ctx,
      onTick: (sec) => { status((hint ? hint + ' · ' : 'بنسجّل… ') + sec.toFixed(1) + ' ثانية'); },
      onLevel: (st, sec, pk) => {
        if (pk >= MIC.clip) hint = 'الصوت بيقصّ — بعد شوية عن الميكروفون';
        else if (sec >= 2 && pk < SILENT_PEAK) hint = 'مفيش صوت واصل خالص — اتأكد إن الميكروفون مش متكتّم وإن الإذن مسموح';
        else hint = '';
      },
      autoStop,
      onAutoStop: () => { if (recorder && !busy) finishRecord(btn); }
    });
    btn.textContent = 'إيقاف والتفريغ';
    btn.classList.add('rec');
    status(autoStop ? 'بنسجّل… اقرأ الآية، ولما تسكت ثانية هنوقف لوحدنا' : 'بنسجّل… اقرأ براحتك');
  } catch (e) {
    recorder = null;
    btn.textContent = ayahMode ? 'ابدأ تسجيل الآية' : 'ابدأ التسجيل المتصل';
    const msg = micAr(e);
    micState = { err: msg, at: Date.now() };
    status('الميكروفون مش شغال');
    try { await render(); status('الميكروفون مش شغال'); } catch (_) {}
  }
}

async function finishRecord(btn) {
  if (busy || !recorder) return;
  busy = true;
  btn.disabled = true;
  btn.textContent = 'بنفرّغ…';
  const stopKind = recorder.autoStop;
  try {
    const { samples, sampleRate } = await recorder.stop();
    recorder = null;
    btn.classList.remove('rec');
    let pk = 0;
    for (let i = 0; i < samples.length; i++) { const v = Math.abs(samples[i]); if (v > pk) pk = v; }
    // سكوت رقمي (أو مفيش فريمات): مانقولش «قصير» ولا «بيقصّ» ولا نعلّم كلمات — السبب إن مفيش صوت وصل
    if (!samples.length || stopKind === 'silent' || pk < SILENT_PEAK) {
      micState = { silent: true, at: Date.now() };
      paintMic();
      const out0 = panel.querySelector('.asr-out');
      if (out0) {
        out0.innerHTML = '';
        out0.appendChild(h('<div class="asr-note"></div>')).textContent =
          'مفيش حاجة اتسجلت، فمفيش تقييم للآية دي. ظبّط الميكروفون (السبب مكتوب في السطر الأحمر فوق) وبعدين اقرأ تاني.';
      }
      status('مفيش صوت خالص');
      busy = false;
      btn.disabled = false;
      btn.textContent = mode === 'ayah' ? 'ابدأ تسجيل الآية' : 'ابدأ التسجيل المتصل';
      return;
    }
    if (samples.length < sampleRate * 0.4) throw new Error('التسجيل قصير جدًا');
    micState = pk >= MIC.clip ? { clipped: true, at: Date.now() }
      : pk < MIC.quiet ? { peak: pk, quiet: true, at: Date.now() }
      : { peak: pk, at: Date.now() };
    paintMic();
    const audio = resample(samples, sampleRate, 16000);
    if (DIAG.on) { DIAG.resIn = samples.length; DIAG.resOut = audio.length; diagPaint(); }
    status('بنفرّغ ' + (audio.length / 16000).toFixed(1) + ' ثانية…');
    const t0 = performance.now();
    if (mode === 'ayah') {
      const ay = ayahCache && ayahCache[ayahIdx];
      if (!ay) throw new Error('مفيش آية محددة');
      // نفس تقطيع الـVAD، بس على آية واحدة: بيقص السكوت، ولو الآية طويلة بيقسّمها
      const res = await transcribeSegments(audio, 16000, (i, n) => status('بنفرّغ ' + i + ' من ' + n + '…'));
      const text = res.text;
      const ms = Math.round(performance.now() - t0);
      const expected = ay.words.map((w) => normWord(w.text));
      let got = text.split(/\s+/).map(normWord).filter(Boolean);
      // البسملة مش من كلمات الآية، فبنشيلها من أول اللي اتسمع قبل المقارنة.
      // ماعدا الفاتحة: البسملة فيها آية (١:١) وموجودة في كلمات الصفحة، فما تتشالش.
      let basmala = 0;
      if (!(ay.s === 1 && ay.a === 1)) {
        const B = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
        let k = 0;
        while (k < got.length && k < B.length && got[k] === B[k]) k++;
        if (k >= 3) { got = got.slice(k); basmala = k; }
      }
      const hit = new Set(lcsMatch(expected, got));
      void 0;
      ay.words.forEach((w, i) => {
        w.el.classList.remove('err', 'skip');
        if (!hit.has(i)) w.el.classList.add('err');
      });
      const extra = Math.max(0, got.length - expected.length);
      const out = panel.querySelector('.asr-out');
      if (out) {
        out.innerHTML = '';
        out.appendChild(h('<div class="asr-note">اللي سمعناه في الآية ' + ay.a + ':</div>'));
        out.appendChild(h('<div class="asr-text"></div>')).textContent = text || '(فاضي)';
        out.appendChild(h('<div class="asr-note"></div>')).textContent =
          'الآية ' + ay.a + ' · اتطابق ' + hit.size + ' كلمة من ' + expected.length +
          (hit.size === expected.length ? ' — كاملة' : ' · ' + (expected.length - hit.size) + ' كلمة متعلّمة') +
          (res.segs.length > 1 ? ' · ' + res.segs.length + ' مقاطع' : '') +
          (stopKind === 'cap' ? ' · وقفناه عند حد الطول' : stopKind === 'silence' ? ' · وقف لوحده' : '') +
          ' · ' + ms + ' مللي';
        if (extra > 0) out.appendChild(h('<div class="asr-note"></div>')).textContent =
          'سمعنا ' + extra + ' كلمة زيادة عن الآية دي، غالبًا بداية اللي بعدها. مش محسوبة غلط عليك.';
        if (basmala && !got.length) out.appendChild(h('<div class="asr-note"></div>')).textContent =
          'سمعنا البسملة بس والآية نفسها ما وصلتش. اقرأ الآية من غير البسملة، أو كمّل بعدها على طول.';
        if (hit.size === 0 && pk < MIC.quiet) out.appendChild(h('<div class="asr-note"></div>')).textContent =
          'والصوت اللي وصل كان واطي جدًا، فالتقييم ده مش حكم على قراءتك: قرّب من الميكروفون أو اتكلم أعلى، وجرّب تاني.';
      }
      status(hit.size === expected.length ? 'الآية كاملة. اللي بعدها؟' : 'خلص. شوف الكلمات المتعلّمة.');
      busy = false;
      btn.disabled = false;
      btn.textContent = 'ابدأ تسجيل الآية';
      return;
    }
    const res = await transcribeSegments(audio, 16000, (i, n, sec) => {
      status('بنفرّغ المقطع ' + i + ' من ' + n + ' (' + sec.toFixed(0) + ' ثانية)…');
    });
    const ms = Math.round(performance.now() - t0);
    const words = await expectedWords();
    const check = stitch(words.map((w) => normWord(w.text)), res.segs, audio.length);
    words.forEach((w, i) => {
      w.el.classList.remove('err', 'skip');
      if (check.state[i] === 'err') w.el.classList.add('err');
      if (check.state[i] === 'skip') w.el.classList.add('skip');
    });
    const out = panel.querySelector('.asr-out');
    if (out) {
      out.innerHTML = '';
      out.appendChild(h('<div class="asr-note">اللي سمعناه (كل مقطع لوحده):</div>'));
      out.appendChild(h('<div class="asr-text"></div>')).textContent = res.text || '(فاضي)';
      if (res.segs.length > 1) {
        const list = h('<div class="asr-segs"></div>');
        check.rows.forEach((r, k) => {
          const mm = Math.floor(r.t0 / 60), ss = Math.round(r.t0 % 60);
          const mm2 = Math.floor(r.t1 / 60), ss2 = Math.round(r.t1 % 60);
          const span = mm + ':' + String(ss).padStart(2, '0') + '–' + mm2 + ':' + String(ss2).padStart(2, '0');
          const txt = !r.heard
            ? 'مفيش كلام واضح — المقطع ده ما اتفحصش'
            : (r.matched ? 'سمعنا ' + r.got + ' كلمة · اتطابق ' + r.matched
                         : 'سمعنا ' + r.got + ' كلمة · مفيش ولا كلمة طابقت الصفحة');
          list.appendChild(h('<div class="asr-seg"' + (r.heard ? '' : ' data-off="1"') + '></div>')).textContent =
            'مقطع ' + (k + 1) + ' · ' + span + ' · ' + txt;
        });
        out.appendChild(list);
      }
      const note = h('<div class="asr-note"></div>');
      note.textContent = res.segs.length
        ? res.segs.length + ' مقاطع · اتطابق ' + check.matched + ' كلمة من ' + check.covered +
          (check.wrong ? ' · ' + check.wrong + ' كلمة متعلّمة' : '') +
          (check.skip ? ' · ' + check.skip + ' كلمة ما اتفحصتش' : '') +
          (words.length > check.covered ? ' · ' + (words.length - check.covered) + ' كلمة في الصفحة ما اتقريتش في التسجيل' : '') +
          ' · ' + ms + ' مللي'
        : 'مفيش كلام واضح في التسجيل — ما اتفحصش حاجة';
      out.appendChild(note);
    }
    status('خلص.');
  } catch (e) {
    if (e && e.engine) {
      const msg = micAr(e);
      micState = { err: msg, at: Date.now() };
      try { console.warn('[asr]', e.engine, e.detail || e.message); } catch (_) {}
      status(msg);
      try { await render(); status(msg); } catch (_) {}
    } else status('مشكلة: ' + e.message);
  }
  busy = false;
  btn.disabled = false;
  btn.textContent = 'ابدأ التسجيل';
}

function build() {
  if (fab) return;
  const style = h(`<style>
    .asr-fab{position:fixed;left:14px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:60;display:none;
      align-items:center;gap:8px;padding:10px 14px;border-radius:999px;border:1px solid var(--line,#d9d2c0);
      background:var(--card,#fff);color:var(--ink,#221f18);font:600 14px system-ui;box-shadow:0 6px 18px #0003;cursor:pointer}
    .asr-fab.on{display:inline-flex}
    .asr-panel{position:fixed;left:10px;right:10px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:61;
      background:var(--card,#fff);color:var(--ink,#221f18);border:1px solid var(--line,#d9d2c0);border-radius:16px;
      padding:14px;box-shadow:0 10px 30px #0004;display:none;font:14px/1.8 system-ui}
    .asr-panel.on{display:block}
    .asr-panel h4{margin:0 0 6px;font-size:15px}
    .asr-note{color:var(--ink-soft,#6b6350);font-size:13px;margin:4px 0}
    .asr-btn{margin-top:10px;width:100%;padding:12px;border-radius:12px;border:1px solid var(--line,#d9d2c0);
      background:var(--accent-soft,#eef4f1);color:var(--ink,#221f18);font:600 15px system-ui;cursor:pointer}
    .asr-btn.rec{background:#f6dcdc}
    .asr-bar{height:8px;border-radius:99px;background:var(--line,#e6dfcd);overflow:hidden;margin-top:10px}
    .asr-bar>i{display:block;height:100%;width:0;background:var(--accent,#1f6f54);transition:width .2s}
    .asr-status{font-size:13px;color:var(--ink-soft,#6b6350);margin-top:8px;min-height:18px}
    .asr-text{font-size:19px;line-height:1.9;margin:6px 0;font-weight:600}
    .asr-modes{display:flex;gap:6px;margin:0 0 8px}
    .asr-mode{flex:1;padding:8px 10px;border-radius:10px;border:1px solid var(--line,#d9d2c0);background:transparent;color:var(--ink-soft,#6b6350);font:600 13px system-ui;cursor:pointer}
    .asr-mode.on{background:var(--accent-soft,#eef4f1);color:var(--ink,#221f18);border-color:var(--accent,#1f6f54)}
    .asr-btn.ghost{background:transparent;font-weight:600;color:var(--ink-soft,#6b6350);margin-top:6px}
    .asr-segs{margin:8px 0;border-top:1px solid var(--line,#e2dbc9);padding-top:8px}
    .asr-seg{font-size:12.5px;line-height:1.9;color:var(--ink-soft,#6b6350)}
    .asr-seg[data-off]{color:#9a7b2e}
    #view .mw.skip{box-shadow:inset 0 -2px 0 0 #c9a227;border-radius:4px}
    .asr-mic{margin-top:8px;font-size:13px;line-height:1.7}
    .asr-mic[data-kind="clip"],.asr-mic[data-kind="quiet"],.asr-mic[data-kind="err"]{color:#a5342f}
    .asr-mic[data-kind="hot"]{color:#8a6d1f}
    .asr-mic[data-kind="ok"]{color:#1f6f54}
    .asr-mic-again{margin-top:2px;padding:4px 10px;border-radius:8px;border:1px solid var(--line,#d9d2c0);
      background:transparent;color:inherit;font:600 12px system-ui;cursor:pointer}
    .asr-close{position:absolute;left:10px;top:8px;border:0;background:transparent;font-size:18px;cursor:pointer;color:inherit}
  </style>`);
  document.head.appendChild(style);

  fab = h('<button class="asr-fab" type="button">🎤 سمّع بالصوت</button>');
  // ضغطة طويلة على الزرار بتشغّل عدّادات التشخيص أو تقفلها، وتفضل محفوظة على الجهاز
  let lpTimer = null;
  const lpOn = () => {
    lpTimer = setTimeout(() => {
      try {
        const now = localStorage.getItem('asr.diag') === '1';
        localStorage.setItem('asr.diag', now ? '0' : '1');
        DIAG.on = !now;
        if (DIAG.on) { diagStart(); diagPaint(); }
        else if (DIAG.box) { DIAG.box.remove(); DIAG.box = null; }
        const t = fab.textContent;
        fab.textContent = DIAG.on ? 'تشخيص: شغّال' : 'تشخيص: مقفول';
        setTimeout(() => { fab.textContent = t; }, 1500);
      } catch (_) {}
    }, 600);
  };
  const lpOff = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
  fab.addEventListener('pointerdown', lpOn);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => fab.addEventListener(ev, lpOff));
  panel = h('<div class="asr-panel"><button class="asr-close" type="button" aria-label="إغلاق">✕</button><h4>التسميع بالصوت</h4><div class="asr-body"></div><div class="asr-status"></div></div>');
  document.body.appendChild(fab);
  document.body.appendChild(panel);

  fab.onclick = () => {
    panel.classList.toggle('on');
    if (panel.classList.contains('on')) render();
  };
  panel.querySelector('.asr-close').onclick = () => panel.classList.remove('on');

  const sync = () => {
    const on = (location.hash || '').startsWith('#/tasmee');
    fab.classList.toggle('on', on);
    if (!on) panel.classList.remove('on');
  };
  addEventListener('hashchange', sync);
  setInterval(sync, 800);
  sync();
}

build();
/* debug hooks removed for the trial build */
