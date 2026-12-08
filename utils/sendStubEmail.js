const config = require('../config/env');

/**
 * Stub mailer: no real mail transport is configured.
 * The message body carries a live credential (verification or reset token),
 * so it is only printed when NODE_ENV is explicitly 'development'. Elsewhere, only the event is logged.
 */
function sendStubEmail({ to, subject, body }) {
  if (config.isDevelopment) {
    console.log(`[MAIL] (stub) To: ${to} | ${subject}\n${body}`);
    return;
  }
  console.log(`[MAIL] (stub) "${subject}" email not sent: no mail transport configured`);
}

module.exports = sendStubEmail;
