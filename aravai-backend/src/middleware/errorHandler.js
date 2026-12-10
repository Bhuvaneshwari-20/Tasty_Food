// Every unexpected error is logged with its MySQL code / message / SQL / file:line (server console only).
// The browser only ever gets "Internal server error" for a 500, so no SQL, table names or credentials leave the server.
const where = (err) => String(err.stack || '').split('\n').slice(1).find((l) => l.includes('src') && !l.includes('node_modules')) || '';

module.exports = (err, req, res, next) => {
  let status = err.status || 500;
  let message = err.message;
  if (err.code === 'ER_DUP_ENTRY') { status = 409; message = 'Duplicate entry: record already exists'; }
  if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') { status = 400; message = 'Operation rejected: stock cannot go negative'; }
  if (status === 500) {
    console.error(`[500] ${req.method} ${req.originalUrl}`);
    console.error(`  message  : ${err.message}`);
    if (err.code) console.error(`  mysql    : ${err.code}${err.errno ? ` (errno ${err.errno})` : ''}${err.sqlState ? ` sqlState ${err.sqlState}` : ''}`);
    if (err.sqlMessage) console.error(`  sql error: ${err.sqlMessage}`);
    if (err.sql && process.env.NODE_ENV !== 'production') console.error(`  sql      : ${String(err.sql).replace(/\s+/g, ' ').slice(0, 600)}`);
    const at = where(err);
    if (at) console.error(`  at       :${at.replace(/^\s*at/, '')}`);
    if (!err.sqlMessage) console.error(err.stack);
    message = 'Internal server error';
  }
  res.status(status).json({ success: false, message });
};
