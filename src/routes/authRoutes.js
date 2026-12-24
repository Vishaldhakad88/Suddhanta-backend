"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const rateLimit = require("express-rate-limit");
const authController_1 = require("../controllers/authController");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const router = (0, express_1.Router)();
const authStrictLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many authentication attempts, please try again later.', code: 'RATE_LIMITED' },
});
router.post('/register', authStrictLimiter, (0, validate_1.validateBody)(authController_1.registerSchema), authController_1.registerCustomer);
router.post('/login', authStrictLimiter, (0, validate_1.validateBody)(authController_1.loginSchema), authController_1.login);
router.post('/verify-2fa', authStrictLimiter, (0, validate_1.validateBody)(authController_1.verifyTwoFactorSchema), authController_1.verifyTwoFactor);
router.post('/2fa/toggle', auth_1.authenticate, (0, validate_1.validateBody)(authController_1.toggleTwoFactorSchema), authController_1.toggleTwoFactor);
router.post('/refresh', authController_1.refresh);
router.post('/logout', auth_1.optionalAuthenticate, authController_1.logout);
router.get('/me', auth_1.authenticate, authController_1.getMe);
router.post('/switch-location', auth_1.authenticate, (0, validate_1.validateBody)(authController_1.switchLocationSchema), authController_1.switchLocation);
router.post('/exit-location', auth_1.authenticate, authController_1.exitLocation);
router.post('/forgot-password', authStrictLimiter, (0, validate_1.validateBody)(authController_1.forgotPasswordSchema), authController_1.forgotPassword);
router.post('/reset-password', authStrictLimiter, (0, validate_1.validateBody)(authController_1.resetPasswordSchema), authController_1.resetPassword);
router.post('/change-password', auth_1.authenticate, (0, validate_1.validateBody)(authController_1.changePasswordSchema), authController_1.changePassword);
exports.default = router;
