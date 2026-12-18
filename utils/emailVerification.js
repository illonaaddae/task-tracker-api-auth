const crypto = require('crypto');
const sendStubEmail = require('./sendStubEmail');

const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 h

/**
 * Generates a plain random token + its SHA-256 hash.
 * Store only the hash; send only the plain token to the user.
 */
function makeToken() {
  const plain = crypto.randomBytes(32).toString('hex');
  const hashed = crypto.createHash('sha256').update(plain).digest('hex');
  return { plain, hashed };
}

/**
 * Marks the user unverified and stores a fresh hashed verification token on
 * the document. The caller must save the document, then pass the returned
 * plain token to sendVerificationEmail.
 */
function issueEmailVerification(user) {
  const { plain, hashed } = makeToken();
  user.isVerified = false;
  // Force the write even if the loaded doc was already unverified, so a
  // concurrent verify-email cannot leave the new address marked verified.
  user.markModified('isVerified');
  user.emailVerificationToken = hashed;
  user.emailVerificationExpires = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS);

  return plain;
}

/**
 * Sends the verification token through the stub mailer, which prints the
 * token only when NODE_ENV is 'development'.
 */
function sendVerificationEmail(user, plain) {
  sendStubEmail({
    to: user.email,
    subject: 'Verify your email',
    body: `POST /auth/verify-email  { "token": "${plain}" }`,
  });
}

module.exports = { makeToken, issueEmailVerification, sendVerificationEmail };
