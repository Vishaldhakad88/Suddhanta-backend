"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const eventOrderController_1 = require("../controllers/eventOrderController");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const constants_1 = require("../utils/constants");

const router = (0, express_1.Router)();
router.use(auth_1.authenticate, auth_1.enforceLocationScope);

const ALLOWED = [
    constants_1.ROLES.SUPER_ADMIN,
    constants_1.ROLES.PLANT_ADMIN,
    constants_1.ROLES.PLANT_STAFF,
    constants_1.ROLES.SHOP_ADMIN,
    constants_1.ROLES.SHOP_STAFF,
];

router.get('/', (0, auth_1.authorizeRoles)(...ALLOWED), eventOrderController_1.listEventOrders);
router.post('/', (0, auth_1.authorizeRoles)(...ALLOWED), (0, validate_1.validateBody)(eventOrderController_1.createEventOrderSchema), eventOrderController_1.createEventOrder);
router.patch('/:id', (0, auth_1.authorizeRoles)(...ALLOWED), (0, validate_1.validateBody)(eventOrderController_1.updateEventOrderSchema), eventOrderController_1.updateEventOrder);
router.patch('/:id/status', (0, auth_1.authorizeRoles)(...ALLOWED), (0, validate_1.validateBody)(eventOrderController_1.eventStatusSchema), eventOrderController_1.updateEventOrderStatus);
router.post('/:id/payments', (0, auth_1.authorizeRoles)(...ALLOWED), (0, validate_1.validateBody)(eventOrderController_1.eventPaymentSchema), eventOrderController_1.recordEventOrderPayment);
router.delete('/:id', (0, auth_1.authorizeRoles)(...ALLOWED), eventOrderController_1.deleteEventOrder);

exports.default = router;
