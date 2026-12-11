"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_http_1 = __importDefault(require("node:http"));
const app_1 = require("../app");
const db_1 = require("../config/db");
const env_1 = require("../config/env");
const models_1 = require("../models");
const seed_1 = require("../seed/seed");
let baseUrl = '';
let server;
async function api(method, path, token, body) {
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json());
    return { status: res.status, json };
}
async function loginAs(email, password) {
    const res = await api('POST', '/auth/login', undefined, {
        email,
        password,
    });
    strict_1.default.equal(res.status, 200, `Login failed for ${email}: ${res.json.message}`);
    return res.json.data;
}
async function runAcceptanceTests() {
    (0, env_1.validateEnv)();
    await (0, db_1.connectDatabase)();
    await (0, seed_1.seedDatabase)({ silent: true });
    const app = (0, app_1.createApp)();
    server = node_http_1.default.createServer(app);
    await new Promise((resolve) => {
        server.listen(0, () => resolve());
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
    console.log(`\nRunning Suddhanta Dairy Acceptance Tests (Tests 1-22) against ${baseUrl}...\n`);
    const adminSession = await loginAs('admin@suddhantadairy.com', 'Admin@123');
    const adminToken = adminSession.accessToken;
    // TEST 1: Create one Plant and three Shops
    const plantRes = await api('POST', '/admin/plants', adminToken, {
        name: 'Test Plant Beta',
        code: 'PLT-BETA',
        address: 'MIDC Phase 2',
        city: 'Nashik',
        phone: '9822099001',
        capacityLitresPerDay: 10000,
    });
    strict_1.default.equal(plantRes.status, 201);
    const newPlantId = plantRes.json.data._id;
    const shopIds = [];
    for (let i = 1; i <= 3; i++) {
        const sRes = await api('POST', '/admin/shops', adminToken, {
            name: `Test Shop ${i}`,
            code: `TSHP-0${i}`,
            address: `Market Road ${i}`,
            city: 'Nashik',
            phone: `982209910${i}`,
            linkedPlantId: newPlantId,
            upiId: `testshop${i}@okicici`,
        });
        strict_1.default.equal(sRes.status, 201);
        shopIds.push(sRes.json.data._id);
    }
    console.log('PASS TEST 1: Created 1 Plant and 3 Shops');
    // TEST 2: Create different login accounts for all 3 Shops
    for (let i = 1; i <= 3; i++) {
        const uRes = await api('POST', '/admin/users', adminToken, {
            name: `Test Shop ${i} Admin`,
            email: `testshop${i}@suddhantadairy.com`,
            phone: `980000000${i}`,
            password: 'Password@123',
            role: 'SHOP_ADMIN',
            shopId: shopIds[i - 1],
        });
        strict_1.default.equal(uRes.status, 201);
    }
    const tShop1 = await loginAs('testshop1@suddhantadairy.com', 'Password@123');
    const tShop2 = await loginAs('testshop2@suddhantadairy.com', 'Password@123');
    const tShop3 = await loginAs('testshop3@suddhantadairy.com', 'Password@123');
    strict_1.default.equal(String(tShop1.user.shopId), String(shopIds[0]));
    strict_1.default.equal(String(tShop2.user.shopId), String(shopIds[1]));
    strict_1.default.equal(String(tShop3.user.shopId), String(shopIds[2]));
    console.log('PASS TEST 2: Created and verified independent Shop login accounts');
    // TEST 3: Login into Shop 1 and verify Shop 2 data is inaccessible
    const crossShopInv = await api('GET', `/inventory?shopId=${shopIds[1]}`, tShop1.accessToken);
    strict_1.default.equal(crossShopInv.status, 403);
    const crossShopSales = await api('GET', `/pos/sales?shopId=${shopIds[1]}`, tShop1.accessToken);
    strict_1.default.equal(crossShopSales.status, 403);
    const crossShopGala = await api('GET', `/gala/summary?shopId=${shopIds[1]}`, tShop1.accessToken);
    strict_1.default.equal(crossShopGala.status, 403);
    console.log('PASS TEST 3: Shop 1 strictly blocked from accessing Shop 2 data (403 Forbidden)');
    // TEST 4: Create products and add stock to Plant
    const catsRes = await api('GET', '/catalog/categories');
    const milkCatId = catsRes.json.data[0]._id;
    const prodMilkRes = await api('POST', '/catalog/products', adminToken, {
        name: 'Test Fresh Milk 1L',
        sku: 'TST-MILK-1L',
        categoryId: milkCatId,
        unit: 'Litre',
        purchasePrice: 45,
        defaultSellingPrice: 60,
        taxRate: 0,
        shelfLifeDays: 2,
    });
    strict_1.default.equal(prodMilkRes.status, 201);
    const milkProdId = prodMilkRes.json.data._id;
    const prodPaneerRes = await api('POST', '/catalog/products', adminToken, {
        name: 'Test Malai Paneer 500g',
        sku: 'TST-PAN-500G',
        categoryId: milkCatId,
        unit: 'Packet',
        purchasePrice: 130,
        defaultSellingPrice: 180,
        taxRate: 0,
        shelfLifeDays: 5,
    });
    strict_1.default.equal(prodPaneerRes.status, 201);
    const paneerProdId = prodPaneerRes.json.data._id;
    // Add stock via Production at newPlantId
    const prodRun1 = await api('POST', '/plant/production', adminToken, {
        plantId: newPlantId,
        productId: milkProdId,
        batchNumber: 'BATCH-MILK-01',
        outputQuantity: 100,
        productionCost: 4500,
    });
    strict_1.default.equal(prodRun1.status, 201);
    const prodRun2 = await api('POST', '/plant/production', adminToken, {
        plantId: newPlantId,
        productId: paneerProdId,
        batchNumber: 'BATCH-PAN-01',
        outputQuantity: 50,
        productionCost: 6500,
    });
    strict_1.default.equal(prodRun2.status, 201);
    console.log('PASS TEST 4: Created products and added stock to Plant');
    // TEST 5 & 6: Transfer products from Plant to Shop 1 and verify stock changes
    const dispatchRes = await api('POST', '/inventory/transfers/dispatch', adminToken, {
        fromPlantId: newPlantId,
        toShopId: shopIds[0],
        notes: 'Morning dispatch',
        items: [
            { productId: milkProdId, quantity: 30 },
            { productId: paneerProdId, quantity: 20 },
        ],
    });
    strict_1.default.equal(dispatchRes.status, 201);
    const transferId = dispatchRes.json.data.transfer._id;
    const transferItems = dispatchRes.json.data.items;
    // Verify Plant stock decreased
    const plantInvAfterDispatch = await models_1.Inventory.findOne({
        locationType: 'PLANT',
        plantId: newPlantId,
        productId: milkProdId,
    });
    strict_1.default.equal(plantInvAfterDispatch?.quantityOnHand, 70);
    // Shop 1 receives stock
    const receiveRes = await api('POST', `/inventory/transfers/${transferId}/receive`, tShop1.accessToken, {
        items: transferItems.map((ti) => ({
            transferItemId: ti._id,
            receivedQuantity: ti.sentQuantity,
            damagedQuantity: 0,
            shortageQuantity: 0,
        })),
    });
    strict_1.default.equal(receiveRes.status, 200);
    const shop1MilkInv = await models_1.Inventory.findOne({
        locationType: 'SHOP',
        shopId: shopIds[0],
        productId: milkProdId,
    });
    strict_1.default.equal(shop1MilkInv?.quantityOnHand, 30);
    console.log('PASS TESTS 5 & 6: Plant->Shop transfer decreased Plant stock (100->70) and increased Shop 1 stock (0->30)');
    // Also transfer stock to Shop 2 so Shop 2 can fulfill online orders later
    const dispatch2 = await api('POST', '/inventory/transfers/dispatch', adminToken, {
        fromPlantId: newPlantId,
        toShopId: shopIds[1],
        items: [
            { productId: milkProdId, quantity: 30 },
            { productId: paneerProdId, quantity: 20 },
        ],
    });
    strict_1.default.equal(dispatch2.status, 201);
    await api('POST', `/inventory/transfers/${dispatch2.json.data.transfer._id}/receive`, tShop2.accessToken, {
        items: dispatch2.json.data.items.map((ti) => ({
            transferItemId: ti._id,
            receivedQuantity: ti.sentQuantity,
        })),
    });
    // TEST 7 & 8: Counter Sale of Milk (2L = 120) and Paneer (1 = 180) => Total 300
    const posKey1 = 'pos-idemp-test-001';
    const saleRes = await api('POST', '/pos/sales', tShop1.accessToken, {
        idempotencyKey: posKey1,
        paymentMethod: 'CASH',
        items: [
            { productId: milkProdId, quantity: 2 },
            { productId: paneerProdId, quantity: 1 },
        ],
    });
    strict_1.default.equal(saleRes.status, 201);
    strict_1.default.equal(saleRes.json.data.sale.totalAmount, 300);
    strict_1.default.ok(saleRes.json.data.invoice.invoiceNumber);
    const shop1MilkAfterSale = await models_1.Inventory.findOne({ locationType: 'SHOP', shopId: shopIds[0], productId: milkProdId });
    strict_1.default.equal(shop1MilkAfterSale?.quantityOnHand, 28);
    const shop1CashGala = await models_1.GalaAccount.findOne({ shopId: shopIds[0], accountType: 'CASH_GALA' });
    strict_1.default.equal(shop1CashGala?.currentBalance, 300);
    console.log('PASS TESTS 7 & 8: Counter Sale created invoice, deducted stock (30->28), updated Cash Gala (+300)');
    // TEST 21 (part 1): Duplicate idempotencyKey must NOT create duplicate sale or duplicate Gala entry!
    const dupSaleRes = await api('POST', '/pos/sales', tShop1.accessToken, {
        idempotencyKey: posKey1,
        paymentMethod: 'CASH',
        items: [
            { productId: milkProdId, quantity: 2 },
            { productId: paneerProdId, quantity: 1 },
        ],
    });
    strict_1.default.equal(dupSaleRes.status, 200);
    strict_1.default.equal(dupSaleRes.json.data.duplicatePrevented, true);
    const shop1CashGalaAfterDup = await models_1.GalaAccount.findOne({ shopId: shopIds[0], accountType: 'CASH_GALA' });
    strict_1.default.equal(shop1CashGalaAfterDup?.currentBalance, 300);
    // TEST 9: Create Customer with monthly credit account in Shop 1
    const custRes = await api('POST', '/customers', tShop1.accessToken, {
        name: 'Test Credit Customer',
        phone: '9988776655',
        creditLimit: 5000,
        openingBalance: 0,
    });
    strict_1.default.equal(custRes.status, 201);
    const creditCustId = custRes.json.data._id;
    console.log('PASS TEST 9: Created customer with monthly credit account');
    // TEST 10: Make a credit sale of ₹600 and verify Customer Outstanding (Gala unchanged!)
    const creditSaleRes = await api('POST', '/pos/sales', tShop1.accessToken, {
        customerId: creditCustId,
        paymentMethod: 'CREDIT',
        items: [{ productId: milkProdId, quantity: 10 }],
    });
    strict_1.default.equal(creditSaleRes.status, 201);
    strict_1.default.equal(creditSaleRes.json.data.sale.creditAmount, 600);
    const ledgerAfterCredit = await api('GET', `/customers/${creditCustId}/ledger`, tShop1.accessToken);
    strict_1.default.equal(ledgerAfterCredit.json.data.summary.outstanding, 600);
    const galaAfterCredit = await models_1.GalaAccount.findOne({ shopId: shopIds[0], accountType: 'CASH_GALA' });
    strict_1.default.equal(galaAfterCredit?.currentBalance, 300); // Unchanged!
    console.log('PASS TEST 10: Credit sale increased Customer Outstanding to ₹600 with NO Gala increase');
    // TEST 11: Collect partial payment ₹400 via Cash and verify Ledger (₹200) & Cash Gala (₹700)
    const payRes = await api('POST', `/customers/${creditCustId}/pay`, tShop1.accessToken, {
        idempotencyKey: 'pay-cust-001',
        amount: 400,
        paymentMethod: 'CASH',
        note: 'Partial settlement',
    });
    strict_1.default.equal(payRes.status, 201);
    const ledgerAfterPay = await api('GET', `/customers/${creditCustId}/ledger`, tShop1.accessToken);
    strict_1.default.equal(ledgerAfterPay.json.data.summary.outstanding, 200);
    const galaAfterPay = await models_1.GalaAccount.findOne({ shopId: shopIds[0], accountType: 'CASH_GALA' });
    strict_1.default.equal(galaAfterPay?.currentBalance, 700);
    console.log('PASS TEST 11: Partial payment updated Customer Outstanding (600->200) & Cash Gala (300->700)');
    // TEST 12 & 13: Customer places online COD order -> appears in Unassigned Queue
    const customerSession = await loginAs('customer@suddhantadairy.com', 'Customer@123');
    const custToken = customerSession.accessToken;
    const order1Res = await api('POST', '/orders', custToken, {
        fulfillmentType: 'DELIVERY',
        deliveryAddress: {
            fullName: 'Ananya Verma',
            phone: '9876543210',
            line1: 'Baner Road 12',
            city: 'Pune',
            state: 'Maharashtra',
            pincode: '411045',
        },
        paymentMethod: 'COD',
        items: [
            { productId: milkProdId, quantity: 3 },
            { productId: paneerProdId, quantity: 1 },
        ],
    });
    strict_1.default.equal(order1Res.status, 201);
    const order1Id = order1Res.json.data.order._id;
    strict_1.default.equal(order1Res.json.data.order.assignedShopId, null);
    strict_1.default.equal(order1Res.json.data.order.orderStatus, 'PLACED');
    const unassignedRes = await api('GET', '/orders/admin?unassigned=true', adminToken);
    strict_1.default.ok(unassignedRes.json.data.some((o) => String(o._id) === String(order1Id)));
    console.log('PASS TESTS 12 & 13: Online order placed and present in Super Admin Unassigned Queue');
    // TEST 14 & 15: Admin manually assigns to Shop 2; Shop 2 views it
    const assignRes = await api('POST', `/orders/${order1Id}/assign-shop`, adminToken, {
        shopId: shopIds[1],
    });
    strict_1.default.equal(assignRes.status, 200);
    const shop2Orders = await api('GET', '/orders/shop', tShop2.accessToken);
    strict_1.default.ok(shop2Orders.json.data.some((o) => String(o._id) === String(order1Id)));
    console.log('PASS TESTS 14 & 15: Super Admin assigned order to Shop 2; Shop 2 sees assigned order');
    // TEST 16: Shop 2 accepts order -> verifies inventory reservation
    const acceptRes = await api('POST', `/orders/${order1Id}/respond`, tShop2.accessToken, {
        action: 'ACCEPT',
    });
    strict_1.default.equal(acceptRes.status, 200);
    const deliveryOtp = acceptRes.json.data.deliveryOtp;
    const shop2MilkInvAfterAccept = await models_1.Inventory.findOne({ locationType: 'SHOP', shopId: shopIds[1], productId: milkProdId });
    strict_1.default.equal(shop2MilkInvAfterAccept?.quantityReserved, 3);
    console.log('PASS TEST 16: Shop 2 accepted order and reserved inventory (reserved=3)');
    // TEST 17: Complete COD Home Delivery and verify Cash Gala
    const delBoyRes = await api('POST', '/admin/users', adminToken, {
        name: 'Test Delivery Boy',
        email: 'testdelivery2@suddhantadairy.com',
        phone: '9877766655',
        password: 'Password@123',
        role: 'DELIVERY_BOY',
        shopId: shopIds[1],
    });
    strict_1.default.equal(delBoyRes.status, 201);
    const delBoyId = delBoyRes.json.data.id;
    const delSession = await loginAs('testdelivery2@suddhantadairy.com', 'Password@123');
    const assignDelRes = await api('POST', `/orders/${order1Id}/assign-delivery`, tShop2.accessToken, {
        deliveryBoyId: delBoyId,
    });
    strict_1.default.equal(assignDelRes.status, 200);
    const delAssignmentId = assignDelRes.json.data.deliveryAssignment._id;
    const delivCompleteRes = await api('POST', `/orders/delivery/${delAssignmentId}/status`, delSession.accessToken, {
        status: 'DELIVERED',
        deliveryOtp,
        codAmountCollected: order1Res.json.data.order.totalAmount,
    });
    strict_1.default.equal(delivCompleteRes.status, 200);
    // Shop 2 confirms COD collection
    const confirmCodRes = await api('POST', `/orders/${order1Id}/confirm-cod`, tShop2.accessToken, {});
    strict_1.default.equal(confirmCodRes.status, 200);
    // Test duplicate COD confirmation prevention (TEST 21)
    const dupConfirmCod = await api('POST', `/orders/${order1Id}/confirm-cod`, tShop2.accessToken, {});
    strict_1.default.equal(dupConfirmCod.json.data.duplicatePrevented, true);
    const shop2CashGala = await models_1.GalaAccount.findOne({ shopId: shopIds[1], accountType: 'CASH_GALA' });
    strict_1.default.equal(shop2CashGala?.currentBalance, order1Res.json.data.order.totalAmount);
    const shop2MilkAfterDeliv = await models_1.Inventory.findOne({ locationType: 'SHOP', shopId: shopIds[1], productId: milkProdId });
    strict_1.default.equal(shop2MilkAfterDeliv?.quantityOnHand, 27);
    strict_1.default.equal(shop2MilkAfterDeliv?.quantityReserved, 0);
    console.log('PASS TEST 17: COD Home Delivery completed, stock committed (30->27), Cash Gala updated with zero duplicates');
    // TEST 18: Place a UPI order and verify manual payment verification
    const upiOrderRes = await api('POST', '/orders', custToken, {
        fulfillmentType: 'DELIVERY',
        deliveryAddress: {
            fullName: 'Ananya Verma',
            phone: '9876543210',
            line1: 'Baner Road 12',
            city: 'Pune',
            state: 'Maharashtra',
            pincode: '411045',
        },
        paymentMethod: 'UPI',
        items: [{ productId: milkProdId, quantity: 2 }],
    });
    strict_1.default.equal(upiOrderRes.status, 201);
    const upiOrderId = upiOrderRes.json.data.order._id;
    // Customer submits UTR -> paymentStatus MUST become SUBMITTED, NOT VERIFIED/PAID!
    const proofRes = await api('POST', `/orders/${upiOrderId}/upi-proof`, custToken, {
        utrNumber: 'UTR412345678901',
        submittedAmount: upiOrderRes.json.data.order.totalAmount,
    });
    strict_1.default.equal(proofRes.status, 201);
    strict_1.default.equal(proofRes.json.data.order.paymentStatus, 'SUBMITTED');
    const verificationId = proofRes.json.data.verification._id;
    // Assign to Shop 2 & verify
    await api('POST', `/orders/${upiOrderId}/assign-shop`, adminToken, { shopId: shopIds[1] });
    const verifyRes = await api('POST', `/orders/verifications/${verificationId}/review`, tShop2.accessToken, {
        decision: 'VERIFIED',
        reviewNote: 'Matched in bank statement',
    });
    strict_1.default.equal(verifyRes.status, 200);
    strict_1.default.equal(verifyRes.json.data.order.paymentStatus, 'VERIFIED');
    const shop2OnlineGala = await models_1.GalaAccount.findOne({ shopId: shopIds[1], accountType: 'ONLINE_GALA' });
    strict_1.default.equal(shop2OnlineGala?.currentBalance, upiOrderRes.json.data.order.totalAmount);
    console.log('PASS TEST 18: UPI proof kept pending until manual verification; verification credited Online Gala');
    // TEST 19: Place a Shop Pickup order and verify OTP completion
    const pickupOrderRes = await api('POST', '/orders', custToken, {
        fulfillmentType: 'PICKUP',
        paymentMethod: 'COD',
        items: [{ productId: paneerProdId, quantity: 1 }],
    });
    strict_1.default.equal(pickupOrderRes.status, 201);
    const pickupOrderId = pickupOrderRes.json.data.order._id;
    await api('POST', `/orders/${pickupOrderId}/assign-shop`, adminToken, { shopId: shopIds[1] });
    const acceptPickupRes = await api('POST', `/orders/${pickupOrderId}/respond`, tShop2.accessToken, {
        action: 'ACCEPT',
    });
    const pickupOtp = acceptPickupRes.json.data.pickupOtp;
    strict_1.default.ok(pickupOtp);
    await api('POST', `/orders/${pickupOrderId}/ready-for-pickup`, tShop2.accessToken, {});
    const completePickupRes = await api('POST', `/orders/${pickupOrderId}/complete-pickup`, tShop2.accessToken, {
        pickupOtp,
    });
    strict_1.default.equal(completePickupRes.status, 200);
    strict_1.default.equal(completePickupRes.json.data.orderStatus, 'COMPLETED');
    console.log('PASS TEST 19: Shop Pickup order verified with OTP and marked COMPLETED');
    // TEST 20: Cancel an order and verify stock reservation release
    const cancelOrderRes = await api('POST', '/orders', custToken, {
        fulfillmentType: 'PICKUP',
        paymentMethod: 'COD',
        items: [{ productId: milkProdId, quantity: 5 }],
    });
    const cancelOrderId = cancelOrderRes.json.data.order._id;
    await api('POST', `/orders/${cancelOrderId}/assign-shop`, adminToken, { shopId: shopIds[1] });
    await api('POST', `/orders/${cancelOrderId}/respond`, tShop2.accessToken, { action: 'ACCEPT' });
    const invReservedBeforeCancel = await models_1.Inventory.findOne({ locationType: 'SHOP', shopId: shopIds[1], productId: milkProdId });
    strict_1.default.equal(invReservedBeforeCancel?.quantityReserved, 5);
    const cancelled = await api('POST', `/orders/${cancelOrderId}/cancel`, custToken, { reason: 'Changed mind' });
    strict_1.default.equal(cancelled.status, 200);
    const invReservedAfterCancel = await models_1.Inventory.findOne({ locationType: 'SHOP', shopId: shopIds[1], productId: milkProdId });
    strict_1.default.equal(invReservedAfterCancel?.quantityReserved, 0);
    const releasedCount = await models_1.InventoryReservation.countDocuments({ orderId: cancelOrderId, status: 'RELEASED' });
    strict_1.default.ok(releasedCount >= 1);
    console.log('PASS TEST 20: Order cancellation released reserved inventory (5->0)');
    // TEST 21 (part 2): Verify exact Payment & GalaTransaction integrity
    const dupCodGalaCount = await models_1.GalaTransaction.countDocuments({
        referenceId: order1Id,
        transactionType: 'ORDER_PAYMENT_IN',
    });
    strict_1.default.equal(dupCodGalaCount, 1);
    const dupPosGalaCount = await models_1.GalaTransaction.countDocuments({
        idempotencyKey: `GALA:${posKey1}:CASH`,
    });
    strict_1.default.equal(dupPosGalaCount, 1);
    console.log('PASS TEST 21: Zero duplicate Gala or Payment entries verified');
    // TEST 22: Verify Super Admin combined reports
    const adminDash = await api('GET', '/reports/admin-dashboard', adminToken);
    strict_1.default.equal(adminDash.status, 200);
    strict_1.default.ok(adminDash.json.data.kpis.totalPlants >= 2);
    strict_1.default.ok(adminDash.json.data.kpis.totalShops >= 6);
    strict_1.default.ok(adminDash.json.data.kpis.todaysTotalSales > 0);
    const combinedReport = await api('GET', '/reports/summary', adminToken);
    strict_1.default.equal(combinedReport.status, 200);
    strict_1.default.ok(combinedReport.json.data.salesSummary.totalRevenue > 0);
    const marginReport = await api('GET', '/reports/product-margin', adminToken);
    strict_1.default.equal(marginReport.status, 200);
    strict_1.default.ok(marginReport.json.data.products.length >= 2);
    strict_1.default.ok(marginReport.json.data.summary.totalGrossProfit > 0);
    strict_1.default.ok(marginReport.json.data.summary.highestMarginProduct?.marginPercent > 0);
    console.log('PASS TEST 22: Super Admin combined reports, product margin & real-time KPIs verified');
    console.log('\nALL ACCEPTANCE TESTS (TESTS 1-22) PASSED SUCCESSFULLY!\n');
    await new Promise((resolve) => server.close(() => resolve()));
    await (0, db_1.disconnectDatabase)();
    process.exit(0);
}
runAcceptanceTests().catch(async (err) => {
    console.error('\nACCEPTANCE TEST FAILED:', err);
    if (server)
        server.close();
    await (0, db_1.disconnectDatabase)().catch(() => { });
    process.exit(1);
});
