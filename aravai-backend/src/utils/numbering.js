const AppError = require('./AppError');

// Financial year = 1 April to 31 March. FY 2026-2027 runs 1 Apr 2026 to 31 Mar 2027.
// year_scope in document_sequences holds the START year (2026).
const fyStart = (d = new Date()) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1); // month 3 = April
const fyLabel = (y) => `${y}-${String(y + 1).slice(-2)}`;

// Automatic numbers: IND-2026-2027-0001, MAT-0001 ... call inside a transaction.
async function nextNumber(conn, seriesCode) {
  const [rows] = await conn.query('SELECT * FROM document_sequences WHERE series_code = ? FOR UPDATE', [seriesCode]);
  if (!rows.length) throw new AppError(`Unknown number series: ${seriesCode}`, 500);
  const s = rows[0];
  const year = fyStart();
  let next = s.last_number + 1;
  if (s.year_scope !== null && s.year_scope !== year) next = 1; // restarts from 0001 every 1 April
  await conn.query('UPDATE document_sequences SET last_number = ?, year_scope = IF(year_scope IS NULL, NULL, ?) WHERE series_code = ?', [next, year, seriesCode]);
  const num = String(next).padStart(s.pad_length, '0');
  return s.year_scope !== null ? `${s.prefix}${fyLabel(year)}-${num}` : `${s.prefix}${num}`;
}
module.exports = { nextNumber, fyStart, fyLabel };