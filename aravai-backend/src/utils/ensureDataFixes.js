// One-time clean-up of rows written by older code. Safe to run on every start (does nothing when the data is clean).
//  - quotation_details: an older version saved every quotation line twice. For each (quotation, indent item) the line that
//    a PO points to (else the chosen one, else the first one) is kept; the extra copies are deleted. A line used by a PO is never deleted.
//  - lab_test_requirements / lab_test_configs of FINISHED_PRODUCT that point at a product that was deleted.
module.exports = async (pool) => {
  for (const t of ['lab_test_requirements', 'lab_test_configs']) {
    try {
      const [r] = await pool.query(
        `DELETE x FROM ${t} x LEFT JOIN product_master p ON p.id = x.ref_id WHERE x.stage = 'FINISHED_PRODUCT' AND p.id IS NULL`);
      if (r.affectedRows) console.log(`Data fix: removed ${r.affectedRows} ${t} row(s) of deleted products`);
    } catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE') throw e; }
  }
  const [dups] = await pool.query(
    `SELECT quotation_id, indent_detail_id FROM quotation_details GROUP BY quotation_id, indent_detail_id HAVING COUNT(*) > 1`);
  for (const d of dups) {
    const [rows] = await pool.query(
      `SELECT qd.id, qd.is_chosen, (SELECT COUNT(*) FROM purchase_order_details pd WHERE pd.quotation_detail_id = qd.id) AS used
         FROM quotation_details qd WHERE qd.quotation_id = ? AND qd.indent_detail_id = ? ORDER BY qd.id`, [d.quotation_id, d.indent_detail_id]);
    const keep = rows.find((r) => Number(r.used) > 0) || rows.find((r) => Number(r.is_chosen) === 1) || rows[0];
    const drop = rows.filter((r) => r.id !== keep.id && Number(r.used) === 0).map((r) => r.id);
    if (drop.length) {
      await pool.query('DELETE FROM quotation_details WHERE id IN (?)', [drop]);
      console.log(`Data fix: quotation ${d.quotation_id}, indent item ${d.indent_detail_id}: removed duplicate line(s) ${drop.join(', ')}`);
    }
  }
};
