// Company details printed on invoices, purchase orders, credit notes, delivery challans and vendor e-mails.
// Set them in aravai-backend/.env (all optional):
//   COMPANY_NAME, COMPANY_ADDRESS, COMPANY_GSTIN, COMPANY_STATE, COMPANY_STATE_CODE, COMPANY_PHONE, COMPANY_EMAIL,
//   COMPANY_BANK  (one line, e.g. "SBI · A/c 1234567890 · IFSC SBIN0001234")
const clean = (v) => String(v || '').trim();

function company() {
  const gstin = clean(process.env.COMPANY_GSTIN).toUpperCase();
  return {
    name: clean(process.env.COMPANY_NAME) || 'Aravai Masala',
    address: clean(process.env.COMPANY_ADDRESS),
    gstin,
    state: clean(process.env.COMPANY_STATE),
    state_code: clean(process.env.COMPANY_STATE_CODE) || (gstin.length >= 2 ? gstin.slice(0, 2) : ''),
    phone: clean(process.env.COMPANY_PHONE),
    email: clean(process.env.COMPANY_EMAIL),
    bank: clean(process.env.COMPANY_BANK),
  };
}

module.exports = { company };
