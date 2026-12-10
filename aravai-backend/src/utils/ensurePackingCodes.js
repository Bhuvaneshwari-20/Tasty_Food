// Packing board + print codes. Runs once at server start-up, safe to run any number of times. It only ADDS columns.
//   packing_details.sack_weight_kg  weight of the sack / container the packed material was taken from (Packing form)
//   machine_master.print_code       one default print code of a packing machine (used in the packing code)
//   machine_master.print_codes      JSON text { "<pack grams>": "<code>" } = print code per pack size
module.exports = async function ensurePackingCodes(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const addCol = async (table, col, ddl) => {
    const [[{ n }]] = await pool.query(
      'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, table, col]);
    if (!Number(n)) {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
      log.log(`Packing: added ${table}.${col}`);
    }
  };
  await addCol('packing_details', 'sack_weight_kg', 'DECIMAL(10,3) NOT NULL DEFAULT 0');
  await addCol('packing_details', 'cover_wastage_count', 'INT UNSIGNED NOT NULL DEFAULT 0');   // empty covers wasted in the roll run (Packing form / queue)
  await addCol('machine_master', 'print_code', 'VARCHAR(10) NULL');
  await addCol('machine_master', 'print_codes', 'TEXT NULL');
};
