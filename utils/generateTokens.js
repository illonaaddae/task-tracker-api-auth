const jwt = require('jsonwebtoken');
const config = require('../config/env');

const JWT_ALGORITHM = 'HS256';
const TOKEN_TYPES = Object.freeze({ ACCESS: 'access', REFRESH: 'refresh' });

/**
 * Builds the minimal JWT payload — id, role, tokenVersion and token type only.
 * The `type` claim stops a refresh token from being accepted as an access token.
 * No email or other PII in the token.
 */
function buildPayload(user, type) {
  return {
    id: user._id.toString(),
    role: user.role,
    tokenVersion: user.tokenVersion,
    type,
  };
}

function generateAccessToken(user) {
  return jwt.sign(buildPayload(user, TOKEN_TYPES.ACCESS), config.jwt.secret, {
    algorithm: JWT_ALGORITHM,
    expiresIn: config.jwt.expiresIn,
  });
}

function generateRefreshToken(user) {
  return jwt.sign(buildPayload(user, TOKEN_TYPES.REFRESH), config.jwt.refreshSecret, {
    algorithm: JWT_ALGORITHM,
    expiresIn: config.jwt.refreshExpiresIn,
  });
}

function generateTokens(user) {
  return {
    accessToken: generateAccessToken(user),
    refreshToken: generateRefreshToken(user),
  };
}

module.exports = {
  generateTokens,
  generateAccessToken,
  generateRefreshToken,
  JWT_ALGORITHM,
  TOKEN_TYPES,
};
