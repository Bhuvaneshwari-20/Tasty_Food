// Shared status words / colours of the lab approval workflow (same words as the API: services/labApprovalService.js)
export const STATUS_TONE = { PENDING: 'warn', WAITING_APPROVAL: 'info', APPROVED: 'ok', REJECTED: 'danger' };
export const STATUS_TEXT = { PENDING: 'Pending', WAITING_APPROVAL: 'Waiting for Approval', APPROVED: 'Approved', REJECTED: 'Rejected' };

// status of a lab object from the pre-sensory plan (prebatchService.labOf)
export function planLabStatus(x) {
  if (!x || !x.test_id) return 'PENDING';
  if (x.approved_at) return x.rejected ? 'REJECTED' : 'APPROVED';
  if (x.awaiting_approval) return 'WAITING_APPROVAL';
  return 'PENDING';
}
export function planLabNote(x) {
  if (!x || !x.test_id) return 'Not created';
  if (x.rejected) return `Rejected${x.remarks ? `: ${x.remarks}` : ''} - use Retest`;
  if (x.approved_at) return `Approved by ${x.approved_by || '-'}`;
  if (x.awaiting_approval) return 'Waiting for an authorised approver';
  if (x.not_submitted) return 'PASS saved - press Submit for Approval';
  if (x.state === 'FAIL') return 'FAIL - use Retest';
  if (x.state === 'HOLD') return 'On hold';
  return x.result && x.result !== 'PENDING' ? String(x.result).replace(/_/g, ' ') : 'Not entered yet';
}

// The same moisture calculation as the server (utils/labFormulas.js moisture). Used only to show the result while typing;
// the server works it out again and its validation is the one that counts.
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const given = (x) => x !== undefined && x !== null && String(x).trim() !== '';
export function moistureCalc({ tare_g, raw_g, dried_g } = {}) {
  if (![tare_g, raw_g, dried_g].every(given)) return { error: null, result: null, incomplete: true };
  const tare = Number(tare_g); const raw = Number(raw_g); const dried = Number(dried_g);
  if (![tare, raw, dried].every(Number.isFinite)) return { error: 'Weights must be numbers' };
  if (!(tare > 0 && raw > 0 && dried > 0)) return { error: 'All three weights must be more than 0' };
  if (!(raw < tare)) return { error: 'Raw Material Weight must be less than the Tare Weight (the tare includes the dish)' };
  if (dried > tare) return { error: 'After Drying Tare Weight cannot be more than the Tare Weight' };
  if (dried < tare - raw - 1e-9) return { error: `After Drying Tare Weight cannot be less than the empty dish (${r3(tare - raw)} g)` };
  const loss = r3(tare - dried);
  return { error: null, result: { moisture_loss_g: loss, moisture_pct: r2((loss / raw) * 100), empty_dish_g: r3(tare - raw) } };
}
// saved inputs (new or old keys) -> the three standard fields as strings for the form
export function moistureFields(inp) {
  const x = inp || {};
  const str = (v) => (v === undefined || v === null ? '' : String(v));
  if (given(x.tare_g) || given(x.raw_g) || given(x.dried_g)) return { tare_g: str(x.tare_g), raw_g: str(x.raw_g), dried_g: str(x.dried_g) };
  if (given(x.tar_g)) return { tare_g: str(x.tar_g), raw_g: given(x.empty_dish_g) ? String(r3(Number(x.tar_g) - Number(x.empty_dish_g))) : '', dried_g: str(x.moisture_g) };
  return { tare_g: '', raw_g: '', dried_g: '' };
}
