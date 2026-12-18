"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notFoundHandler = notFoundHandler;
exports.errorHandler = errorHandler;
const apiResponse_1 = require("../utils/apiResponse");
function notFoundHandler(req, res) {
    return res.status(404).json({
        success: false,
        message: `Route not found: ${req.method} ${req.originalUrl}`,
        code: 'NOT_FOUND',
    });
}
function errorHandler(err, _req, res, _next) {
    if (err instanceof apiResponse_1.AppError) {
        return res.status(err.statusCode).json({
            success: false,
            message: err.message,
            code: err.code,
            ...(err.details ? { details: err.details } : {}),
        });
    }
    // Mongoose duplicate key error
    const mongoErr = err;
    if (mongoErr.code === 11000) {
        const fields = mongoErr.keyValue ? Object.keys(mongoErr.keyValue).join(', ') : 'field';
        return res.status(409).json({
            success: false,
            message: `Duplicate entry for ${fields}`,
            code: 'DUPLICATE_ERROR',
        });
    }
    // Mongoose validation error
    if (err.name === 'ValidationError') {
        return res.status(400).json({
            success: false,
            message: err.message,
            code: 'MONGOOSE_VALIDATION_ERROR',
        });
    }
    if (err.name === 'CastError' || err.name === 'BSONError') {
        return res.status(400).json({
            success: false,
            message: 'Invalid identifier format',
            code: 'INVALID_ID',
        });
    }
    if (err.name === 'ZodError') {
        return res.status(400).json({
            success: false,
            message: 'Validation failed',
            code: 'VALIDATION_ERROR',
            details: err.issues || err.errors,
        });
    }
    if (err.name === 'MulterError') {
        const isSize = err.code === 'LIMIT_FILE_SIZE';
        return res.status(isSize ? 413 : 400).json({
            success: false,
            message: isSize ? 'File size exceeds 5MB limit' : err.message || 'File upload error',
            code: err.code || 'UPLOAD_ERROR',
        });
    }
    console.error('Unhandled error:', err);
    return res.status(500).json({
        success: false,
        message: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message || 'Internal server error',
        code: 'INTERNAL_SERVER_ERROR',
    });
}
