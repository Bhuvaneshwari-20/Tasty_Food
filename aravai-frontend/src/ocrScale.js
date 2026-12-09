import { Platform } from 'react-native';

// Free OCR of a weighing-scale photo (Tesseract, runs in the browser: no API, no cost, nothing sent to a server).
// Web only. On the phone app readScaleWeight() rejects with 'unavailable' and the photo is simply kept as a record.
// Tesseract is loaded from a CDN the first time it is needed (needs internet; the first read downloads ~2 MB of language data).
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
export const MATCH_TOLERANCE_KG = 0.01;   // typed weight and photo may differ by this much and still count as a match

let loading = null;
let workerPromise = null;

const loadTesseract = () => {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.reject(new Error('unavailable'));
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESS_URL;
      s.onload = () => resolve(window.Tesseract);
      s.onerror = () => { loading = null; reject(new Error('failed')); };
      document.head.appendChild(s);
    });
  }
  return loading;
};

const getWorker = () => {
  if (!workerPromise) {
    workerPromise = loadTesseract().then(async (T) => {
      const w = await T.createWorker('eng');
      await w.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: '11' });
      return w;
    }).catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
};

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new window.Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('failed'));
  img.src = src;
});

// grey + Otsu threshold, optionally inverted (dark digits on light OR light digits on dark display)
const variant = (img, invert) => {
  const maxW = 1400;
  const k = Math.min(1, maxW / img.width);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const g = new Uint8Array(c.width * c.height);
  const hist = new Array(256).fill(0);
  for (let i = 0, j = 0; i < d.data.length; i += 4, j++) {
    const v = Math.round(0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2]);
    g[j] = v; hist[v]++;
  }
  const total = g.length;
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sB = 0; let wB = 0; let best = 0; let thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB; const mF = (sum - sB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = t; }
  }
  for (let i = 0, j = 0; i < d.data.length; i += 4, j++) {
    let v = g[j] > thr ? 255 : 0;
    if (invert) v = 255 - v;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255;
  }
  ctx.putImageData(d, 0, 0);
  return c;
};

// every number a digit string could mean: "13500" -> 13500, 1350, 135, 13.5 ; "13.5" -> 13.5
const candidates = (tok) => {
  const out = new Set();
  const n = Number(tok);
  if (Number.isFinite(n)) out.add(n);
  const digits = tok.replace(/\D/g, '');
  if (digits && digits.length <= 7) for (let k = 1; k <= 3; k++) out.add(Number(digits) / 10 ** k);
  return [...out];
};

// photo (data URI) -> { reads: [numbers it could say], shown: 'text seen' }
export async function readScaleWeight(dataUri) {
  const worker = await getWorker();
  const img = await loadImage(dataUri);
  const tokens = [];
  for (const invert of [false, true]) {
    const { data } = await worker.recognize(variant(img, invert));
    (String(data.text || '').match(/\d+(?:\.\d+)?|\.\d+/g) || []).forEach((t) => { if (t.replace(/\D/g, '').length >= 2) tokens.push(t); });
  }
  const uniq = [...new Set(tokens)].slice(0, 12);
  const reads = [...new Set(uniq.flatMap(candidates))];
  return { reads, shown: uniq.slice(0, 4).join(', ') };
}

// How the photo compares with the weight typed for that bag: none | busy | unavailable | failed | unread | match | mismatch
export function photoStatus(bag, typedKg) {
  if (!bag || !bag.photo) return { status: 'none', shown: '' };
  if (bag.ocr === 'busy') return { status: 'busy', shown: '' };
  if (bag.ocr === 'unavailable') return { status: 'unavailable', shown: '' };
  if (bag.ocr === 'failed') return { status: 'failed', shown: '' };
  const reads = bag.reads || [];
  if (!reads.length) return { status: 'unread', shown: '' };
  if (!(typedKg > 0)) return { status: 'unread', shown: bag.shown || '' };
  return { status: reads.some((r) => Math.abs(r - typedKg) <= MATCH_TOLERANCE_KG) ? 'match' : 'mismatch', shown: bag.shown || '' };
}