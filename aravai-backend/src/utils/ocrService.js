// Optional Python photo reader (ocr_service/app.py: RapidOCR + OpenCV, fully local, no cloud).
// It is used ONLY when OCR_SERVICE_URL is set in .env. Without it the Node readers (ocr.js / qrReader.js) work alone, as before.
// When the service is set but cannot be reached, times out or answers with an error, the callers fall back to the Node readers.
//
// .env (optional)
//   OCR_SERVICE_URL          e.g. http://127.0.0.1:8002   (empty / missing = service not used)
//   OCR_SERVICE_TIMEOUT_MS   default 60000
const URL_BASE = () => String(process.env.OCR_SERVICE_URL || '').trim().replace(/\/$/, '');
const TIMEOUT = () => { const n = Number(process.env.OCR_SERVICE_TIMEOUT_MS); return Number.isFinite(n) && n > 0 ? n : 60000; };
const enabled = () => !!URL_BASE();

// POST the photo to the Python service -> parsed JSON. Throws on any failure (down / timeout / HTTP error / bad JSON).
async function post(route, buffer) {
  if (!enabled()) throw new Error('OCR_SERVICE_URL is not set');
  let res;
  try {
    res = await fetch(`${URL_BASE()}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: `data:image/jpeg;base64,${buffer.toString('base64')}` }),
      signal: AbortSignal.timeout(TIMEOUT()),
    });
  } catch (e) {
    throw new Error(/timeout|abort/i.test(String(e && (e.name || e.message))) ? 'OCR service timed out' : `OCR service not reachable (${e.message})`);
  }
  if (!res.ok) throw new Error(`OCR service answered ${res.status}`);
  return res.json();
}

// -> { value, unit, confidence, text, engine, reason } (same contract as ocr.readWeight). Throws when the service fails.
async function readWeight(buffer) {
  const r = await post('/weight', buffer);
  const value = r.value === null || r.value === undefined ? null : Number(r.value);
  if (value === null || !Number.isFinite(value)) {
    return { value: null, unit: null, confidence: null, text: r.text || null, engine: r.engine || 'rapidocr', reason: r.reason || 'No weight could be read from the display', status: 'UNREADABLE' };
  }
  return { value, unit: null, confidence: r.confidence ?? null, text: r.text || null, engine: r.engine || 'rapidocr', reason: null };
}

// -> { found, value, attempts, how, location } (same contract as qrReader.readQr). Throws when the service fails.
async function readQr(buffer) {
  const r = await post('/qr', buffer);
  const value = r && r.found && r.value ? String(r.value).trim() : '';
  return value ? { found: true, value, attempts: 1, how: 'python', location: null } : { found: false, value: null, attempts: 1, how: 'python', location: null };
}

module.exports = { enabled, post, readWeight, readQr };
