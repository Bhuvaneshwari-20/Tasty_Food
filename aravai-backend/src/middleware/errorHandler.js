module.exports = (err, req, res, next) => {
  let status = err.status || 500;
  let message = err.message;
  if (err.code === 'ER_DUP_ENTRY') { status = 409; message = 'Duplicate entry: record already exists'; }
  if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED' || err.code === 'ER_CONSTRAINT_FAILED') {
    status = 400;
    message = /json_valid/i.test(err.sqlMessage || '') ? 'Operation rejected: invalid data format' : 'Operation rejected: a value is outside its allowed range (for example stock cannot go negative)';
  }
  if (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_NO_REFERENCED_ROW') { status = 400; message = 'A linked record (material, product, vendor ...) does not exist any more. Reload and try again'; }
  if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') { status = 409; message = 'This record is used in other records and cannot be deleted'; }
  if (err.type === 'entity.parse.failed') { status = 400; message = 'Invalid request data'; }
  // While developing (NODE_ENV is not 'production') the real reason is shown in the message, so it can be read on screen
  if (status === 500) { console.error(err); message = process.env.NODE_ENV === 'production' ? 'Internal server error' : `Internal server error: ${err.sqlMessage || err.message}`; }
  res.status(status).json({ success: false, message });
};