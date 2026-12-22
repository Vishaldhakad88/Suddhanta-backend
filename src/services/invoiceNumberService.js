"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatInvoiceNumber = formatInvoiceNumber;
exports.generateNextInvoiceNumber = generateNextInvoiceNumber;
const models_1 = require("../models");

function formatInvoiceNumber(prefix, sequenceNumber) {
    const cleanPrefix = String(prefix || '').trim().toUpperCase().replace(/-+$/, '');
    const seqStr = String(sequenceNumber);
    if (!cleanPrefix) {
        return seqStr;
    }
    if (cleanPrefix.endsWith('/')) {
        return `${cleanPrefix}${seqStr}`;
    }
    return `${cleanPrefix}-${seqStr}`;
}

async function generateNextInvoiceNumber(organizationId, session) {
    const sessionOpt = session ? { session } : undefined;
    // Ensure a BusinessSettings document exists with schema defaults and nextInvoiceNumber >= 1001
    try {
        await models_1.BusinessSettings.updateOne(
            { organizationId },
            { $setOnInsert: { organizationId } },
            { upsert: true, setDefaultsOnInsert: true, ...sessionOpt }
        );
    }
    catch (err) {
        if (err?.code !== 11000) {
            throw err;
        }
    }
    await models_1.BusinessSettings.updateOne(
        {
            organizationId,
            $or: [
                { nextInvoiceNumber: { $exists: false } },
                { nextInvoiceNumber: null },
                { nextInvoiceNumber: { $lt: 1 } },
            ],
        },
        { $set: { nextInvoiceNumber: 1001 } },
        sessionOpt
    );

    let lastSeq = 1001;
    let lastPrefix = 'SD';
    for (let attempt = 0; attempt < 25; attempt += 1) {
        const beforeUpdate = await models_1.BusinessSettings.findOneAndUpdate(
            { organizationId },
            { $inc: { nextInvoiceNumber: 1 } },
            { new: false, ...sessionOpt }
        ).lean();
        const seq = Math.max(1, Number(beforeUpdate?.nextInvoiceNumber || 1001));
        lastSeq = seq;
        lastPrefix = beforeUpdate?.invoicePrefix;
        const candidate = formatInvoiceNumber(lastPrefix, seq);
        const [invExists, saleExists] = await Promise.all([
            models_1.Invoice.exists({ organizationId, invoiceNumber: candidate }).session(session || null),
            models_1.Sale.exists({ organizationId, invoiceNumber: candidate }).session(session || null),
        ]);
        if (!invExists && !saleExists) {
            return candidate;
        }
    }

    // Verify fallback candidate against existing records as well so no E11000 occurs
    const baseTs = Number(Date.now().toString().slice(-6));
    for (let extra = 0; extra < 20; extra += 1) {
        const seqNum = Math.max(lastSeq + extra + 1, baseTs + extra);
        const candidate = formatInvoiceNumber(lastPrefix, seqNum);
        const [invExists, saleExists] = await Promise.all([
            models_1.Invoice.exists({ organizationId, invoiceNumber: candidate }).session(session || null),
            models_1.Sale.exists({ organizationId, invoiceNumber: candidate }).session(session || null),
        ]);
        if (!invExists && !saleExists) {
            await models_1.BusinessSettings.updateOne(
                { organizationId },
                { $set: { nextInvoiceNumber: seqNum + 1 } },
                sessionOpt
            );
            return candidate;
        }
    }
    return formatInvoiceNumber(lastPrefix, `${Date.now()}${Math.floor(10 + Math.random() * 89)}`);
}
