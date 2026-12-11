"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateBody = validateBody;
exports.validateQuery = validateQuery;
const zod_1 = require("zod");
const apiResponse_1 = require("../utils/apiResponse");
function validateBody(schema) {
    return (req, _res, next) => {
        try {
            req.body = schema.parse(req.body);
            next();
        }
        catch (err) {
            if (err instanceof zod_1.ZodError) {
                return next(new apiResponse_1.AppError('Validation failed', 400, 'VALIDATION_ERROR', err.errors.map((e) => ({ path: e.path.join('.'), message: e.message }))));
            }
            next(err);
        }
    };
}
function validateQuery(schema) {
    return (req, _res, next) => {
        try {
            req.query = schema.parse(req.query);
            next();
        }
        catch (err) {
            if (err instanceof zod_1.ZodError) {
                return next(new apiResponse_1.AppError('Invalid query parameters', 400, 'VALIDATION_ERROR', err.errors.map((e) => ({ path: e.path.join('.'), message: e.message }))));
            }
            next(err);
        }
    };
}
