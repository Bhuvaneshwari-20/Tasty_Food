module.exports = (err, req, res, next) => {
  let status = err.status || 500;
  let message = err.message;
  if (err.code === 'ER_DUP_ENTRY') { status = 409; message = 'Duplicate entry: record already exists'; }
  if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') { status = 400; message = 'Operation rejected: stock cannot go negative'; }
  // While developing (NODE_ENV is not 'production') the real reason is shown in the message, so it can be read on screen
  if (status === 500) { console.error(err); message = process.env.NODE_ENV === 'production' ? 'Internal server error' : `Internal server error: ${err.sqlMessage || err.message}`; }
  res.status(status).json({ success: false, message });
};