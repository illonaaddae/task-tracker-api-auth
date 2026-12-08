const rateLimit = require('express-rate-limit');

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests, please try again later' },
});

const strictLimiterOptions = {
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many attempts, please try again in a minute' },
};

const strictLimiter = rateLimit(strictLimiterOptions);

// Separate counter so token refreshes do not use up the login/register allowance
const refreshLimiter = rateLimit(strictLimiterOptions);

module.exports = { globalLimiter, strictLimiter, refreshLimiter };
