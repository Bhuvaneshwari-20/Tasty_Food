// Outgoing e-mail (vendor mails of the Purchase module). Settings in aravai-backend/.env:
//   SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (true only for port 465), SMTP_USER, SMTP_PASS, MAIL_FROM
// The transport is built on first use, so the server starts fine without any SMTP settings.
const nodemailer = require('nodemailer');

let tx = null;

const isConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER);

function transport() {
  if (!isConfigured()) throw new Error('Email is not configured (SMTP_* in .env)');
  if (!tx) {
    tx = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      pool: true, maxConnections: 2,
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    });
  }
  return tx;
}

// 3 attempts; a wrong user / password stops at once (retrying cannot help)
async function sendMail({ to, subject, html, text, attachments }) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await transport().sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, html, text });
    } catch (e) {
      lastErr = e;
      if (!isConfigured() || /Invalid login|EAUTH|535/i.test(`${e.code || ''} ${e.message}`)) break;
      tx = null; // drop a broken connection, build a new one next time
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
  throw lastErr;
}

module.exports = { sendMail, isConfigured };
