// Purchase module: Indent -> Quotation (optional) -> Purchase Order -> GRN -> Vendor Payment.
// Runs once at server start-up and only adds what is missing, so it is safe to run any number of times.
//   indent_master      indent_type (RAW_MATERIAL / MACHINE / OTHER), requester_name, approval_remarks, status PARTIALLY_ORDERED
//   indent_details     machine_id / machine_name / machine_model / machine_ref, remarks
//   quotation_master   delivery_period, payment_terms
//   purchase_order_*   direct PO (quotation_id optional, no longer unique), freight, approval columns,
//                      PO line -> indent line / quotation line links
//   grn_master / grn_details, vendor_payments   (new)
//   document_sequences INDENT / QUOTATION / PO / GRN / VPAY
//   role_permissions   grn / vendor_payment for Purchase Department and Store Incharge (only rows that are missing)
//   quotation_master   emailed_at / email_status / revision / delivery_days,  quotation_revisions (rejection history)
//   purchase_order_*   emailed_at / email_status,   indent_master re_edit_* (re-edit after approval)
module.exports = async function ensurePurchase(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const q = (sql, args) => pool.query(sql, args);
  const one = async (sql, args) => (await q(sql, args))[0][0];
  const hasTable = async (t) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, t])).n) > 0;
  const colType = async (t, c) => {
    const r = await one('SELECT COLUMN_TYPE AS ct, IS_NULLABLE AS nl FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c]);
    return r || null;
  };
  const hasIndex = async (t, i) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?', [db, t, i])).n) > 0;
  const hasFk = async (t, f) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?', [db, t, f])).n) > 0;
  const addCol = async (t, c, def) => {
    if (await colType(t, c)) return;
    await q(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
    log.log(`Purchase: added ${t}.${c}`);
  };
  const ensureEnum = async (t, c, values, def) => {
    const ct = await colType(t, c);
    if (ct && values.every((x) => ct.ct.includes(`'${x}'`))) return;
    await q(`ALTER TABLE ${t} MODIFY COLUMN ${c} ENUM(${values.map((x) => `'${x}'`).join(',')}) NOT NULL DEFAULT '${def}'`);
    log.log(`Purchase: ${t}.${c} now allows ${values.join(', ')}`);
  };

  /* ---------- Audit trail: purchase also logs reject / cancel / close ---------- */
  const act = await colType('audit_logs', 'action');
  if (act && act.ct.startsWith('enum(')) {
    const have = act.ct.slice(5, -1).split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    const need = ['REJECT', 'CANCEL', 'CLOSE'].filter((x) => !have.includes(x));
    if (need.length) {
      const all = [...have, ...need];
      await q(`ALTER TABLE audit_logs MODIFY COLUMN action ENUM(${all.map((x) => `'${x}'`).join(',')}) NOT NULL`);
      log.log(`Purchase: audit_logs.action now allows ${need.join(', ')}`);
    }
  }

  /* ---------- Indent ---------- */
  await addCol('indent_master', 'indent_type', "ENUM('RAW_MATERIAL','MACHINE','OTHER') NOT NULL DEFAULT 'RAW_MATERIAL' AFTER indent_date");
  await addCol('indent_master', 'requester_name', 'VARCHAR(100) NULL AFTER department');
  await addCol('indent_master', 'approval_remarks', 'VARCHAR(255) NULL AFTER approved_at');
  await ensureEnum('indent_master', 'status',
    ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'QUOTATION_RECEIVED', 'PARTIALLY_ORDERED', 'PO_CREATED', 'CLOSED', 'CANCELLED'], 'PENDING');

  await addCol('indent_details', 'machine_id', 'INT UNSIGNED NULL');
  await addCol('indent_details', 'machine_name', 'VARCHAR(150) NULL');
  await addCol('indent_details', 'machine_model', 'VARCHAR(100) NULL');
  await addCol('indent_details', 'machine_ref', 'VARCHAR(100) NULL');
  await addCol('indent_details', 'remarks', 'VARCHAR(255) NULL');
  if (!(await hasFk('indent_details', 'fk_indent_det_machine'))) {
    await q('ALTER TABLE indent_details ADD CONSTRAINT fk_indent_det_machine FOREIGN KEY (machine_id) REFERENCES machine_master (id)');
  }

  /* ---------- Quotation ---------- */
  await addCol('quotation_master', 'delivery_period', 'VARCHAR(100) NULL AFTER valid_until');
  await addCol('quotation_master', 'payment_terms', 'VARCHAR(100) NULL AFTER delivery_period');
  await addCol('quotation_master', 'approval_remarks', 'VARCHAR(255) NULL AFTER approved_at');

  /* ---------- Purchase Order ---------- */
  // Direct PO (no quotation) must be possible, and one quotation may lead to more than one PO.
  // The FK on quotation_id needs an index, so a plain index is added before the unique one is dropped.
  if (!(await hasIndex('purchase_order_master', 'idx_po_quotation'))) await q('ALTER TABLE purchase_order_master ADD KEY idx_po_quotation (quotation_id)');
  if (await hasIndex('purchase_order_master', 'quotation_id')) {
    await q('ALTER TABLE purchase_order_master DROP INDEX quotation_id');
    log.log('Purchase: purchase_order_master.quotation_id is no longer unique');
  }
  const qc = await colType('purchase_order_master', 'quotation_id');
  if (qc && qc.nl === 'NO') {
    await q('ALTER TABLE purchase_order_master MODIFY COLUMN quotation_id INT UNSIGNED NULL');
    log.log('Purchase: purchase_order_master.quotation_id is optional (direct PO)');
  }
  await addCol('purchase_order_master', 'freight_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER additional_charges');
  await addCol('purchase_order_master', 'approved_by', 'INT UNSIGNED NULL');
  await addCol('purchase_order_master', 'approved_at', 'DATETIME NULL');
  await addCol('purchase_order_master', 'approval_remarks', 'VARCHAR(255) NULL');
  await ensureEnum('purchase_order_master', 'status',
    ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CLOSED', 'REJECTED', 'CANCELLED'], 'PENDING_APPROVAL');

  await addCol('purchase_order_details', 'indent_detail_id', 'INT UNSIGNED NULL AFTER po_id');
  await addCol('purchase_order_details', 'quotation_detail_id', 'INT UNSIGNED NULL AFTER indent_detail_id');
  if (!(await hasFk('purchase_order_details', 'fk_po_det_indent_det'))) {
    await q('ALTER TABLE purchase_order_details ADD CONSTRAINT fk_po_det_indent_det FOREIGN KEY (indent_detail_id) REFERENCES indent_details (id)');
  }
  if (!(await hasFk('purchase_order_details', 'fk_po_det_quotation_det'))) {
    await q('ALTER TABLE purchase_order_details ADD CONSTRAINT fk_po_det_quotation_det FOREIGN KEY (quotation_detail_id) REFERENCES quotation_details (id)');
  }

  /* ---------- GRN ---------- */
  if (!(await hasTable('grn_master'))) {
    await q(`
      CREATE TABLE grn_master (
        id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        grn_no        VARCHAR(25)  NOT NULL,
        grn_date      DATE         NOT NULL,
        po_id         INT UNSIGNED NOT NULL,
        vendor_id     INT UNSIGNED NOT NULL,
        invoice_no    VARCHAR(50)  NULL,
        invoice_date  DATE         NULL,
        challan_no    VARCHAR(50)  NULL,
        vehicle_no    VARCHAR(30)  NULL,
        grn_value     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        status        ENUM('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
        remarks       VARCHAR(255) NULL,
        cancel_reason VARCHAR(255) NULL,
        created_by    INT UNSIGNED NOT NULL,
        created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        cancelled_by  INT UNSIGNED NULL,
        cancelled_at  DATETIME NULL,
        UNIQUE KEY uq_grn_no (grn_no),
        KEY idx_grn_po (po_id, status),
        CONSTRAINT fk_grn_po      FOREIGN KEY (po_id)      REFERENCES purchase_order_master (id),
        CONSTRAINT fk_grn_vendor  FOREIGN KEY (vendor_id)  REFERENCES vendors (id),
        CONSTRAINT fk_grn_user    FOREIGN KEY (created_by) REFERENCES users (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Purchase: created grn_master');
  }
  if (!(await hasTable('grn_details'))) {
    await q(`
      CREATE TABLE grn_details (
        id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        grn_id        INT UNSIGNED NOT NULL,
        po_detail_id  INT UNSIGNED NOT NULL,
        material_id   INT UNSIGNED NULL,
        received_qty  DECIMAL(14,3) NOT NULL,
        accepted_qty  DECIMAL(14,3) NOT NULL,
        rejected_qty  DECIMAL(14,3) NOT NULL DEFAULT 0.000,
        unit_cost     DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
        line_value    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        stock_txn_id  BIGINT UNSIGNED NULL,
        remarks       VARCHAR(255) NULL,
        KEY idx_grnd_grn (grn_id),
        KEY idx_grnd_po_det (po_detail_id),
        CONSTRAINT fk_grnd_grn      FOREIGN KEY (grn_id)       REFERENCES grn_master (id),
        CONSTRAINT fk_grnd_po_det   FOREIGN KEY (po_detail_id) REFERENCES purchase_order_details (id),
        CONSTRAINT fk_grnd_material FOREIGN KEY (material_id)  REFERENCES materials (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Purchase: created grn_details');
  }
  // box-wise receipt, and Semiya / Asafoetida lines that went straight into Finished Goods
  await addCol('grn_details', 'box_count', 'INT NULL');
  await addCol('grn_details', 'pcs_per_box', 'DECIMAL(14,3) NULL');
  await addCol('grn_details', 'fg_stock_id', 'INT NULL');
  await addCol('grn_details', 'fg_qty', 'INT NULL');

  /* ---------- Vendor payment ---------- */
  if (!(await hasTable('vendor_payments'))) {
    await q(`
      CREATE TABLE vendor_payments (
        id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        payment_no    VARCHAR(25)  NOT NULL,
        payment_date  DATE         NOT NULL,
        vendor_id     INT UNSIGNED NOT NULL,
        po_id         INT UNSIGNED NOT NULL,
        payment_type  ENUM('ADVANCE','PARTIAL','FINAL') NOT NULL,
        amount        DECIMAL(14,2) NOT NULL,
        payment_mode  ENUM('CASH','BANK_TRANSFER','CHEQUE','UPI','OTHER') NOT NULL,
        paid_from     VARCHAR(100) NULL,
        reference_no  VARCHAR(60)  NULL,
        remarks       VARCHAR(255) NULL,
        status        ENUM('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
        cancel_reason VARCHAR(255) NULL,
        created_by    INT UNSIGNED NOT NULL,
        created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        cancelled_by  INT UNSIGNED NULL,
        cancelled_at  DATETIME NULL,
        UNIQUE KEY uq_vpay_no (payment_no),
        KEY idx_vpay_po (po_id, status),
        KEY idx_vpay_vendor (vendor_id),
        CONSTRAINT fk_vpay_po     FOREIGN KEY (po_id)      REFERENCES purchase_order_master (id),
        CONSTRAINT fk_vpay_vendor FOREIGN KEY (vendor_id)  REFERENCES vendors (id),
        CONSTRAINT fk_vpay_user   FOREIGN KEY (created_by) REFERENCES users (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Purchase: created vendor_payments');
  }

  /* ---------- Vendor e-mail, award, revisions, re-edit (added 2026-12) ---------- */
  // quotation: e-mail to the vendor when it is approved / awarded, revision no (edit & resend after a rejection), delivery days
  await addCol('quotation_master', 'emailed_at', 'DATETIME NULL');
  await addCol('quotation_master', 'email_status', 'VARCHAR(255) NULL');
  await addCol('quotation_master', 'revision', 'SMALLINT UNSIGNED NOT NULL DEFAULT 1');
  await addCol('quotation_master', 'delivery_days', 'SMALLINT UNSIGNED NULL AFTER delivery_period');
  // purchase order sent to the vendor by e-mail
  await addCol('purchase_order_master', 'emailed_at', 'DATETIME NULL');
  await addCol('purchase_order_master', 'email_status', 'VARCHAR(255) NULL');
  // indent re-edit after approval: 0 none, 1 requested, 2 allowed
  await addCol('indent_master', 're_edit_status', 'TINYINT NOT NULL DEFAULT 0');
  await addCol('indent_master', 're_edit_remark', 'VARCHAR(255) NULL');
  await addCol('indent_master', 're_edit_requested_by', 'INT UNSIGNED NULL');
  await addCol('indent_master', 're_edit_requested_at', 'DATETIME NULL');
  await addCol('indent_master', 're_edit_decided_by', 'INT UNSIGNED NULL');
  await addCol('indent_master', 're_edit_decided_at', 'DATETIME NULL');
  // every rejection of a quotation keeps a snapshot of the rejected prices
  if (!(await hasTable('quotation_revisions'))) {
    await q(`
      CREATE TABLE quotation_revisions (
        id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        quotation_id  INT UNSIGNED NOT NULL,
        revision      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
        action        VARCHAR(20)  NOT NULL,
        remarks       VARCHAR(255) NULL,
        snapshot      JSON         NULL,
        decided_by    INT UNSIGNED NULL,
        decided_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_qrev_quotation (quotation_id, revision),
        CONSTRAINT fk_qrev_quotation FOREIGN KEY (quotation_id) REFERENCES quotation_master (id) ON DELETE CASCADE,
        CONSTRAINT fk_qrev_user      FOREIGN KEY (decided_by)   REFERENCES users (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Purchase: created quotation_revisions');
  }



    /* ---------- One quotation = all vendors of an indent (group_no) ---------- */
  await addCol('quotation_master', 'group_no', 'VARCHAR(25) NULL AFTER quotation_no');
  if (!(await hasIndex('quotation_master', 'idx_q_group'))) await q('ALTER TABLE quotation_master ADD KEY idx_q_group (group_no)');
  // old quotations: vendors of the same indent join the first one's number
  await q(`UPDATE quotation_master q JOIN (SELECT indent_id, MIN(quotation_no) AS g FROM quotation_master WHERE status <> 'CANCELLED' GROUP BY indent_id) x
             ON x.indent_id = q.indent_id SET q.group_no = x.g WHERE q.group_no IS NULL AND q.status <> 'CANCELLED'`);
  await q('UPDATE quotation_master SET group_no = quotation_no WHERE group_no IS NULL');  
  /* ---------- Number series ---------- */
  const year = new Date().getFullYear();
  for (const [code, prefix] of [['INDENT', 'IND-'], ['QUOTATION', 'QTN-'], ['PO', 'PO-'], ['GRN', 'GRN-'], ['VPAY', 'PAY-']]) {
    const [r] = await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', [code, prefix, year]);
    if (r.affectedRows) log.log(`Purchase: number series ${code} (${prefix}${year}-0001)`);
  }

  /* ---------- Default permissions for the new screens (existing rows are never changed) ---------- */
  const DEFAULTS = {
    'Purchase Department': { grn: [1, 0, 0, 0, 0], vendor_payment: [1, 1, 1, 0, 0] },
    'Store Incharge': { grn: [1, 1, 1, 0, 0] },
  };
  for (const [role, mods] of Object.entries(DEFAULTS)) {
    const r = await one('SELECT id FROM roles WHERE role_name = ?', [role]);
    if (!r) continue;
    for (const [module, f] of Object.entries(mods)) {
      await q(`INSERT IGNORE INTO role_permissions (role_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES (?,?,?,?,?,?,?)`,
        [r.id, module, ...f]);
    }
  }
};
