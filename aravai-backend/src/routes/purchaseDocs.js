// Uploaded purchase documents (vendor quotation now, PO send proof later). PDF or image, max 10 MB.
const router = require('express').Router();
const multer = require('multer');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const { authenticate, authorize } = require('../middleware/auth');
const { authenticateImage } = require('../middleware/weighingAuth');

const TYPES = {
  quotation: { table: 'quotation_master', can: authorize('quotation', 'create') },
  po_proof: { table: 'purchase_order_master', can: authorize('purchase_order', 'edit') },
    grn_invoice: { table: 'grn_master', can: authorize('grn', 'create') },
  grn_item: { table: 'grn_details', can: authorize('grn', 'create') },
};

const ready = pool.query(`CREATE TABLE IF NOT EXISTS purchase_documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  doc_type VARCHAR(20) NOT NULL,
  ref_id INT NOT NULL,
  send_via VARCHAR(10) NULL,
  file_path VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NULL,
  created_by INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ref (doc_type, ref_id))`);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const takeFile = (req, res, next) => upload.single('file')(req, res, (err) => {
  if (!err) return next();
  next(new AppError(err.code === 'LIMIT_FILE_SIZE' ? 'The file is too large (max 10 MB)' : 'Could not read the uploaded file'));
});

// checked from the file's own first bytes, not from its name
const extOf = (b) => {
  if (b.subarray(0, 4).toString() === '%PDF') return 'pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 4).toString('hex') === '89504e47') return 'png';
  return null;
};

const typeOf = (req, res, next) => {
  const t = TYPES[req.params.type];
  if (!t) return next(new AppError('Unknown document type', 404));
  return t.can(req, res, next);
};

router.post('/:type/:id', authenticate, typeOf, takeFile, async (req, res, next) => {
  try {
    await ready;
    const { type, id } = req.params;
    const ext = req.file && extOf(req.file.buffer);
    if (!ext) throw new AppError('Upload a PDF, JPG or PNG file');
    const [found] = await pool.query(`SELECT id FROM ${TYPES[type].table} WHERE id = ?`, [id]);
    if (!found.length) throw new AppError('Record not found', 404);
    const rel = `${type}/${crypto.randomUUID()}.${ext}`;
    const abs = path.join(process.cwd(), 'uploads', 'purchase-docs', rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, req.file.buffer, { flag: 'wx' });
    const sendVia = ['MAIL', 'WHATSAPP'].includes(req.body.send_via) ? req.body.send_via : null;
    await pool.query(
      'INSERT INTO purchase_documents (doc_type, ref_id, send_via, file_path, original_name, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [type, id, sendVia, rel, String(req.file.originalname || '').slice(0, 255), req.user?.id || null]);
    res.status(201).json({ success: true });
  } catch (e) { next(e); }
});

const VIEW = {  grn_invoice: authorize('grn', 'view'), grn_item: authorize('grn', 'view'), quotation: authorize('quotation', 'view'), po_proof: authorize('purchase_order', 'view') };
const ROOT = () => path.join(process.cwd(), 'uploads', 'purchase-docs');

// open one file (the ?token= in the link signs the user in, because a new tab sends no header)
router.get('/file/:docId', authenticateImage, async (req, res, next) => {
  try {
    await ready;
    const [rows] = await pool.query('SELECT doc_type, file_path FROM purchase_documents WHERE id = ?', [req.params.docId]);
    const doc = rows[0];
    if (!doc || !VIEW[doc.doc_type] || !/^[a-z_]+\/[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(doc.file_path)) throw new AppError('File not found', 404);
    VIEW[doc.doc_type](req, res, (err) => (err ? next(err) : res.sendFile(path.join(ROOT(), doc.file_path), (e) => e && next(new AppError('File not found', 404)))));
  } catch (e) { next(e); }
});

// files of one quotation / PO, newest first
router.get('/:type/:id', authenticate, (req, res, next) => (VIEW[req.params.type] || ((q, r, n) => n(new AppError('Unknown document type', 404))))(req, res, next), async (req, res, next) => {
  try {
    await ready;
    const [rows] = await pool.query('SELECT id, original_name, send_via, created_at FROM purchase_documents WHERE doc_type = ? AND ref_id = ? ORDER BY id DESC', [req.params.type, req.params.id]);
    res.json({ success: true, data: rows });
  } catch (e) { next(e); }
});

module.exports = router;