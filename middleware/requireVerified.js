const AppError = require('../utils/AppError');

/**
 * Blocks accounts whose email address has not been verified.
 * Must run after authMiddleware (req.user must exist).
 */
const requireVerified = (req, res, next) => {
  if (!req.user.isVerified) {
    return next(new AppError('Email address not verified. Verify via /auth/verify-email', 403));
  }
  next();
};

module.exports = requireVerified;
