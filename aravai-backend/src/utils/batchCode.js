// The batch code people see on the packet (J17X7G18) instead of the production number (BAT-2026-27-0006).
// It is packing_details.packing_code: month letter, grinding day, line, shift, packing day. It exists only once a pack size is packed,
// so a batch that is not packed yet keeps its production number. Packed on more than one day / line = more than one code, all are shown.
//   ${codeSql('k.batch_id', 'd.packing_rate_id')} AS batch_no     needs batch_master joined as b
// Both sides are converted to one collation, so older tables with another collation do not raise "Illegal mix of collations".
const same = (x) => `CONVERT(${x} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;
const codeSql = (batchId, rateId) => `COALESCE(${same(`(SELECT GROUP_CONCAT(DISTINCT pc.packing_code ORDER BY pc.packing_code SEPARATOR ', ')
  FROM packing_details pc WHERE pc.batch_id = ${batchId}${rateId ? ` AND pc.packing_rate_id = ${rateId}` : ''} AND pc.status <> 'CANCELLED' AND pc.packing_code <> '')`)}, ${same('b.batch_no')})`;
// one packing entry has exactly one code
const entryCodeSql = `COALESCE(${same("NULLIF(pd.packing_code, '')")}, ${same('b.batch_no')})`;
module.exports = { codeSql, entryCodeSql };
