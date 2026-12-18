const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { generateTokens, JWT_ALGORITHM, TOKEN_TYPES } = require('../utils/generateTokens');
const {
  makeToken,
  issueEmailVerification,
  sendVerificationEmail,
} = require('../utils/emailVerification');
const config = require('../config/env');
const sendStubEmail = require('../utils/sendStubEmail');

// ── Validation rule sets ────────────────────────────────────────────────────

const registerRules = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters'),
];

const loginRules = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
];

const resetPasswordRules = [
  body('token').notEmpty().withMessage('token is required'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters'),
];

// ── Helpers ─────────────────────────────────────────────────────────────────

function validationGuard(req) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new AppError(errors.array()[0].msg, 400);
  }
}

// ── Controllers ─────────────────────────────────────────────────────────────

const register = [
  ...registerRules,
  asyncHandler(async (req, res) => {
    validationGuard(req);

    const { name, email, password } = req.body;

    const existing = await User.findOne({ email });
    if (existing) throw new AppError('Email already registered', 409);

    const user = new User({ name, email, password });
    const plain = issueEmailVerification(user);
    await user.save();
    sendVerificationEmail(user, plain);

    const tokens = generateTokens(user);

    res.status(201).json({ status: 'success', data: { user, ...tokens } });
  }),
];

const login = [
  ...loginRules,
  asyncHandler(async (req, res) => {
    validationGuard(req);

    const { email, password } = req.body;

    // select:false on password — must request it explicitly
    const user = await User.findOne({ email }).select('+password');

    const valid = user && (await user.comparePassword(password));
    if (!valid) {
      // Log server-side only — safe to record the email in server logs
      console.warn(`[AUTH] Failed login attempt for: ${email}`);
      // Generic client message — never reveal whether email or password was wrong
      throw new AppError('Invalid credentials', 401);
    }

    console.log(`[AUTH] Login: ${user.email} (id: ${user._id})`);

    const tokens = generateTokens(user);

    res.status(200).json({ status: 'success', data: { user, ...tokens } });
  }),
];

const refresh = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) throw new AppError('Refresh token is required', 400);

  let payload;
  try {
    payload = jwt.verify(refreshToken, config.jwt.refreshSecret, { algorithms: [JWT_ALGORITHM] });
  } catch {
    throw new AppError('Invalid or expired refresh token', 401);
  }

  if (payload.type !== TOKEN_TYPES.REFRESH) {
    throw new AppError('Invalid or expired refresh token', 401);
  }

  // Rotate atomically: only the request whose tokenVersion still matches can
  // bump it, so a refresh token can be redeemed at most once, even in parallel.
  // Tokens issued before the last logout no longer match and are rejected.
  // Side effect: the prior access token is also immediately rejected.
  // Callers must use the new access token returned here.
  const user = await User.findOneAndUpdate(
    { _id: payload.id, tokenVersion: payload.tokenVersion },
    { $inc: { tokenVersion: 1 } },
    { returnDocument: 'after' }
  );
  if (!user) throw new AppError('Invalid or expired refresh token', 401);

  res.status(200).json({ status: 'success', data: generateTokens(user) });
});

const logout = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(req.user.id, { $inc: { tokenVersion: 1 } });
  console.log(`[AUTH] Logout: user ${req.user.id}`);
  res.status(200).json({ status: 'success', data: null });
});

// POST /auth/forgot-password
const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) throw new AppError('Email is required', 400);

  const user = await User.findOne({ email: email.toLowerCase().trim() });

  // Always respond success — never confirm whether the email exists
  if (!user) {
    return res.status(200).json({
      status: 'success',
      data: { message: 'If that email is registered you will receive a reset link' },
    });
  }

  const { plain, hashed } = makeToken();

  user.passwordResetToken = hashed;
  user.passwordResetExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 min
  await user.save({ validateModifiedOnly: true });

  sendStubEmail({
    to: user.email,
    subject: 'Reset your password',
    body: `POST /auth/reset-password  { "token": "${plain}", "password": "<new>" }`,
  });

  res.status(200).json({
    status: 'success',
    data: { message: 'If that email is registered you will receive a reset link' },
  });
});

// POST /auth/reset-password
const resetPassword = [
  ...resetPasswordRules,
  asyncHandler(async (req, res) => {
    validationGuard(req);

    const { token, password } = req.body;
    const hashed = crypto.createHash('sha256').update(token).digest('hex');

  const user = await User.findOne({
    passwordResetToken: hashed,
    passwordResetExpires: { $gt: Date.now() },
  }).select('+password');

    if (!user) throw new AppError('Invalid or expired reset token', 400);

    user.password = password;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    // Invalidate all existing sessions — forces re-login after reset
    user.tokenVersion += 1;
    await user.save();

    res.status(200).json({ status: 'success', data: { message: 'Password reset successful' } });
  }),
];

// POST /auth/verify-email
const verifyEmail = asyncHandler(async (req, res) => {
  const { token } = req.body;
  if (!token) throw new AppError('token is required', 400);

  const hashed = crypto.createHash('sha256').update(token).digest('hex');

  // Atomic: if the token was replaced (e.g. by an email change) since it was
  // issued, the filter no longer matches and the account stays unverified.
  const user = await User.findOneAndUpdate(
    {
      emailVerificationToken: hashed,
      emailVerificationExpires: { $gt: Date.now() },
    },
    {
      $set: { isVerified: true },
      $unset: { emailVerificationToken: '', emailVerificationExpires: '' },
    }
  );

  if (!user) throw new AppError('Invalid or expired verification token', 400);

  res.status(200).json({ status: 'success', data: { message: 'Email verified successfully' } });
});

// POST /auth/resend-verification
const resendVerification = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) throw new AppError('User not found', 404);
  if (user.isVerified) throw new AppError('Email address is already verified', 400);

  const plain = issueEmailVerification(user);
  await user.save({ validateModifiedOnly: true });
  sendVerificationEmail(user, plain);

  res.status(200).json({ status: 'success', data: { message: 'Verification email sent' } });
});

module.exports = {
  register,
  login,
  refresh,
  logout,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerification,
};
