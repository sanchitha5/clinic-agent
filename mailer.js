// Email through any SMTP account (Gmail app password, Brevo, Zoho...). Skipped silently if SMTP is not set.
const { SMTP_HOST, SMTP_PORT = '587', SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
const t = SMTP_HOST ? require('nodemailer').createTransport({ host: SMTP_HOST, port: +SMTP_PORT, secure: +SMTP_PORT === 465, auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined }) : null;
exports.enabled = !!t;
exports.send = async (to, subject, text) => {
  if (!t || !to) return false;
  try { await t.sendMail({ from: MAIL_FROM || SMTP_USER, to, subject, text }); return true; } catch (e) { console.error('Email failed:', e.message); return false; }
};
