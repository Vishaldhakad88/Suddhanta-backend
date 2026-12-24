"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeRequest = sanitizeRequest;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValue(value, depth = 0) {
    if (depth > 12 || value === null || value === undefined) {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeValue(item, depth + 1));
    }
    if (typeof value === 'object') {
        const clean = {};
        for (const key of Object.keys(value)) {
            // Strip MongoDB operators ($gt, $ne, $where, etc.), dotted paths, and prototype-pollution keys
            if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
                continue;
            }
            clean[key] = sanitizeValue(value[key], depth + 1);
        }
        return clean;
    }
    return value;
}

function flattenQueryArrays(queryObj) {
    if (!queryObj || typeof queryObj !== 'object')
        return queryObj;
    for (const key of Object.keys(queryObj)) {
        if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
            delete queryObj[key];
            continue;
        }
        const val = queryObj[key];
        // HTTP Parameter Pollution guard: if repeated query param arrives as array of primitives, keep last value
        if (Array.isArray(val) && val.every((x) => typeof x === 'string')) {
            queryObj[key] = val[val.length - 1];
        }
        else if (val && typeof val === 'object') {
            queryObj[key] = sanitizeValue(val);
        }
    }
    return queryObj;
}

function sanitizeRequest(req, _res, next) {
    if (req.body && typeof req.body === 'object') {
        req.body = sanitizeValue(req.body);
    }
    if (req.query && typeof req.query === 'object') {
        flattenQueryArrays(req.query);
    }
    if (req.params && typeof req.params === 'object') {
        for (const key of Object.keys(req.params)) {
            if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
                delete req.params[key];
            }
        }
    }
    next();
}
