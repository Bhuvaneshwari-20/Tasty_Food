// Free server-side reading of a weighing-scale photo (tesseract.js + jimp, no API, no cost).
//   npm install tesseract.js@5 jimp@0.22.12
// The first read downloads the English language data (~2 MB) and caches it as eng.traineddata, so the server needs internet once.
const MATCH_TOLERANCE_KG = 0.01;   // typed weight and photo may differ by this much and still count as a match

let workerPromise = null;
let queue = Promise.resolve();   // one worker reads one photo at a time

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = require('tesseract.js');
      const w = await createWorker('eng');
      await w.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: '11' });
      return w;
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

// black = 1 where the pixel is black; grow every black pixel by r pixels so the separate bars of a 7-segment digit join up
function dilate(black, w, h, r) {
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let k = -r; k <= r && !hit; k++) { const xx = x + k; if (xx >= 0 && xx < w && black[y * w + xx]) hit = 1; }
      tmp[y * w + x] = hit;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let k = -r; k <= r && !hit; k++) { const yy = y + k; if (yy >= 0 && yy < h && tmp[yy * w + x]) hit = 1; }
      out[y * w + x] = hit;
    }
  }
  return out;
}

// grey + Otsu threshold -> PNG buffers: dark digits on light AND light digits on dark display, each plain and with thickened strokes
async function variants(buf) {
  const Jimp = require('jimp');
  const img = await Jimp.read(buf);
  if (img.bitmap.width < 1000 || img.bitmap.width > 1400) img.resize(1400, Jimp.AUTO);   // small photos are scaled up
  const { data, width, height } = img.bitmap;
  const n = width * height;
  const g = new Uint8Array(n);
  const hist = new Array(256).fill(0);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const val = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    g[j] = val; hist[val]++;
  }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sB = 0; let wB = 0; let best = 0; let thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB; const mF = (sum - sB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = t; }
  }
  const out = [];
  for (const invert of [false, true]) {
    const black = new Uint8Array(n);
    for (let j = 0; j < n; j++) black[j] = (g[j] > thr) === invert ? 1 : 0;   // invert: bright pixels become black
    const grown = dilate(black, width, height, 2);
    for (const mask of [black, grown]) {
      for (let i = 0, j = 0; j < n; i += 4, j++) {
        const val = mask[j] ? 0 : 255;
        data[i] = data[i + 1] = data[i + 2] = val; data[i + 3] = 255;
      }
      out.push(await img.getBufferAsync(Jimp.MIME_PNG));
    }
  }
  return out;
}

// every number a digit string could mean: "13500" -> 13500, 1350, 135, 13.5 ; "13.5" -> 13.5
function candidates(tok) {
  const out = new Set();
  const n = Number(tok);
  if (Number.isFinite(n)) out.add(n);
  const digits = tok.replace(/\D/g, '');
  if (digits && digits.length <= 7) for (let k = 1; k <= 3; k++) out.add(Number(digits) / 10 ** k);
  return [...out];
}

async function readOnce(dataUri) {
  const buf = Buffer.from(String(dataUri).replace(/^data:image\/[a-z+.-]+;base64,/i, ''), 'base64');
  const worker = await getWorker();
  const tokens = [];
  for (const png of await variants(buf)) {
    const { data } = await worker.recognize(png);
    (String(data.text || '').match(/\d+(?:\.\d+)?|\.\d+/g) || []).forEach((t) => { if (t.replace(/\D/g, '').length >= 2) tokens.push(t); });
  }
  const uniq = [...new Set(tokens)].slice(0, 12);
  return { reads: [...new Set(uniq.flatMap(candidates))], shown: uniq.slice(0, 4).join(', ') };
}

// photo (data URI) -> { reads: [numbers it could say], shown: 'text seen' }
function readScaleWeight(dataUri) {
  const run = queue.then(() => readOnce(dataUri));
  queue = run.catch(() => {});
  return run;
}

// typed weight vs photo -> { match: 1 | 0 | null, read: 'text seen' }   (null = could not be checked)
async function checkPhoto(dataUri, typedKg) {
  try {
    const r = await readScaleWeight(dataUri);
    if (!r.reads.length) return { match: null, read: '' };
    return { match: r.reads.some((x) => Math.abs(x - typedKg) <= MATCH_TOLERANCE_KG) ? 1 : 0, read: r.shown };
  } catch (e) {
    console.error('Scale photo check failed:', e && e.message ? e.message : e);
    return { match: null, read: '' };
  }
}

module.exports = { checkPhoto, readScaleWeight, MATCH_TOLERANCE_KG };