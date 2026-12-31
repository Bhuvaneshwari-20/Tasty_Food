// Uploaded purchase documents (vendor quotation now, PO send proof later). PDF or image, max 10 MB.
const router = require('express').Router();
const multer = require('multer');
const fs = require('fs/promises');
const path = require('path');
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const { authenticate, authorize } = require('../middleware/auth');
const { authenticateImage } = require('../middleware/weighingAuth');

// noSql finds the document number used in the saved file name
const TYPES = {
  quotation: { noSql: 'SELECT quotation_no AS no FROM quotation_master WHERE id = ?', can: authorize('quotation', 'create') },
  po_proof: { noSql: 'SELECT po_number AS no FROM purchase_order_master WHERE id = ?', can: authorize('purchase_order', 'edit') },
  grn_invoice: { noSql: 'SELECT grn_no AS no FROM grn_master WHERE id = ?', can: authorize('grn', 'create') },
  grn_item: { noSql: 'SELECT g.grn_no AS no FROM grn_details d JOIN grn_master g ON g.id = d.grn_id WHERE d.id = ?', can: authorize('grn', 'create') },
};

// e.g. PO-2026-27-0010_30-12-2026_10-45-12 (India time)
const stampedName = (no) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${String(no).replace(/[^A-Za-z0-9-]/g, '-')}_${p.day}-${p.month}-${p.year}_${p.hour}-${p.minute}-${p.second}`;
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
    const [found] = await pool.query(TYPES[type].noSql, [id]);
    if (!found.length) throw new AppError('Record not found', 404);
    if (type === 'po_proof') {
      const [old] = await pool.query("SELECT id FROM purchase_documents WHERE doc_type = 'po_proof' AND ref_id = ?", [id]);
      if (old.length) throw new AppError('This PO is already sent');
    }
    await fs.mkdir(path.join(ROOT(), type), { recursive: true });
    const base = stampedName(found[0].no);
    let fileName = `${base}.${ext}`;
    // a second file in the same second gets _2, _3 ... instead of replacing the first
    for (let n = 2; ; n += 1) {
      try { await fs.writeFile(path.join(ROOT(), type, fileName), req.file.buffer, { flag: 'wx' }); break; }
      catch (e) { if (e.code !== 'EEXIST') throw e; fileName = `${base}_${n}.${ext}`; }
    }
    const rel = `${type}/${fileName}`;
    const sendVia = ['MAIL', 'WHATSAPP'].includes(req.body.send_via) ? req.body.send_via : null;
    await pool.query(
      'INSERT INTO purchase_documents (doc_type, ref_id, send_via, file_path, original_name, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [type, id, sendVia, rel, fileName, req.user?.id || null]);
    res.status(201).json({ success: true });
  } catch (e) { next(e); }
});

const VIEW = { quotation: authorize('quotation', 'view'), po_proof: authorize('purchase_order', 'view'),
  grn_invoice: authorize('grn', 'view'), grn_item: authorize('grn', 'view') };
const ROOT = () => path.join(process.cwd(), 'uploads', 'purchase-docs');

router.get('/po-pdf/:id', authenticateImage, authorize('purchase_order', 'view'), async (req, res, next) => {
  try {
    const { loadPo } = require('../services/purchaseEmailService');
    const d = await loadPo(Number(req.params.id));
   const both = req.query.copy === 'both';
const [[u]] = await pool.query('SELECT full_name FROM users WHERE id = ?', [d.p.created_by]);
const pdf = await require('../utils/poPdf').purchaseOrderPdf(d, require('../utils/company').company(), both ? ['Office Copy', 'Supplier Copy'] : ['Supplier Copy'], u?.full_name || '');
res.type('pdf').set('Content-Disposition', `${both ? 'inline' : 'attachment'}; filename="${d.p.po_number}.pdf"`).send(pdf);
  } catch (e) { next(e); }
});

// open one file (the ?token= in the link signs the user in, because a new tab sends no header)
router.get('/file/:docId', authenticateImage, async (req, res, next) => {
  try {
    await ready;
    const [rows] = await pool.query('SELECT doc_type, file_path FROM purchase_documents WHERE id = ?', [req.params.docId]);
    const doc = rows[0];
    if (!doc || !VIEW[doc.doc_type] || !/^[a-z_]+\/[A-Za-z0-9_-]+\.(pdf|jpg|png)$/.test(doc.file_path)) throw new AppError('File not found', 404);
    VIEW[doc.doc_type](req, res, (err) => (err ? next(err) : res.sendFile(path.join(ROOT(), doc.file_path), (e) => e && next(new AppError('File not found', 404)))));
  } catch (e) { next(e); }
});

// ids of the POs that are already sent (proof saved). Must stay above '/:type/:id'
router.get('/sent/po', authenticate, authorize('purchase_order', 'view'), async (req, res, next) => {
  try {
    await ready;
    const [rows] = await pool.query("SELECT DISTINCT ref_id FROM purchase_documents WHERE doc_type = 'po_proof'");
    res.json({ success: true, data: rows.map((r) => r.ref_id) });
  } catch (e) { next(e); }
});

// files of one record, newest first
router.get('/:type/:id', authenticate, (req, res, next) => (VIEW[req.params.type] || ((q, r, n) => n(new AppError('Unknown document type', 404))))(req, res, next), async (req, res, next) => {
  try {
    await ready;
    const [rows] = await pool.query('SELECT id, original_name, send_via, created_at FROM purchase_documents WHERE doc_type = ? AND ref_id = ? ORDER BY id DESC', [req.params.type, req.params.id]);
    res.json({ success: true, data: rows });
  } catch (e) { next(e); }
});

module.exports = router;