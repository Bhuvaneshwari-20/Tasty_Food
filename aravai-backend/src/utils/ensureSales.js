// Sales module: Customer -> Sales Order -> (stock check) -> Invoice  |  short -> Production Request -> (ingredients short) -> Indent
// plus Customer Receipts and costing for the profit report.
// Runs once at server start-up and only adds what is missing, so it is safe to run any number of times.
//   customers, sales_orders / sales_order_details, production_requests,
//   sales_invoices / sales_invoice_details / sales_invoice_picks, customer_receipts       (new)
//   product_master      gst_percent (default 5), hsn_code
//   materials           avg_cost (moving average purchase cost, excl. GST)
//   material_stock_transactions  unit_cost (cost of each stock movement)
//   finished_goods_stock         batch_id optional (opening stock), unit_cost, remarks
//   finished_goods_transactions  invoice_id
//   customers           customer_type, credit_limit, pan_number
//   sales_credit_notes / _details / _picks   (sales return = GST credit note; picks = packs put back / replacement packs)
//   sales_dispatches / sales_dispatch_details (delivery challan)
//   production_request_batches (several batches per request), production_request_indents (indent lines per short material)
//   finished_goods_transactions  credit_note_id
//   document_sequences  CUSTOMER / SALES_ORDER / PROD_REQ / INVOICE / RECEIPT / CREDIT_NOTE / DISPATCH
//   roles + role_permissions     "Sales Department" role and default rights (only rows that are missing)
module.exports = async function ensureSales(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const q = (sql, args) => pool.query(sql, args);
  const one = async (sql, args) => (await q(sql, args))[0][0];
  const hasTable = async (t) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, t])).n) > 0;
  const col = async (t, c) => (await one('SELECT COLUMN_TYPE AS ct, IS_NULLABLE AS nl FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c])) || null;
  const addCol = async (t, c, def) => {
    if (await col(t, c)) return;
    await q(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
    log.log(`Sales: added ${t}.${c}`);
  };
  const create = async (t, sql) => {
    if (await hasTable(t)) return;
    await q(sql);
    log.log(`Sales: created ${t}`);
  };
  const TAIL = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

  /* ---------- existing tables ---------- */
  await addCol('product_master', 'gst_percent', 'DECIMAL(5,2) NOT NULL DEFAULT 5.00');
  await addCol('product_master', 'hsn_code', 'VARCHAR(10) NULL');
  await addCol('materials', 'avg_cost', 'DECIMAL(14,4) NOT NULL DEFAULT 0.0000');
  await addCol('material_stock_transactions', 'unit_cost', 'DECIMAL(14,4) NULL');
  const fgBatch = await col('finished_goods_stock', 'batch_id');
  if (fgBatch && fgBatch.nl === 'NO') {
    await q('ALTER TABLE finished_goods_stock MODIFY COLUMN batch_id INT UNSIGNED NULL');
    log.log('Sales: finished_goods_stock.batch_id is optional (opening stock)');
  }
  await addCol('finished_goods_stock', 'unit_cost', 'DECIMAL(14,4) NULL');
  await addCol('finished_goods_stock', 'remarks', 'VARCHAR(255) NULL');
  await addCol('finished_goods_transactions', 'invoice_id', 'INT UNSIGNED NULL');

  /* ---------- customers ---------- */
  await create('customers', `
    CREATE TABLE customers (
      id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      customer_code   VARCHAR(20)  NOT NULL,
      customer_name   VARCHAR(150) NOT NULL,
      contact_person  VARCHAR(100) NULL,
      mobile          VARCHAR(15)  NULL,
      email           VARCHAR(100) NULL,
      gstin           VARCHAR(15)  NULL,
      address         VARCHAR(255) NULL,
      city            VARCHAR(80)  NULL,
      state           VARCHAR(80)  NULL,
      pin_code        VARCHAR(10)  NULL,
      tax_type        ENUM('INTRA','INTER') NOT NULL DEFAULT 'INTRA',
      credit_days     SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      opening_balance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      is_active       TINYINT(1) NOT NULL DEFAULT 1,
      remarks         VARCHAR(255) NULL,
      created_by      INT UNSIGNED NOT NULL,
      created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_customer_code (customer_code),
      KEY idx_customer_name (customer_name),
      CONSTRAINT fk_customer_user FOREIGN KEY (created_by) REFERENCES users (id)
    ) ${TAIL}`);

  /* ---------- sales order ---------- */
  await create('sales_orders', `
    CREATE TABLE sales_orders (
      id               INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      order_no         VARCHAR(25)  NOT NULL,
      order_date       DATE         NOT NULL,
      customer_id      INT UNSIGNED NOT NULL,
      customer_ref     VARCHAR(60)  NULL,
      delivery_date    DATE         NULL,
      delivery_address VARCHAR(255) NULL,
      status           ENUM('PENDING','ACCEPTED','PARTIALLY_DELIVERED','DELIVERED','CLOSED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
      sub_total        DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      gst_total        DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_amount     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      remarks          VARCHAR(255) NULL,
      decision_remarks VARCHAR(255) NULL,
      decided_by       INT UNSIGNED NULL,
      decided_at       DATETIME NULL,
      created_by       INT UNSIGNED NOT NULL,
      created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cancel_reason    VARCHAR(255) NULL,
      cancelled_by     INT UNSIGNED NULL,
      cancelled_at     DATETIME NULL,
      UNIQUE KEY uq_so_no (order_no),
      KEY idx_so_customer (customer_id, status),
      KEY idx_so_date (order_date),
      CONSTRAINT fk_so_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
      CONSTRAINT fk_so_user     FOREIGN KEY (created_by)  REFERENCES users (id)
    ) ${TAIL}`);
  await create('sales_order_details', `
    CREATE TABLE sales_order_details (
      id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      order_id        INT UNSIGNED NOT NULL,
      product_id      INT UNSIGNED NOT NULL,
      packing_rate_id INT UNSIGNED NOT NULL,
      quantity        INT UNSIGNED NOT NULL,
      rate            DECIMAL(12,2) NOT NULL,
      disc_percent    DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
      gst_percent     DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
      gross_amount    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      taxable_amount  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      gst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      line_total      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      remarks         VARCHAR(255) NULL,
      KEY idx_sod_order (order_id),
      KEY idx_sod_rate (packing_rate_id),
      CONSTRAINT fk_sod_order   FOREIGN KEY (order_id)        REFERENCES sales_orders (id) ON DELETE CASCADE,
      CONSTRAINT fk_sod_product FOREIGN KEY (product_id)      REFERENCES product_master (id),
      CONSTRAINT fk_sod_rate    FOREIGN KEY (packing_rate_id) REFERENCES product_packing_rates (id)
    ) ${TAIL}`);

  /* ---------- production request (product preparation) ---------- */
  await create('production_requests', `
    CREATE TABLE production_requests (
      id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      request_no      VARCHAR(25)  NOT NULL,
      request_date    DATE         NOT NULL,
      order_id        INT UNSIGNED NULL,
      product_id      INT UNSIGNED NOT NULL,
      planned_kg      DECIMAL(12,3) NOT NULL,
      required_by     DATE         NULL,
      status          ENUM('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
      indent_id       INT UNSIGNED NULL,
      batch_id        INT UNSIGNED NULL,
      remarks         VARCHAR(255) NULL,
      created_by      INT UNSIGNED NOT NULL,
      created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cancel_reason   VARCHAR(255) NULL,
      cancelled_by    INT UNSIGNED NULL,
      cancelled_at    DATETIME NULL,
      UNIQUE KEY uq_prq_no (request_no),
      UNIQUE KEY uq_prq_batch (batch_id),
      KEY idx_prq_order (order_id),
      KEY idx_prq_product (product_id, status),
      CONSTRAINT fk_prq_order   FOREIGN KEY (order_id)   REFERENCES sales_orders (id),
      CONSTRAINT fk_prq_product FOREIGN KEY (product_id) REFERENCES product_master (id),
      CONSTRAINT fk_prq_indent  FOREIGN KEY (indent_id)  REFERENCES indent_master (id),
      CONSTRAINT fk_prq_batch   FOREIGN KEY (batch_id)   REFERENCES batch_master (id),
      CONSTRAINT fk_prq_user    FOREIGN KEY (created_by) REFERENCES users (id)
    ) ${TAIL}`);

  /* ---------- invoice (goods go out of finished goods stock) ---------- */
  await create('sales_invoices', `
    CREATE TABLE sales_invoices (
      id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      invoice_no    VARCHAR(25)  NOT NULL,
      invoice_date  DATE         NOT NULL,
      order_id      INT UNSIGNED NOT NULL,
      customer_id   INT UNSIGNED NOT NULL,
      tax_type      ENUM('INTRA','INTER') NOT NULL DEFAULT 'INTRA',
      sub_total     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      cgst_amount   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      sgst_amount   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      igst_amount   DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      gst_total     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      round_off     DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
      total_amount  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      cost_value    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      due_date      DATE         NULL,
      vehicle_no    VARCHAR(30)  NULL,
      transport     VARCHAR(100) NULL,
      remarks       VARCHAR(255) NULL,
      status        ENUM('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
      cancel_reason VARCHAR(255) NULL,
      created_by    INT UNSIGNED NOT NULL,
      created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cancelled_by  INT UNSIGNED NULL,
      cancelled_at  DATETIME NULL,
      UNIQUE KEY uq_inv_no (invoice_no),
      KEY idx_inv_order (order_id, status),
      KEY idx_inv_customer (customer_id, status),
      KEY idx_inv_date (invoice_date, status),
      CONSTRAINT fk_inv_order    FOREIGN KEY (order_id)    REFERENCES sales_orders (id),
      CONSTRAINT fk_inv_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
      CONSTRAINT fk_inv_user     FOREIGN KEY (created_by)  REFERENCES users (id)
    ) ${TAIL}`);
  await create('sales_invoice_details', `
    CREATE TABLE sales_invoice_details (
      id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      invoice_id      INT UNSIGNED NOT NULL,
      order_detail_id INT UNSIGNED NOT NULL,
      product_id      INT UNSIGNED NOT NULL,
      packing_rate_id INT UNSIGNED NOT NULL,
      quantity        INT UNSIGNED NOT NULL,
      rate            DECIMAL(12,2) NOT NULL,
      disc_percent    DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
      gst_percent     DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
      gross_amount    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      taxable_amount  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      gst_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      line_total      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      unit_cost       DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
      cost_value      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      KEY idx_invd_invoice (invoice_id),
      KEY idx_invd_order_det (order_detail_id),
      CONSTRAINT fk_invd_invoice   FOREIGN KEY (invoice_id)      REFERENCES sales_invoices (id),
      CONSTRAINT fk_invd_order_det FOREIGN KEY (order_detail_id) REFERENCES sales_order_details (id),
      CONSTRAINT fk_invd_rate      FOREIGN KEY (packing_rate_id) REFERENCES product_packing_rates (id)
    ) ${TAIL}`);
  await create('sales_invoice_picks', `
    CREATE TABLE sales_invoice_picks (
      id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      invoice_detail_id INT UNSIGNED NOT NULL,
      fg_stock_id       INT UNSIGNED NOT NULL,
      batch_id          INT UNSIGNED NULL,
      quantity          INT UNSIGNED NOT NULL,
      unit_cost         DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
      KEY idx_pick_detail (invoice_detail_id),
      CONSTRAINT fk_pick_detail FOREIGN KEY (invoice_detail_id) REFERENCES sales_invoice_details (id),
      CONSTRAINT fk_pick_fg     FOREIGN KEY (fg_stock_id)       REFERENCES finished_goods_stock (id)
    ) ${TAIL}`);

  /* ---------- customer receipt (money in) ---------- */
  await create('customer_receipts', `
    CREATE TABLE customer_receipts (
      id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      receipt_no    VARCHAR(25)  NOT NULL,
      receipt_date  DATE         NOT NULL,
      customer_id   INT UNSIGNED NOT NULL,
      invoice_id    INT UNSIGNED NULL,
      amount        DECIMAL(14,2) NOT NULL,
      payment_mode  ENUM('CASH','BANK_TRANSFER','CHEQUE','UPI','OTHER') NOT NULL,
      received_in   VARCHAR(100) NULL,
      reference_no  VARCHAR(60)  NULL,
      remarks       VARCHAR(255) NULL,
      status        ENUM('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
      cancel_reason VARCHAR(255) NULL,
      created_by    INT UNSIGNED NOT NULL,
      created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cancelled_by  INT UNSIGNED NULL,
      cancelled_at  DATETIME NULL,
      UNIQUE KEY uq_rct_no (receipt_no),
      KEY idx_rct_customer (customer_id, status),
      KEY idx_rct_invoice (invoice_id, status),
      KEY idx_rct_date (receipt_date),
      CONSTRAINT fk_rct_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
      CONSTRAINT fk_rct_invoice  FOREIGN KEY (invoice_id)  REFERENCES sales_invoices (id),
      CONSTRAINT fk_rct_user     FOREIGN KEY (created_by)  REFERENCES users (id)
    ) ${TAIL}`);

  /* ---------- customer extras: type, credit limit, PAN ---------- */
  await addCol('customers', 'customer_type', "ENUM('CUSTOMER','AGENCY','WHOLESALE','DISTRIBUTOR','RETAIL') NOT NULL DEFAULT 'CUSTOMER'");
  await addCol('customers', 'credit_limit', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00');
  await addCol('customers', 'pan_number', 'VARCHAR(10) NULL');
  await addCol('finished_goods_transactions', 'credit_note_id', 'INT UNSIGNED NULL');

  /* ---------- sales return = GST credit note against one invoice ---------- */
  await create('sales_credit_notes', `
    CREATE TABLE sales_credit_notes (
      id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      credit_note_no    VARCHAR(25)  NOT NULL,
      cn_date           DATE         NOT NULL,
      invoice_id        INT UNSIGNED NOT NULL,
      customer_id       INT UNSIGNED NOT NULL,
      tax_type          ENUM('INTRA','INTER') NOT NULL DEFAULT 'INTRA',
      resolution        ENUM('REFUND','REPLACEMENT','CREDIT') NOT NULL,
      settlement_status ENUM('PENDING','COMPLETED') NOT NULL DEFAULT 'PENDING',
      settled_at        DATETIME NULL,
      sub_total         DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      cgst_amount       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      sgst_amount       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      igst_amount       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      gst_total         DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      round_off         DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
      total_amount      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      cost_value        DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      remarks           VARCHAR(255) NULL,
      status            ENUM('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
      cancel_reason     VARCHAR(255) NULL,
      created_by        INT UNSIGNED NOT NULL,
      created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cancelled_by      INT UNSIGNED NULL,
      cancelled_at      DATETIME NULL,
      UNIQUE KEY uq_cn_no (credit_note_no),
      KEY idx_cn_invoice (invoice_id, status),
      KEY idx_cn_customer (customer_id, status),
      KEY idx_cn_date (cn_date, status),
      CONSTRAINT fk_cn_invoice  FOREIGN KEY (invoice_id)  REFERENCES sales_invoices (id),
      CONSTRAINT fk_cn_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
      CONSTRAINT fk_cn_user     FOREIGN KEY (created_by)  REFERENCES users (id)
    ) ${TAIL}`);
  await create('sales_credit_note_details', `
    CREATE TABLE sales_credit_note_details (
      id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      credit_note_id    INT UNSIGNED NOT NULL,
      invoice_detail_id INT UNSIGNED NOT NULL,
      product_id        INT UNSIGNED NOT NULL,
      packing_rate_id   INT UNSIGNED NOT NULL,
      quantity          INT UNSIGNED NOT NULL,
      rate              DECIMAL(12,2) NOT NULL,
      disc_percent      DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
      gst_percent       DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
      taxable_amount    DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      gst_amount        DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      line_total        DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      item_condition    ENUM('RESALEABLE','DAMAGED') NOT NULL DEFAULT 'RESALEABLE',
      reason            VARCHAR(150) NOT NULL,
      unit_cost         DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
      cost_value        DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      KEY idx_cnd_cn (credit_note_id),
      KEY idx_cnd_invd (invoice_detail_id),
      CONSTRAINT fk_cnd_cn   FOREIGN KEY (credit_note_id)    REFERENCES sales_credit_notes (id),
      CONSTRAINT fk_cnd_invd FOREIGN KEY (invoice_detail_id) REFERENCES sales_invoice_details (id),
      CONSTRAINT fk_cnd_rate FOREIGN KEY (packing_rate_id)   REFERENCES product_packing_rates (id)
    ) ${TAIL}`);
  await create('sales_credit_note_picks', `
    CREATE TABLE sales_credit_note_picks (
      id                    INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      credit_note_detail_id INT UNSIGNED NOT NULL,
      fg_stock_id           INT UNSIGNED NOT NULL,
      batch_id              INT UNSIGNED NULL,
      quantity              INT UNSIGNED NOT NULL,
      unit_cost             DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
      kind                  ENUM('RESTOCK','REPLACE') NOT NULL,
      KEY idx_cnp_detail (credit_note_detail_id),
      CONSTRAINT fk_cnp_detail FOREIGN KEY (credit_note_detail_id) REFERENCES sales_credit_note_details (id),
      CONSTRAINT fk_cnp_fg     FOREIGN KEY (fg_stock_id)           REFERENCES finished_goods_stock (id)
    ) ${TAIL}`);

  /* ---------- dispatch / delivery challan (what physically left against an invoice) ---------- */
  // packets of a return that had not been dispatched yet: they are back in stock, so they must not be dispatched later
  await addCol('sales_credit_note_details', 'undispatched_qty', 'INT UNSIGNED NOT NULL DEFAULT 0');
  await create('sales_dispatches', `
    CREATE TABLE sales_dispatches (
      id               INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      dispatch_no      VARCHAR(25)  NOT NULL,
      dispatch_date    DATE         NOT NULL,
      invoice_id       INT UNSIGNED NOT NULL,
      customer_id      INT UNSIGNED NOT NULL,
      transport_mode   ENUM('OWN_VEHICLE','TRANSPORT','COURIER','CUSTOMER_PICKUP') NOT NULL DEFAULT 'OWN_VEHICLE',
      vehicle_no       VARCHAR(20)  NULL,
      driver_name      VARCHAR(100) NULL,
      driver_mobile    VARCHAR(15)  NULL,
      lr_no            VARCHAR(50)  NULL,
      delivery_address VARCHAR(500) NULL,
      total_qty        INT UNSIGNED NOT NULL DEFAULT 0,
      status           ENUM('DISPATCHED','DELIVERED','CANCELLED') NOT NULL DEFAULT 'DISPATCHED',
      delivered_at     DATETIME NULL,
      received_by      VARCHAR(100) NULL,
      receipt_id       INT UNSIGNED NULL,
      remarks          VARCHAR(255) NULL,
      cancel_reason    VARCHAR(255) NULL,
      created_by       INT UNSIGNED NOT NULL,
      created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cancelled_by     INT UNSIGNED NULL,
      cancelled_at     DATETIME NULL,
      UNIQUE KEY uq_dc_no (dispatch_no),
      KEY idx_dc_invoice (invoice_id, status),
      KEY idx_dc_customer (customer_id, status),
      KEY idx_dc_date (dispatch_date),
      CONSTRAINT fk_dc_invoice  FOREIGN KEY (invoice_id)  REFERENCES sales_invoices (id),
      CONSTRAINT fk_dc_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
      CONSTRAINT fk_dc_receipt  FOREIGN KEY (receipt_id)  REFERENCES customer_receipts (id),
      CONSTRAINT fk_dc_user     FOREIGN KEY (created_by)  REFERENCES users (id)
    ) ${TAIL}`);
  await create('sales_dispatch_details', `
    CREATE TABLE sales_dispatch_details (
      id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      dispatch_id       INT UNSIGNED NOT NULL,
      invoice_detail_id INT UNSIGNED NOT NULL,
      quantity          INT UNSIGNED NOT NULL,
      KEY idx_dcd_dispatch (dispatch_id),
      KEY idx_dcd_invd (invoice_detail_id),
      CONSTRAINT fk_dcd_dispatch FOREIGN KEY (dispatch_id)       REFERENCES sales_dispatches (id),
      CONSTRAINT fk_dcd_invd     FOREIGN KEY (invoice_detail_id) REFERENCES sales_invoice_details (id)
    ) ${TAIL}`);

  /* ---------- free packets, 4-decimal rates, e-Way Bill and proof of delivery ---------- */
  // is_free = 1: free packets as their own line (an earlier version). New documents keep them on the paid line: free_qty / free_value.
  await addCol('sales_order_details', 'is_free', 'TINYINT(1) NOT NULL DEFAULT 0');
  await addCol('sales_invoice_details', 'is_free', 'TINYINT(1) NOT NULL DEFAULT 0');
  // printed on the invoice: kept as they were on the invoice day, so a reprint never changes
  await addCol('sales_invoice_details', 'mrp', 'DECIMAL(12,2) NULL');
  for (const t of ['sales_order_details', 'sales_invoice_details', 'sales_credit_note_details']) {
    const c = await col(t, 'rate');
    if (c && String(c.ct).toLowerCase() === 'decimal(12,2)') {
      await q(`ALTER TABLE ${t} MODIFY COLUMN rate DECIMAL(12,4) NOT NULL`);
      log.log(`Sales: ${t}.rate keeps 4 decimals`);
    }
  }
  /* bag-wise lines. quantity stays the PAID PACKETS (= bags x pcs_per_bag + loose_pkts); packets that leave stock = quantity + free_qty.
     pcs_per_bag / bag_rate are what they were on that day. Lines written before this have them empty and are priced per packet (rate). */
  for (const t of ['sales_order_details', 'sales_invoice_details', 'sales_credit_note_details']) {
    if (t !== 'sales_credit_note_details') {
      await addCol(t, 'bags', 'INT UNSIGNED NULL');
      await addCol(t, 'loose_pkts', 'INT UNSIGNED NULL');
    }
    await addCol(t, 'free_qty', 'INT UNSIGNED NOT NULL DEFAULT 0');
    await addCol(t, 'free_value', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00');
    await addCol(t, 'pcs_per_bag', 'INT UNSIGNED NULL');
    await addCol(t, 'bag_rate', 'DECIMAL(14,4) NULL');
  }
  // an HSN code has up to 8 digits (09103030); the column was 7 long. Only the length changes, no code is edited.
  const hsnCol = await col('product_packing_rates', 'hsn_code');
  if (!hsnCol) await addCol('product_packing_rates', 'hsn_code', 'VARCHAR(10) NULL');
  else if (/^varchar\([0-7]\)$/i.test(hsnCol.ct)) {
    await q('ALTER TABLE product_packing_rates MODIFY COLUMN hsn_code VARCHAR(10) NULL');
    log.log('Sales: product_packing_rates.hsn_code can hold 8 digits');
  }
  // free pcs rules (Sales Orders > Free pcs rules): for every buy_qty packets, free_qty packets free. No row = no free packets
  await create('free_pcs_rules', `
    CREATE TABLE free_pcs_rules (
      packing_rate_id INT UNSIGNED NOT NULL PRIMARY KEY,
      buy_qty         INT UNSIGNED NOT NULL,
      free_qty        INT UNSIGNED NOT NULL,
      updated_by      INT UNSIGNED NULL,
      updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ${TAIL}`);
  // free packets are given customer-wise: one rule per customer + pack size (free_pcs_rules above is no longer read). No row = no free packets for that customer
  await create('customer_free_rules', `
    CREATE TABLE customer_free_rules (
      customer_id     INT UNSIGNED NOT NULL,
      packing_rate_id INT UNSIGNED NOT NULL,
      buy_qty         INT UNSIGNED NOT NULL,
      free_qty        INT UNSIGNED NOT NULL,
      updated_by      INT UNSIGNED NULL,
      updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (customer_id, packing_rate_id)
    ) ${TAIL}`);
  // offer period: free packets only for orders with an order date from valid_from to valid_to (both empty = always)
  await addCol('customer_free_rules', 'valid_from', 'DATE NULL');
  await addCol('customer_free_rules', 'valid_to', 'DATE NULL');
  await addCol('sales_dispatches', 'eway_no', 'VARCHAR(12) NULL');
  await addCol('sales_dispatches', 'eway_date', 'DATE NULL');
  await addCol('sales_dispatches', 'eway_valid_until', 'DATE NULL');
  await addCol('sales_dispatches', 'eway_file', 'VARCHAR(255) NULL');
  await addCol('sales_dispatches', 'pod_file', 'VARCHAR(255) NULL');
  await addCol('sales_dispatches', 'pod_condition', "ENUM('GOOD','SHORT','DAMAGED','INTERCHANGED') NULL");
  await addCol('sales_dispatches', 'received_qty', 'INT UNSIGNED NULL');
  await addCol('sales_dispatches', 'product_received_at', 'DATETIME NULL');
  await addCol('sales_dispatches', 'product_received_file', 'VARCHAR(255) NULL');

  /* ---------- production request: several batches, and the indents raised per material ---------- */
  if (!(await hasTable('production_request_batches'))) {
    await create('production_request_batches', `
      CREATE TABLE production_request_batches (
        id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        request_id INT UNSIGNED NOT NULL,
        batch_id   INT UNSIGNED NOT NULL,
        planned_kg DECIMAL(12,3) NOT NULL DEFAULT 0.000,
        created_by INT UNSIGNED NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_prb_batch (batch_id),
        KEY idx_prb_request (request_id),
        CONSTRAINT fk_prb_request FOREIGN KEY (request_id) REFERENCES production_requests (id),
        CONSTRAINT fk_prb_batch   FOREIGN KEY (batch_id)   REFERENCES batch_master (id)
      ) ${TAIL}`);
    const [m] = await q(
      `INSERT IGNORE INTO production_request_batches (request_id, batch_id, planned_kg, created_by, created_at)
       SELECT q.id, q.batch_id, COALESCE(b.planned_qty_kg, q.planned_kg), q.created_by, q.created_at
         FROM production_requests q JOIN batch_master b ON b.id = q.batch_id WHERE q.batch_id IS NOT NULL`);
    if (m.affectedRows) log.log(`Sales: ${m.affectedRows} production request batch link(s) moved to production_request_batches`);
  }
  if (!(await hasTable('production_request_indents'))) {
    // indent_detail_id has no foreign key: editing a pending indent re-creates its lines (the link is matched by indent + material)
    await create('production_request_indents', `
      CREATE TABLE production_request_indents (
        id               INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        request_id       INT UNSIGNED NOT NULL,
        indent_id        INT UNSIGNED NOT NULL,
        indent_detail_id INT UNSIGNED NOT NULL,
        material_id      INT UNSIGNED NOT NULL,
        indented_qty     DECIMAL(14,3) NOT NULL DEFAULT 0.000,
        unit             VARCHAR(20)  NULL,
        created_by       INT UNSIGNED NULL,
        created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pri_detail (indent_detail_id),
        KEY idx_pri_request (request_id, material_id),
        KEY idx_pri_indent (indent_id),
        CONSTRAINT fk_pri_request FOREIGN KEY (request_id) REFERENCES production_requests (id),
        CONSTRAINT fk_pri_indent  FOREIGN KEY (indent_id)  REFERENCES indent_master (id)
      ) ${TAIL}`);
    const [m] = await q(
      `INSERT IGNORE INTO production_request_indents (request_id, indent_id, indent_detail_id, material_id, indented_qty, unit, created_by, created_at)
       SELECT q.id, q.indent_id, d.id, d.material_id, d.required_qty, d.material_units, q.created_by, q.created_at
         FROM production_requests q JOIN indent_details d ON d.indent_id = q.indent_id
        WHERE q.indent_id IS NOT NULL AND d.material_id IS NOT NULL`);
    if (m.affectedRows) log.log(`Sales: ${m.affectedRows} production request indent line(s) moved to production_request_indents`);
  }

  /* ---------- number series ---------- */
  const year = new Date().getFullYear();
  const series = [['CUSTOMER', 'CUS-', null], ['SALES_ORDER', 'SO-', year], ['PROD_REQ', 'PRQ-', year], ['INVOICE', 'INV-', year], ['RECEIPT', 'RCT-', year],
    ['CREDIT_NOTE', 'CRN-', year], ['DISPATCH', 'DC-', year]];
  for (const [code, prefix, scope] of series) {
    const [r] = await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', [code, prefix, scope]);
    if (r.affectedRows) log.log(`Sales: number series ${code} (${prefix}${scope ? `${scope}-` : ''}0001)`);
  }

  /* ---------- Sales Department role + default rights (existing rows are never changed) ---------- */
  const [ins] = await q("INSERT INTO roles (role_name, description) SELECT 'Sales Department', 'Customers, sales orders, invoices and receipts' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM roles WHERE role_name = 'Sales Department')");
  if (ins.affectedRows) log.log('Sales: added role Sales Department');
  //                         view create edit delete approve
  const DEFAULTS = {
    'Sales Department': {
      customer: [1, 1, 1, 0, 0], sales_order: [1, 1, 1, 0, 1], sales_invoice: [1, 1, 1, 0, 0], customer_receipt: [1, 1, 1, 0, 0],
      production_request: [1, 1, 0, 0, 0], finished_goods: [1, 0, 0, 0, 0],
      sales_return: [1, 1, 1, 0, 0], sales_dispatch: [1, 1, 1, 0, 0],
    },
    'Production Incharge': { production_request: [1, 1, 1, 0, 0], sales_order: [1, 0, 0, 0, 0] },
    'Purchase Department': { production_request: [1, 0, 0, 0, 0] },
  };
  for (const [role, mods] of Object.entries(DEFAULTS)) {
    const r = await one('SELECT id FROM roles WHERE role_name = ?', [role]);
    if (!r) continue;
    for (const [module, f] of Object.entries(mods)) {
      await q('INSERT IGNORE INTO role_permissions (role_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES (?,?,?,?,?,?,?)', [r.id, module, ...f]);
    }
  }
  /* ---------- batches started from the Batching page: link them to the Product Preparation they were made for ---------- */
  await require('../services/productionRequestService').linkOldBatches(log);
};
