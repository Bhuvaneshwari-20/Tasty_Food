// Creates terms_conditions (Masters > Terms & Conditions) if it is missing.
// Runs at server start-up, safe to run any number of times.
// Put this file in: src/utils/ensureTerms.js
module.exports = async function ensureTerms(pool, log = console) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS terms_conditions (
      id        INT           NOT NULL AUTO_INCREMENT,
      term_text VARCHAR(500)  NOT NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  log.log('Terms & Conditions: terms_conditions table is ready');
};