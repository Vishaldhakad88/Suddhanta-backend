"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApp = createApp;
const compression_1 = __importDefault(require("compression"));
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const cors_1 = __importDefault(require("cors"));
const express_1 = __importDefault(require("express"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const path_1 = __importDefault(require("path"));
const env_1 = require("./config/env");
const errorHandler_1 = require("./middleware/errorHandler");
const sanitize_1 = require("./middleware/sanitize");
const adminRoutes_1 = __importDefault(require("./routes/adminRoutes"));
const authRoutes_1 = __importDefault(require("./routes/authRoutes"));
const catalogRoutes_1 = __importDefault(require("./routes/catalogRoutes"));
const customerRoutes_1 = __importDefault(require("./routes/customerRoutes"));
const eventOrderRoutes_1 = __importDefault(require("./routes/eventOrderRoutes"));
const galaRoutes_1 = __importDefault(require("./routes/galaRoutes"));
const inventoryRoutes_1 = __importDefault(require("./routes/inventoryRoutes"));
const notificationRoutes_1 = __importDefault(require("./routes/notificationRoutes"));
const orderRoutes_1 = __importDefault(require("./routes/orderRoutes"));
const plantRoutes_1 = __importDefault(require("./routes/plantRoutes"));
const posRoutes_1 = __importDefault(require("./routes/posRoutes"));
const pushRoutes_1 = __importDefault(require("./routes/pushRoutes"));
const reportRoutes_1 = __importDefault(require("./routes/reportRoutes"));
function createApp() {
    const app = (0, express_1.default)();
    app.disable('x-powered-by');
    app.use((0, helmet_1.default)({
        crossOriginResourcePolicy: { policy: 'cross-origin' },
        frameguard: { action: 'deny' },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        hsts: env_1.env.nodeEnv === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    }));
    const extraOrigins = String(process.env.CORS_ORIGINS || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
    const allowedOrigins = [
        env_1.env.clientUrl,
        'https://suddhanta.vercel.app',
        'https://suddhanta-frontend.vercel.app',
        'http://localhost:5173',
        'http://localhost:4173',
        ...extraOrigins,
    ].filter(Boolean);
    app.use((0, cors_1.default)({
        origin: (origin, callback) => {
            if (!origin || allowedOrigins.includes(origin)) {
                return callback(null, true);
            }
            return callback(new Error('CORS origin not allowed'));
        },
        credentials: true,
    }));
    app.use((0, compression_1.default)());
    app.use(express_1.default.json({ limit: '5mb' }));
    app.use(express_1.default.urlencoded({ extended: true, limit: '5mb' }));
    app.use((0, cookie_parser_1.default)());
    app.use(sanitize_1.sanitizeRequest);
    if (env_1.env.nodeEnv !== 'test') {
        app.use((0, morgan_1.default)('dev'));
    }
    app.use('/api', (0, express_rate_limit_1.default)({
        windowMs: env_1.env.rateLimitWindowMs,
        max: env_1.env.rateLimitMaxRequests,
        standardHeaders: true,
        legacyHeaders: false,
    }));
    app.use('/uploads', (req, res, next) => {
        const lowerPath = String(req.path || '').toLowerCase();
        if (/\.(html?|svg|js|mjs|cjs|php|exe|sh|bat)$/i.test(lowerPath)) {
            return res.status(403).json({ success: false, message: 'Forbidden file type', code: 'FORBIDDEN' });
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        next();
    }, express_1.default.static(path_1.default.resolve(process.cwd(), 'uploads'), { dotfiles: 'deny', index: false }));
    app.get('/api/health', (_req, res) => {
        res.json({ success: true, service: 'Suddhanta Dairy API', timestamp: new Date().toISOString() });
    });
    app.use('/api/v1/auth', authRoutes_1.default);
    app.use('/api/v1/admin', adminRoutes_1.default);
    app.use('/api/v1/catalog', catalogRoutes_1.default);
    app.use('/api/v1/plant', plantRoutes_1.default);
    app.use('/api/v1/inventory', inventoryRoutes_1.default);
    app.use('/api/v1/pos', posRoutes_1.default);
    app.use('/api/v1/customers', customerRoutes_1.default);
    app.use('/api/v1/gala', galaRoutes_1.default);
    app.use('/api/v1/orders', orderRoutes_1.default);
    app.use('/api/v1/event-orders', eventOrderRoutes_1.default);
    app.use('/api/v1/reports', reportRoutes_1.default);
    app.use('/api/v1/notifications', notificationRoutes_1.default);
    app.use('/api/v1/push', pushRoutes_1.default);
    app.use(errorHandler_1.notFoundHandler);
    app.use(errorHandler_1.errorHandler);
    return app;
}
