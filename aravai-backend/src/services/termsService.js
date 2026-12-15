const { pool } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');

const clean = (b) => {
  const t = String(b.term_text ?? '').trim();
  if (!t) throw new AppError('Enter the term', 400);
  if (t.length > 500) throw new AppError('The term is too long (maximum 500 characters)', 400);
  return t;
};

async function list() {
  const [rows] = await pool.query('SELECT id, term_text FROM terms_conditions ORDER BY id');
  return rows;
}
async function create(body, userId, ip) {
  const t = clean(body);
  const [dup] = await pool.query('SELECT id FROM terms_conditions WHERE term_text = ?', [t]);
  if (dup.length) throw new AppError('This term already exists', 409);
  const [r] = await pool.query('INSERT INTO terms_conditions (term_text) VALUES (?)', [t]);
  await audit({ userId, action: 'CREATE', table: 'terms_conditions', recordId: r.insertId, newValues: { term_text: t }, ip });
  return { id: r.insertId, term_text: t };
}
async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'term id');
  const t = clean(body);
  const [[old]] = await pool.query('SELECT id, term_text FROM terms_conditions WHERE id = ?', [id]);
  if (!old) throw new AppError('Term not found', 404);
  const [dup] = await pool.query('SELECT id FROM terms_conditions WHERE term_text = ? AND id <> ?', [t, id]);
  if (dup.length) throw new AppError('This term already exists', 409);
  await pool.query('UPDATE terms_conditions SET term_text = ? WHERE id = ?', [t, id]);
  await audit({ userId, action: 'UPDATE', table: 'terms_conditions', recordId: id, oldValues: old, newValues: { term_text: t }, ip });
  return { id, term_text: t };
}
async function remove(idRaw, userId, ip) {
  const id = v.toId(idRaw, 'term id');
  const [[old]] = await pool.query('SELECT id, term_text FROM terms_conditions WHERE id = ?', [id]);
  if (!old) throw new AppError('Term not found', 404);
  await pool.query('DELETE FROM terms_conditions WHERE id = ?', [id]);
  await audit({ userId, action: 'DELETE', table: 'terms_conditions', recordId: id, oldValues: old, ip });
  return { id };
}
module.exports = { list, create, update, remove };