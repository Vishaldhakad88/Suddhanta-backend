"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const galaController_1 = require("../controllers/galaController");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const constants_1 = require("../utils/constants");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate, auth_1.enforceLocationScope);
const galaRoles = [
    constants_1.ROLES.SUPER_ADMIN,
    constants_1.ROLES.PLANT_ADMIN,
    constants_1.ROLES.PLANT_STAFF,
    constants_1.ROLES.SHOP_ADMIN,
    constants_1.ROLES.SHOP_STAFF,
];
router.get('/summary', (0, auth_1.authorizeRoles)(...galaRoles), galaController_1.getGalaSummary);
router.get('/transactions', (0, auth_1.authorizeRoles)(...galaRoles), galaController_1.listGalaTransactions);
router.post('/action', (0, auth_1.authorizeRoles)(...galaRoles), (0, validate_1.validateBody)(galaController_1.galaAdjustmentSchema), galaController_1.postGalaAction);
router.get('/expenses', (0, auth_1.authorizeRoles)(...galaRoles), galaController_1.listExpenses);
router.post('/expenses', (0, auth_1.authorizeRoles)(...galaRoles), (0, validate_1.validateBody)(galaController_1.createExpenseSchema), galaController_1.createExpense);
router.post('/expenses/:id/reverse', (0, auth_1.authorizeRoles)(...galaRoles), galaController_1.reverseExpense);
exports.default = router;
