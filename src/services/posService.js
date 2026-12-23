"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCounterSale = createCounterSale;
exports.cancelOrReturnSale = cancelOrReturnSale;
const mongoose_1 = __importDefault(require("mongoose"));
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
const auditService_1 = require("./auditService");
const customerLedgerService_1 = require("./customerLedgerService");
const galaService_1 = require("./galaService");
const inventoryService_1 = require("./inventoryService");
const invoiceNumberService_1 = require("./invoiceNumberService");
async function createCounterSale(input) {
    if (!input.items || input.items.length === 0) {
        throw new apiResponse_1.AppError('At least one product item is required', 400, 'EMPTY_CART');
    }
    const isPlant = input.locationType === 'PLANT' || (!input.shopId && Boolean(input.plantId));
    const locType = isPlant ? 'PLANT' : 'SHOP';
    const locShopId = isPlant ? null : input.shopId;
    const locPlantId = isPlant ? input.plantId : null;
    const resolvedIdempKey = input.idempotencyKey
        ? (isPlant && !String(input.idempotencyKey).startsWith('PLANT:') ? `PLANT:${locPlantId}:${input.idempotencyKey}` : input.idempotencyKey)
        : (isPlant ? `PLANT:${locPlantId}:AUTO:${Date.now()}-${Math.random().toString(36).slice(2, 8)}` : undefined);
    return (0, transaction_1.runInTransaction)(async (session) => {
        if (resolvedIdempKey) {
            const existing = await models_1.Sale.findOne({
                ...(isPlant ? { plantId: locPlantId } : { shopId: locShopId }),
                idempotencyKey: resolvedIdempKey,
            }).session(session || null);
            if (existing) {
                const items = await models_1.SaleItem.find({ saleId: existing._id }).session(session || null);
                const invoice = await models_1.Invoice.findOne({ saleId: existing._id }).session(session || null);
                return { sale: existing, items, invoice, duplicatePrevented: true };
            }
        }
        if (isPlant) {
            const plant = await models_1.Plant.findOne({ _id: locPlantId, organizationId: input.organizationId, isActive: true, isDeleted: false }).session(session || null);
            if (!plant) {
                throw new apiResponse_1.AppError('Plant not found or inactive', 404, 'PLANT_NOT_FOUND');
            }
        }
        else {
            const shop = await models_1.Shop.findOne({ _id: locShopId, organizationId: input.organizationId, isActive: true, isDeleted: false }).session(session || null);
            if (!shop) {
                throw new apiResponse_1.AppError('Shop not found or inactive', 404, 'SHOP_NOT_FOUND');
            }
        }
        const settings = await models_1.BusinessSettings.findOne({ organizationId: input.organizationId }).session(session || null);
        const taxEnabled = settings?.taxEnabled ?? true;
        let customerName = String(input.customerName || '').trim() || 'Walk-in Customer';
        let customerPhone = String(input.customerPhone || '').trim();
        let customerDoc = null;
        if (input.customerId) {
            customerDoc = await models_1.Customer.findOne({
                _id: input.customerId,
                organizationId: input.organizationId,
                isActive: { $ne: false },
                $or: isPlant
                    ? [
                        { 'plantAccounts.plantId': locPlantId },
                        { createdByPlantId: locPlantId },
                        { userId: { $ne: null } },
                    ]
                    : [
                        { 'shopAccounts.shopId': locShopId },
                        { createdByShopId: locShopId },
                        { userId: { $ne: null } },
                    ],
            }).session(session || null);
            if (!customerDoc) {
                throw new apiResponse_1.AppError(`Selected customer not found for this ${isPlant ? 'plant' : 'shop'}`, 404, 'CUSTOMER_NOT_FOUND');
            }
            customerName = customerDoc.name;
            customerPhone = customerDoc.phone;
        }
        else if (customerPhone) {
            const cleanDigits = (0, apiResponse_1.normalizePhone)(customerPhone);
            if (cleanDigits.length >= 10) {
                const phoneRx = (0, apiResponse_1.buildPhoneMatchRegex)(customerPhone);
                customerDoc = await models_1.Customer.findOne({
                    organizationId: input.organizationId,
                    phone: phoneRx,
                    isActive: { $ne: false },
                }).session(session || null);
                if (customerDoc) {
                    const hasLocAccount = isPlant
                        ? (customerDoc.plantAccounts || []).some((a) => String(a.plantId) === String(locPlantId))
                        : (customerDoc.shopAccounts || []).some((a) => String(a.shopId) === String(locShopId));
                    if (!hasLocAccount) {
                        if (isPlant) {
                            customerDoc.plantAccounts.push({
                                plantId: locPlantId,
                                openingBalance: 0,
                                currentOutstanding: 0,
                                creditLimit: 5000,
                            });
                        }
                        else {
                            customerDoc.shopAccounts.push({
                                shopId: locShopId,
                                openingBalance: 0,
                                currentOutstanding: 0,
                                creditLimit: 5000,
                            });
                        }
                        await customerDoc.save(session ? { session } : undefined);
                    }
                    customerName = customerDoc.name;
                    customerPhone = customerDoc.phone;
                }
                else {
                    const normalizedPhone = cleanDigits.slice(-10);
                    const finalName = String(input.customerName || '').trim() || `Customer ${normalizedPhone.slice(-4)}`;
                    const [created] = await models_1.Customer.create([
                        {
                            organizationId: input.organizationId,
                            createdByShopId: isPlant ? null : locShopId,
                            createdByPlantId: isPlant ? locPlantId : null,
                            name: finalName,
                            phone: normalizedPhone,
                            shopAccounts: isPlant
                                ? []
                                : [{ shopId: locShopId, openingBalance: 0, currentOutstanding: 0, creditLimit: 5000 }],
                            plantAccounts: isPlant
                                ? [{ plantId: locPlantId, openingBalance: 0, currentOutstanding: 0, creditLimit: 5000 }]
                                : [],
                            isActive: true,
                            createdBy: input.userId || null,
                        },
                    ], session ? { session } : undefined);
                    customerDoc = created;
                    customerName = created.name;
                    customerPhone = created.phone;
                }
            }
        }
        let subtotal = 0;
        let totalItemDiscount = 0;
        let totalTax = 0;
        const preparedItems = [];
        const saleObjectId = new mongoose_1.default.Types.ObjectId();
        for (const line of input.items) {
            const product = await models_1.Product.findOne({
                _id: line.productId,
                organizationId: input.organizationId,
                isDeleted: false,
            }).session(session || null);
            if (!product) {
                throw new apiResponse_1.AppError(`Product not found: ${line.productId}`, 404, 'PRODUCT_NOT_FOUND');
            }
            const unitPrice = isPlant ? product.defaultSellingPrice : (0, models_1.resolveProductPriceForShop)(product, locShopId);
            const lineGross = Number((unitPrice * line.quantity).toFixed(2));
            const lineDiscount = Math.min(lineGross, Number((line.discountAmount || 0).toFixed(2)));
            const taxable = lineGross - lineDiscount;
            const taxRate = taxEnabled ? product.taxRate || 0 : 0;
            const taxAmount = Number(((taxable * taxRate) / 100).toFixed(2));
            const lineTotal = Number((taxable + taxAmount).toFixed(2));
            subtotal += lineGross;
            totalItemDiscount += lineDiscount;
            totalTax += taxAmount;
            const allocations = await (0, inventoryService_1.deductStockFEFO)({
                organizationId: input.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                productId: String(product._id),
                quantity: line.quantity,
                movementType: 'SALE',
                referenceType: 'SALE',
                referenceId: String(saleObjectId),
                reason: `${isPlant ? 'Plant' : 'POS'} Counter Sale`,
                createdBy: input.userId,
            }, session);
            // Record one SaleItem per batch allocation for accurate batch traceability
            for (const alloc of allocations) {
                const ratio = alloc.quantity / line.quantity;
                preparedItems.push({
                    productId: product._id,
                    productName: product.name,
                    unit: product.unit,
                    batchNumber: alloc.batchNumber,
                    quantity: alloc.quantity,
                    unitPrice,
                    discountAmount: Number((lineDiscount * ratio).toFixed(2)),
                    taxRate,
                    taxAmount: Number((taxAmount * ratio).toFixed(2)),
                    totalAmount: Number((lineTotal * ratio).toFixed(2)),
                });
            }
        }
        const preBillTaxable = Number((subtotal - totalItemDiscount).toFixed(2));
        const billDiscount = Math.min(preBillTaxable, Number((input.discountAmount || 0).toFixed(2)));
        const taxScale = preBillTaxable > 0 && billDiscount > 0 ? Math.max(0, (preBillTaxable - billDiscount) / preBillTaxable) : 1;
        const adjustedTotalTax = Number((totalTax * taxScale).toFixed(2));
        if (billDiscount > 0 && preBillTaxable > 0) {
            for (const pItem of preparedItems) {
                const itemNetBeforeBillDisc = pItem.totalAmount - pItem.taxAmount;
                const itemShare = itemNetBeforeBillDisc / preBillTaxable;
                const itemBillDisc = Number((billDiscount * itemShare).toFixed(2));
                pItem.discountAmount = Number((pItem.discountAmount + itemBillDisc).toFixed(2));
                pItem.taxAmount = Number((pItem.taxAmount * taxScale).toFixed(2));
                pItem.totalAmount = Math.max(0, Number((itemNetBeforeBillDisc - itemBillDisc + pItem.taxAmount).toFixed(2)));
            }
        }
        totalTax = adjustedTotalTax;
        const totalDiscount = Number((totalItemDiscount + billDiscount).toFixed(2));
        const totalAmount = Math.max(0, Number((subtotal - totalDiscount + totalTax).toFixed(2)));
        let cashPaid = 0;
        let onlinePaid = 0;
        let creditAmount = 0;
        if (input.paymentMethod === 'CASH') {
            cashPaid = totalAmount;
        }
        else if (input.paymentMethod === 'UPI') {
            onlinePaid = totalAmount;
        }
        else if (input.paymentMethod === 'CREDIT') {
            if (!customerDoc) {
                throw new apiResponse_1.AppError('Credit sale requires selecting a registered customer', 400, 'CUSTOMER_REQUIRED_FOR_CREDIT');
            }
            creditAmount = totalAmount;
        }
        else if (input.paymentMethod === 'SPLIT') {
            cashPaid = Number((input.cashPaidAmount || 0).toFixed(2));
            onlinePaid = Number((input.onlinePaidAmount || 0).toFixed(2));
            const totalPaid = Number((cashPaid + onlinePaid).toFixed(2));
            if (totalPaid > totalAmount) {
                throw new apiResponse_1.AppError('Paid amount cannot exceed invoice total', 400, 'INVALID_SPLIT_AMOUNT');
            }
            creditAmount = Math.max(0, Number((totalAmount - totalPaid).toFixed(2)));
            if (creditAmount > 0 && !customerDoc) {
                throw new apiResponse_1.AppError('Unpaid balance requires a registered customer account for credit', 400, 'CUSTOMER_REQUIRED_FOR_CREDIT');
            }
        }
        let ledgerNoteSuffix = 'Credit purchase';
        if (creditAmount > 0 && customerDoc) {
            const locAcc = isPlant
                ? customerDoc.plantAccounts?.find((a) => String(a.plantId) === String(locPlantId))
                : customerDoc.shopAccounts?.find((a) => String(a.shopId) === String(locShopId));
            const prevOutstanding = Number((locAcc?.currentOutstanding || 0).toFixed(2));
            const nextOutstanding = Number((prevOutstanding + creditAmount).toFixed(2));
            const creditLimit = locAcc?.creditLimit ?? 5000;
            if (nextOutstanding > 0 && nextOutstanding > creditLimit + 0.01) {
                throw new apiResponse_1.AppError(`Credit limit (₹${creditLimit}) exceeded. Current + New Credit = ₹${nextOutstanding}`, 400, 'CREDIT_LIMIT_EXCEEDED');
            }
            if (prevOutstanding < 0 && nextOutstanding <= 0) {
                ledgerNoteSuffix = 'Advance / Pre-paid deduction';
            }
            else if (prevOutstanding < 0 && nextOutstanding > 0) {
                ledgerNoteSuffix = 'Advance used + Credit';
            }
        }
        const paidAmount = Number((cashPaid + onlinePaid).toFixed(2));
        const invoiceNumber = await (0, invoiceNumberService_1.generateNextInvoiceNumber)(input.organizationId, session);
        const [sale] = await models_1.Sale.create([
            {
                _id: saleObjectId,
                organizationId: input.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                invoiceNumber,
                idempotencyKey: resolvedIdempKey,
                customerId: customerDoc ? customerDoc._id : null,
                customerName,
                customerPhone,
                saleType: 'COUNTER',
                subtotal: Number(subtotal.toFixed(2)),
                discountAmount: totalDiscount,
                taxAmount: Number(totalTax.toFixed(2)),
                totalAmount,
                paidAmount,
                cashPaidAmount: cashPaid,
                onlinePaidAmount: onlinePaid,
                creditAmount,
                paymentMethod: input.paymentMethod,
                status: 'COMPLETED',
                createdBy: input.userId,
            },
        ], session ? { session } : undefined);
        const saleItemDocs = await models_1.SaleItem.insertMany(preparedItems.map((item) => ({
            ...item,
            organizationId: input.organizationId,
            locationType: locType,
            shopId: locShopId,
            plantId: locPlantId,
            saleId: sale._id,
        })), { session: session || undefined });
        const [invoice] = await models_1.Invoice.create([
            {
                organizationId: input.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                invoiceNumber,
                saleId: sale._id,
                customerId: customerDoc ? customerDoc._id : null,
                customerSnapshot: {
                    name: customerName,
                    phone: customerPhone,
                    address: customerDoc?.address || '',
                },
                itemsSnapshot: preparedItems.map((i) => ({
                    productId: String(i.productId),
                    productName: i.productName,
                    unit: i.unit,
                    quantity: i.quantity,
                    unitPrice: i.unitPrice,
                    taxRate: i.taxRate,
                    taxAmount: i.taxAmount,
                    totalAmount: i.totalAmount,
                })),
                subtotal: sale.subtotal,
                taxAmount: sale.taxAmount,
                discountAmount: sale.discountAmount,
                totalAmount: sale.totalAmount,
                paidAmount: sale.paidAmount,
                paymentMethod: sale.paymentMethod,
                issuedAt: new Date(),
            },
        ], session ? { session } : undefined);
        const locKeyPrefix = isPlant ? `PLANT:${locPlantId}` : String(locShopId);
        // Record Cash Gala if cashPaid > 0
        if (cashPaid > 0) {
            await models_1.Payment.create([
                {
                    organizationId: input.organizationId,
                    locationType: locType,
                    shopId: locShopId,
                    plantId: locPlantId,
                    referenceType: 'SALE',
                    referenceId: sale._id,
                    idempotencyKey: resolvedIdempKey ? `${locKeyPrefix}:${resolvedIdempKey}:CASH` : undefined,
                    customerId: customerDoc ? customerDoc._id : null,
                    paymentMethod: 'CASH',
                    direction: 'IN',
                    amount: cashPaid,
                    status: 'COMPLETED',
                    galaType: constants_1.GALA_TYPES.CASH_GALA,
                    collectedBy: input.userId,
                    notes: `POS Cash Sale ${invoiceNumber}`,
                    createdBy: input.userId,
                },
            ], session ? { session } : undefined);
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: input.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                accountType: constants_1.GALA_TYPES.CASH_GALA,
                idempotencyKey: resolvedIdempKey ? `GALA:${locKeyPrefix}:${resolvedIdempKey}:CASH` : undefined,
                transactionType: 'SALE_IN',
                direction: 'IN',
                amount: cashPaid,
                referenceType: 'SALE',
                referenceId: String(sale._id),
                reason: `POS Cash Sale ${invoiceNumber}`,
                createdBy: input.userId,
            }, session);
        }
        // Record Online Gala if onlinePaid > 0
        if (onlinePaid > 0) {
            await models_1.Payment.create([
                {
                    organizationId: input.organizationId,
                    locationType: locType,
                    shopId: locShopId,
                    plantId: locPlantId,
                    referenceType: 'SALE',
                    referenceId: sale._id,
                    idempotencyKey: resolvedIdempKey ? `${locKeyPrefix}:${resolvedIdempKey}:UPI` : undefined,
                    customerId: customerDoc ? customerDoc._id : null,
                    paymentMethod: 'UPI',
                    direction: 'IN',
                    amount: onlinePaid,
                    status: 'COMPLETED',
                    galaType: constants_1.GALA_TYPES.ONLINE_GALA,
                    collectedBy: input.userId,
                    notes: `POS UPI Sale ${invoiceNumber}`,
                    createdBy: input.userId,
                },
            ], session ? { session } : undefined);
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: input.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                accountType: constants_1.GALA_TYPES.ONLINE_GALA,
                idempotencyKey: resolvedIdempKey ? `GALA:${locKeyPrefix}:${resolvedIdempKey}:UPI` : undefined,
                transactionType: 'SALE_IN',
                direction: 'IN',
                amount: onlinePaid,
                referenceType: 'SALE',
                referenceId: String(sale._id),
                reason: `POS UPI Sale ${invoiceNumber}`,
                createdBy: input.userId,
            }, session);
        }
        // Record Customer Ledger debit if creditAmount > 0 (NO Gala increase!)
        if (creditAmount > 0 && customerDoc) {
            await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                organizationId: input.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                customerId: String(customerDoc._id),
                idempotencyKey: resolvedIdempKey ? `LEDGER:${resolvedIdempKey}` : (isPlant ? `LEDGER:PLANT:${locPlantId}:${sale._id}` : undefined),
                entryType: 'SALE_CREDIT',
                referenceType: 'SALE',
                referenceId: String(sale._id),
                debitAmount: creditAmount,
                paymentMethod: input.paymentMethod,
                note: `${ledgerNoteSuffix} Invoice ${invoiceNumber}`,
                createdBy: input.userId,
            }, session);
        }
        await (0, auditService_1.recordAuditLog)({
            organizationId: input.organizationId,
            actorUserId: input.userId,
            actorRole: input.userRole,
            shopId: locShopId,
            plantId: locPlantId,
            action: 'CREATE_POS_SALE',
            entityType: 'Sale',
            entityId: String(sale._id),
            afterData: { locationType: locType, invoiceNumber, totalAmount, paymentMethod: input.paymentMethod },
        }, session);
        return { sale, items: saleItemDocs, invoice, duplicatePrevented: false };
    });
}
async function cancelOrReturnSale(params) {
    const isPlant = params.locationType === 'PLANT' || (!params.shopId && Boolean(params.plantId));
    const locType = isPlant ? 'PLANT' : 'SHOP';
    const locShopId = isPlant ? null : params.shopId;
    const locPlantId = isPlant ? params.plantId : null;
    return (0, transaction_1.runInTransaction)(async (session) => {
        const sale = await models_1.Sale.findOneAndUpdate({
            _id: params.saleId,
            organizationId: params.organizationId,
            ...(isPlant ? { plantId: locPlantId } : { shopId: locShopId }),
            status: 'COMPLETED',
        }, {
            $set: {
                status: params.mode,
                cancelledReason: params.reason,
                cancelledBy: new mongoose_1.default.Types.ObjectId(params.userId),
                cancelledAt: new Date(),
            },
        }, { new: true, session: session || undefined });
        if (!sale) {
            const existingSale = await models_1.Sale.findOne({
                _id: params.saleId,
                organizationId: params.organizationId,
                ...(isPlant ? { plantId: locPlantId } : { shopId: locShopId }),
            }).session(session || null);
            if (!existingSale) {
                throw new apiResponse_1.AppError('Sale not found', 404, 'SALE_NOT_FOUND');
            }
            throw new apiResponse_1.AppError(`Sale is already ${existingSale.status}`, 400, 'ALREADY_REVERSED');
        }
        const saleItems = await models_1.SaleItem.find({ saleId: sale._id }).session(session || null);
        // Restore stock
        for (const item of saleItems) {
            await (0, inventoryService_1.addStock)({
                organizationId: params.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                productId: String(item.productId),
                batchNumber: item.batchNumber,
                quantity: item.quantity,
                movementType: 'SALE_RETURN',
                referenceType: 'SALE',
                referenceId: String(sale._id),
                reason: `${params.mode}: ${params.reason}`,
                createdBy: params.userId,
            }, session);
            if (item.batchNumber) {
                await models_1.ProductionBatch.updateOne({
                    organizationId: params.organizationId,
                    locationType: locType,
                    ...(isPlant ? { plantId: locPlantId } : { shopId: locShopId }),
                    productId: item.productId,
                    batchNumber: item.batchNumber,
                }, { $inc: { remainingQuantity: item.quantity }, $set: { status: 'ACTIVE' } }, session ? { session } : undefined);
            }
        }
        // Reverse Cash Gala if paid in cash
        if (sale.cashPaidAmount > 0) {
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: params.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                accountType: constants_1.GALA_TYPES.CASH_GALA,
                idempotencyKey: `REVERSAL:${sale._id}:CASH`,
                transactionType: 'REVERSAL',
                direction: 'OUT',
                amount: sale.cashPaidAmount,
                referenceType: 'SALE',
                referenceId: String(sale._id),
                reason: `Reversal for ${sale.invoiceNumber}: ${params.reason}`,
                createdBy: params.userId,
            }, session);
        }
        // Reverse Online Gala if paid via UPI
        if (sale.onlinePaidAmount > 0) {
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: params.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                accountType: constants_1.GALA_TYPES.ONLINE_GALA,
                idempotencyKey: `REVERSAL:${sale._id}:UPI`,
                transactionType: 'REVERSAL',
                direction: 'OUT',
                amount: sale.onlinePaidAmount,
                referenceType: 'SALE',
                referenceId: String(sale._id),
                reason: `Reversal for ${sale.invoiceNumber}: ${params.reason}`,
                createdBy: params.userId,
            }, session);
        }
        // Reverse Customer Credit if creditAmount > 0
        if (sale.creditAmount > 0 && sale.customerId) {
            await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                organizationId: params.organizationId,
                locationType: locType,
                shopId: locShopId,
                plantId: locPlantId,
                customerId: String(sale.customerId),
                idempotencyKey: `REVERSAL:LEDGER:${sale._id}`,
                entryType: 'RETURN_CREDIT',
                referenceType: 'SALE',
                referenceId: String(sale._id),
                creditAmount: sale.creditAmount,
                paymentMethod: sale.paymentMethod,
                note: `Reversal for ${sale.invoiceNumber}: ${params.reason}`,
                createdBy: params.userId,
            }, session);
        }
        await models_1.Invoice.updateOne({ saleId: sale._id }, { $set: { status: 'CANCELLED' } }, session ? { session } : undefined);
        await models_1.Payment.updateMany({ organizationId: params.organizationId, referenceType: 'SALE', referenceId: sale._id, status: 'COMPLETED' }, { $set: { status: 'REFUNDED' } }, session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.userId,
            actorRole: params.userRole,
            shopId: locShopId,
            plantId: locPlantId,
            action: `SALE_${params.mode}`,
            entityType: 'Sale',
            entityId: String(sale._id),
            afterData: { status: sale.status, reason: params.reason },
        }, session);
        return sale;
    });
}
