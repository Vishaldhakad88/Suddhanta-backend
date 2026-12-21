"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppError = void 0;
exports.sendSuccess = sendSuccess;
exports.parsePagination = parsePagination;
exports.escapeRegex = escapeRegex;
exports.normalizePhone = normalizePhone;
exports.buildPhoneMatchRegex = buildPhoneMatchRegex;
class AppError extends Error {
    statusCode;
    code;
    details;
    constructor(message, statusCode = 400, code = 'BAD_REQUEST', details) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        Object.setPrototypeOf(this, AppError.prototype);
    }
}
exports.AppError = AppError;
function sendSuccess(res, data, message = 'Success', statusCode = 200, meta) {
    return res.status(statusCode).json({
        success: true,
        message,
        data,
        ...(meta ? { meta } : {}),
    });
}
function parsePagination(query) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;
    return { page, limit, skip };
}
function escapeRegex(value) {
    return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function normalizePhone(raw) {
    const trimmed = String(raw || '').trim();
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 10)
        return digits;
    if (digits.length === 12 && digits.startsWith('91'))
        return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0'))
        return digits.slice(1);
    return trimmed;
}
function buildPhoneMatchRegex(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.length >= 10) {
        const core10 = digits.slice(-10);
        return new RegExp(`^(?:\\+?91|0)?[\\s-]*${core10.split('').join('[\\s-]*')}$`);
    }
    if (digits.length >= 6) {
        return new RegExp(`^[\\s-]*${digits.split('').join('[\\s-]*')}$`);
    }
    return new RegExp(`^${escapeRegex(String(raw || '').trim())}$`, 'i');
}
