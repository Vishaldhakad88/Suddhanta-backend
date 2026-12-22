"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.env = void 0;
exports.validateEnv = validateEnv;
exports.isCloudinaryConfigured = isCloudinaryConfigured;
exports.isSmtpConfigured = isSmtpConfigured;
const dotenv_1 = __importDefault(require("dotenv"));
const path_1 = __importDefault(require("path"));
dotenv_1.default.config({ path: path_1.default.resolve(process.cwd(), '.env') });
exports.env = {
    nodeEnv: process.env.NODE_ENV || 'development',
    port: Number(process.env.PORT || 5000),
    clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
    apiBaseUrl: process.env.API_BASE_URL || 'http://localhost:5000/api/v1',
    mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/suddhanta_dairy?replicaSet=rs0',
    jwtAccessSecret: process.env.JWT_ACCESS_SECRET || '',
    jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || '',
    jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '30m',
    jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
    cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',
    smtpHost: process.env.SMTP_HOST || (process.env.SMTP_USER ? 'smtp.gmail.com' : ''),
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpSecure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    smtpFrom: process.env.SMTP_FROM || (process.env.SMTP_USER ? `Suddhanta Dairy <${process.env.SMTP_USER}>` : ''),
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 900000),
    rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS || 1000),
};
function validateEnv() {
    const missing = [];
    if (!exports.env.mongodbUri)
        missing.push('MONGODB_URI');
    if (!exports.env.jwtAccessSecret)
        missing.push('JWT_ACCESS_SECRET');
    if (!exports.env.jwtRefreshSecret)
        missing.push('JWT_REFRESH_SECRET');
    if (missing.length > 0) {
        throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    }
}
function isCloudinaryConfigured() {
    return Boolean(exports.env.cloudinaryCloudName && exports.env.cloudinaryApiKey && exports.env.cloudinaryApiSecret);
}
function isSmtpConfigured() {
    return Boolean(exports.env.smtpHost && exports.env.smtpUser && exports.env.smtpPass);
}
