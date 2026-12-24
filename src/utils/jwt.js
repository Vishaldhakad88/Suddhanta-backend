"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.signAccessToken = signAccessToken;
exports.signRefreshToken = signRefreshToken;
exports.verifyAccessToken = verifyAccessToken;
exports.verifyRefreshToken = verifyRefreshToken;
exports.signTwoFactorToken = signTwoFactorToken;
exports.verifyTwoFactorToken = verifyTwoFactorToken;
exports.hashToken = hashToken;
exports.generateOtp = generateOtp;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const crypto_1 = __importDefault(require("crypto"));
const env_1 = require("../config/env");
function signAccessToken(payload) {
    return jsonwebtoken_1.default.sign(payload, env_1.env.jwtAccessSecret, {
        expiresIn: env_1.env.jwtAccessExpiresIn,
    });
}
function signRefreshToken(payload) {
    return jsonwebtoken_1.default.sign(payload, env_1.env.jwtRefreshSecret, {
        expiresIn: env_1.env.jwtRefreshExpiresIn,
    });
}
function verifyAccessToken(token) {
    return jsonwebtoken_1.default.verify(token, env_1.env.jwtAccessSecret);
}
function verifyRefreshToken(token) {
    return jsonwebtoken_1.default.verify(token, env_1.env.jwtRefreshSecret);
}
function signTwoFactorToken(userId) {
    return jsonwebtoken_1.default.sign({ sub: String(userId), purpose: '2FA_PENDING' }, env_1.env.jwtAccessSecret, { expiresIn: '10m' });
}
function verifyTwoFactorToken(token) {
    const decoded = jsonwebtoken_1.default.verify(token, env_1.env.jwtAccessSecret);
    if (!decoded || decoded.purpose !== '2FA_PENDING' || !decoded.sub) {
        throw new Error('Invalid 2FA token');
    }
    return decoded;
}
function hashToken(token) {
    return crypto_1.default.createHash('sha256').update(token).digest('hex');
}
function generateOtp(length = 6) {
    const min = Math.pow(10, length - 1);
    const max = Math.pow(10, length) - 1;
    return String(crypto_1.default.randomInt(min, max + 1));
}
