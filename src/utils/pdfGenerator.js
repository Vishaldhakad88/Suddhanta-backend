"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateUpiQrDataUrl = generateUpiQrDataUrl;
exports.buildInvoicePdfBuffer = buildInvoicePdfBuffer;
exports.buildLedgerStatementPdfBuffer = buildLedgerStatementPdfBuffer;
exports.buildFarmerLedgerPdfBuffer = buildFarmerLedgerPdfBuffer;
exports.buildMilkCollectionReportPdfBuffer = buildMilkCollectionReportPdfBuffer;
exports.buildFarmerMilkSummaryReportPdfBuffer = buildFarmerMilkSummaryReportPdfBuffer;
exports.buildAllCustomersLedgerPdfBuffer = buildAllCustomersLedgerPdfBuffer;
const pdfkit_1 = __importDefault(require("pdfkit"));
const qrcode_1 = __importDefault(require("qrcode"));
async function generateUpiQrDataUrl(params) {
    const upiUri = `upi://pay?pa=${encodeURIComponent(params.upiId)}&pn=${encodeURIComponent(params.payeeName)}&am=${params.amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(params.transactionNote)}`;
    const qrDataUrl = await qrcode_1.default.toDataURL(upiUri, { width: 260, margin: 2 });
    return { upiUri, qrDataUrl };
}
function buildInvoicePdfBuffer(invoice, shopName, shopAddress, shopPhone, settings) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({ size: 'A4', margin: 40 });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
        const companyName = settings?.companyName || 'SUDDHANTA DAIRY';
        doc.fillColor('#166534').fontSize(20).font('Helvetica-Bold').text(companyName, { align: 'left' });
        doc.fillColor('#64748B').fontSize(9).font('Helvetica').text(settings?.tagline || 'Farm Fresh Purity, Every Morning');
        doc.moveDown(0.3);
        doc.fillColor('#1F2937').fontSize(10).text(`${shopName} | ${shopAddress} | Ph: ${shopPhone}`);
        if (settings?.gstNumber) {
            doc.text(`GSTIN: ${settings.gstNumber}`);
        }
        doc.moveTo(40, doc.y + 8).lineTo(555, doc.y + 8).strokeColor('#E5E7EB').stroke();
        doc.moveDown(1);
        doc.font('Helvetica-Bold').fontSize(12).fillColor('#14532D').text(`TAX INVOICE: ${invoice.invoiceNumber}`);
        doc.font('Helvetica').fontSize(10).fillColor('#1F2937');
        doc.text(`Date: ${new Date(invoice.issuedAt).toLocaleString('en-IN')}`);
        doc.text(`Customer: ${invoice.customerSnapshot.name} ${invoice.customerSnapshot.phone ? `(${invoice.customerSnapshot.phone})` : ''}`);
        if (invoice.customerSnapshot.address) {
            doc.text(`Address: ${invoice.customerSnapshot.address}`);
        }
        doc.text(`Payment Method: ${invoice.paymentMethod} | Status: ${invoice.status}`);
        doc.moveDown(1);
        // Table header
        const tableTop = doc.y;
        doc.rect(40, tableTop, 515, 22).fill('#F0FDF4');
        doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(9);
        doc.text('Item', 48, tableTop + 6, { width: 190 });
        doc.text('Qty', 245, tableTop + 6, { width: 65, align: 'right' });
        doc.text('Rate', 315, tableTop + 6, { width: 65, align: 'right' });
        doc.text('Tax', 385, tableTop + 6, { width: 65, align: 'right' });
        doc.text('Total', 455, tableTop + 6, { width: 92, align: 'right' });
        let y = tableTop + 28;
        doc.font('Helvetica').fontSize(9).fillColor('#1F2937');
        for (const item of invoice.itemsSnapshot || []) {
            const label = `${item.productName} (${item.unit})`;
            const rowH = Math.max(18, doc.heightOfString(label, { width: 190 }) + 6);
            if (y + rowH > 740) {
                doc.addPage();
                y = 45;
            }
            doc.text(label, 48, y, { width: 190 });
            doc.text(String(item.quantity), 245, y, { width: 65, align: 'right' });
            doc.text(`Rs.${Number(item.unitPrice || 0).toFixed(2)}`, 315, y, { width: 65, align: 'right' });
            doc.text(`Rs.${Number(item.taxAmount || 0).toFixed(2)}`, 385, y, { width: 65, align: 'right' });
            doc.text(`Rs.${Number(item.totalAmount || 0).toFixed(2)}`, 455, y, { width: 92, align: 'right' });
            y += rowH;
        }
        if (y > 650) {
            doc.addPage();
            y = 45;
        }
        doc.moveTo(40, y + 4).lineTo(555, y + 4).strokeColor('#E5E7EB').stroke();
        y += 14;
        doc.fontSize(10);
        doc.text(`Subtotal: Rs.${Number(invoice.subtotal || 0).toFixed(2)}`, 350, y, { width: 197, align: 'right' });
        y += 16;
        if (Number(invoice.deliveryCharge || 0) > 0) {
            doc.text(`Delivery Charge: Rs.${Number(invoice.deliveryCharge || 0).toFixed(2)}`, 350, y, { width: 197, align: 'right' });
            y += 16;
        }
        doc.text(`Discount: -Rs.${Number(invoice.discountAmount || 0).toFixed(2)}`, 350, y, { width: 197, align: 'right' });
        y += 16;
        doc.text(`Tax: Rs.${Number(invoice.taxAmount || 0).toFixed(2)}`, 350, y, { width: 197, align: 'right' });
        y += 18;
        doc.font('Helvetica-Bold').fontSize(12).fillColor('#166534');
        doc.text(`Grand Total: Rs.${invoice.totalAmount.toFixed(2)}`, 350, y, { width: 197, align: 'right' });
        y += 18;
        doc.font('Helvetica').fontSize(10).fillColor('#1F2937');
        doc.text(`Paid Amount: Rs.${invoice.paidAmount.toFixed(2)}`, 350, y, { width: 197, align: 'right' });
        doc.moveDown(3);
        doc.fontSize(9).fillColor('#64748B').text(settings?.invoiceFooter || 'Thank you for choosing Suddhanta Dairy!', 40, doc.y, { align: 'center', width: 515 });
        doc.end();
    });
}
function buildLedgerStatementPdfBuffer(params) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({ size: 'A4', margin: 40 });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
        const ensureSpace = (needed = 40) => {
            if (doc.y + needed > 780) {
                doc.addPage();
                doc.y = 40;
            }
        };
        const productSummary = Array.isArray(params.productSummary) ? params.productSummary : [];
        const totalProductAmount = productSummary.reduce((s, p) => s + Number(p.totalAmount || 0), 0);
        const totalPaid = Number(params.totalPaid || 0);
        const balVal = Number(params.outstanding || 0);

        doc.fillColor('#166534').fontSize(17).font('Helvetica-Bold').text('SUDDHANTA DAIRY — CUSTOMER LEDGER SUMMARY', 40, 40);
        doc.fillColor('#1F2937').fontSize(9.5).font('Helvetica').text(`Location: ${params.shopName}`);
        doc.text(`Customer: ${params.customerName} (${params.customerPhone})`);
        doc.text(`Period: ${params.periodLabel || 'All Recorded Dates'}  |  Generated: ${new Date().toLocaleString('en-IN')}`);
        doc.moveDown(0.7);

        // Summary Cards
        const cardY = doc.y;
        const cardW = 124;
        const cardGap = 6;
        const cards = [
            { label: 'TOTAL PRODUCTS', value: `${productSummary.length} item(s)` },
            { label: 'TOTAL PURCHASE', value: `Rs.${totalProductAmount.toFixed(2)}` },
            { label: 'TOTAL PAID / ADV', value: `Rs.${totalPaid.toFixed(2)}` },
            {
                label: balVal < 0 ? 'ADVANCE BALANCE' : 'PENDING DUE',
                value: `Rs.${Math.abs(balVal).toFixed(2)}`,
            },
        ];
        cards.forEach((c, i) => {
            const x = 40 + i * (cardW + cardGap);
            doc.rect(x, cardY, cardW, 40).fill('#F0FDF4').strokeColor('#BBF7D0').lineWidth(0.6).stroke();
            doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7).text(c.label, x + 7, cardY + 7, { width: cardW - 14 });
            doc.fillColor(i === 3 && balVal > 0 ? '#B91C1C' : '#14532D').font('Helvetica-Bold').fontSize(11).text(c.value, x + 7, cardY + 20, { width: cardW - 14 });
        });
        doc.y = cardY + 54;

        doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(11.5).text('Product-wise Total Purchased (1 Row / Product)', 40, doc.y);
        doc.moveDown(0.4);

        const drawHeader = () => {
            const pTop = doc.y;
            doc.rect(40, pTop, 515, 22).fill('#14532D');
            doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9);
            doc.text('Product Name', 48, pTop + 6.5, { width: 230 });
            doc.text('Total Quantity', 282, pTop + 6.5, { width: 110, align: 'right' });
            doc.text('Bills', 396, pTop + 6.5, { width: 50, align: 'right' });
            doc.text('Total Amount', 450, pTop + 6.5, { width: 97, align: 'right' });
            doc.y = pTop + 26;
        };
        drawHeader();

        if (!productSummary.length) {
            doc.fillColor('#64748B').font('Helvetica').fontSize(10).text('No product purchases found for the selected period.', 40, doc.y + 14, { width: 515, align: 'center' });
        }
        else {
            for (let idx = 0; idx < productSummary.length; idx += 1) {
                const p = productSummary[idx];
                const nameText = String(p.productName || '-');
                doc.font('Helvetica').fontSize(9.5);
                const rowH = Math.max(20, doc.heightOfString(nameText, { width: 230 }) + 7);
                if (doc.y + rowH > 760) {
                    doc.addPage();
                    doc.y = 40;
                    drawHeader();
                }
                const rowY = doc.y;
                if (idx % 2 === 1) {
                    doc.rect(40, rowY - 2, 515, rowH).fill('#F8FAFC');
                }
                doc.fillColor('#1F2937').font('Helvetica').fontSize(9.5);
                doc.text(nameText, 48, rowY, { width: 230 });
                doc.font('Helvetica-Bold').text(`${p.totalQuantity} ${p.unit || ''}`.trim(), 282, rowY, { width: 110, align: 'right' });
                doc.font('Helvetica').text(String(p.billsCount || 0), 396, rowY, { width: 50, align: 'right' });
                doc.font('Helvetica-Bold').fillColor('#166534').text(`Rs.${Number(p.totalAmount || 0).toFixed(2)}`, 450, rowY, { width: 97, align: 'right' });
                doc.y = rowY + rowH;
            }

            ensureSpace(30);
            const totY = doc.y + 4;
            doc.rect(40, totY, 515, 24).fill('#DCFCE7');
            doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(9.5);
            doc.text(`GRAND TOTAL (${productSummary.length} Products)`, 48, totY + 7, { width: 280 });
            doc.text(`Rs.${totalProductAmount.toFixed(2)}`, 450, totY + 7, { width: 97, align: 'right' });
        }

        doc.end();
    });
}
function padLeft(str, len) {
    const s = String(str);
    return s.length >= len ? s : ' '.repeat(len - s.length) + s;
}
function padRight(str, len) {
    const s = String(str);
    return s.length >= len ? s : s + ' '.repeat(len - s.length);
}
function toIstDateKey(d) {
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime()))
        return null;
    const ist = new Date(dt.getTime() + 5.5 * 60 * 60 * 1000);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const day = String(ist.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
function formatShortIstDate(dateKey) {
    const [y, m, d] = String(dateKey).split('-');
    return `${d}/${m}/${String(y).slice(-2)}`;
}
function formatDdMm(dateKey) {
    const [, m, d] = String(dateKey).split('-');
    return `${d}/${m}`;
}
function buildFarmerLedgerPdfBuffer(params) {
    return new Promise((resolve, reject) => {
        const accepted = (Array.isArray(params.collections) ? params.collections : [])
            .filter((c) => !c.qualityStatus || c.qualityStatus === 'ACCEPTED')
            .sort((a, b) => {
                const ta = new Date(a.collectionDate).getTime();
                const tb = new Date(b.collectionDate).getTime();
                if (ta !== tb)
                    return ta - tb;
                const sa = String(a.shift || '').toUpperCase().startsWith('E') ? 1 : 0;
                const sb = String(b.shift || '').toUpperCase().startsWith('E') ? 1 : 0;
                return sa - sb;
            });

        const entryMap = new Map();
        const collectionKeys = [];
        for (const c of accepted) {
            const dk = toIstDateKey(c.collectionDate);
            if (!dk)
                continue;
            const sh = String(c.shift || 'MORNING').toUpperCase().startsWith('E') ? 'E' : 'M';
            const key = `${dk}_${sh}`;
            const list = entryMap.get(key) || [];
            list.push(c);
            entryMap.set(key, list);
            collectionKeys.push(dk);
        }

        const uniqueSortedDays = [...new Set(collectionKeys)].sort();
        let startKey = params.startDate ? String(params.startDate).slice(0, 10) : (uniqueSortedDays[0] || toIstDateKey(new Date()));
        let endKey = params.endDate ? String(params.endDate).slice(0, 10) : (uniqueSortedDays[uniqueSortedDays.length - 1] || startKey);
        if (startKey > endKey) {
            const tmp = startKey;
            startKey = endKey;
            endKey = tmp;
        }

        const lines = [];
        const startMs = new Date(`${startKey}T00:00:00Z`).getTime();
        const endMs = new Date(`${endKey}T00:00:00Z`).getTime();
        const spanDays = Number.isFinite(startMs) && Number.isFinite(endMs)
            ? Math.floor((endMs - startMs) / 86400000) + 1
            : 0;

        if (spanDays > 0 && spanDays <= 62) {
            for (let i = 0; i < spanDays; i += 1) {
                const cur = new Date(startMs + i * 86400000);
                const dk = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}-${String(cur.getUTCDate()).padStart(2, '0')}`;
                const ddmm = formatDdMm(dk);
                for (const sh of ['M', 'E']) {
                    const key = `${dk}_${sh}`;
                    const items = entryMap.get(key) || [];
                    if (!items.length) {
                        lines.push(`${ddmm}${sh}    --    --     --       --`);
                    }
                    else {
                        for (const c of items) {
                            const fat = Number(c.fatPercent || 0).toFixed(1);
                            const snf = Number(c.snfPercent ?? 0).toFixed(1);
                            const ltrRaw = Number(c.quantityLitres || 0).toFixed(1);
                            const ltr = ltrRaw.length < 5 ? '0'.repeat(5 - ltrRaw.length) + ltrRaw : ltrRaw;
                            const amt = Number(c.totalAmount || 0).toFixed(2);
                            lines.push(`${ddmm}${sh} ${padLeft(fat, 5)} ${padLeft(snf, 5)} ${padLeft(ltr, 6)} ${padLeft(amt, 8)}`);
                        }
                    }
                }
            }
        }
        else if (accepted.length > 0) {
            for (const c of accepted) {
                const dk = toIstDateKey(c.collectionDate) || startKey;
                const ddmm = formatDdMm(dk);
                const sh = String(c.shift || 'MORNING').toUpperCase().startsWith('E') ? 'E' : 'M';
                const fat = Number(c.fatPercent || 0).toFixed(1);
                const snf = Number(c.snfPercent ?? 0).toFixed(1);
                const ltrRaw = Number(c.quantityLitres || 0).toFixed(1);
                const ltr = ltrRaw.length < 5 ? '0'.repeat(5 - ltrRaw.length) + ltrRaw : ltrRaw;
                const amt = Number(c.totalAmount || 0).toFixed(2);
                lines.push(`${ddmm}${sh} ${padLeft(fat, 5)} ${padLeft(snf, 5)} ${padLeft(ltr, 6)} ${padLeft(amt, 8)}`);
            }
        }
        else {
            lines.push('NO MILK ENTRIES IN THIS PERIOD');
        }

        const totalLitres = accepted.reduce((s, c) => s + Number(c.quantityLitres || 0), 0);
        const totalAmount = accepted.reduce((s, c) => s + Number(c.totalAmount || 0), 0);
        const avgFat = totalLitres > 0
            ? accepted.reduce((s, c) => s + Number(c.fatPercent || 0) * Number(c.quantityLitres || 0), 0) / totalLitres
            : 0;
        const avgSnf = totalLitres > 0
            ? accepted.reduce((s, c) => s + Number(c.snfPercent ?? 0) * Number(c.quantityLitres || 0), 0) / totalLitres
            : 0;
        const totalPaid = Number(params.summary?.totalPaid || 0);
        const pendingBalance = Number(params.summary?.pendingBalance ?? (totalAmount - totalPaid));

        const divider = '-'.repeat(35);
        const lineHeight = 11.5;
        const estimatedHeight = Math.max(260, 175 + lines.length * lineHeight + 95);
        const width = 227; // 80mm thermal slip width
        const doc = new pdfkit_1.default({ size: [width, estimatedHeight], margin: 14 });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const orgTitle = String(params.orgName || 'SUDDHANTA MILK FOODS').toUpperCase();
        const farmer = params.farmer || {};
        const farmerCode = farmer.farmerCode ? String(farmer.farmerCode) : '-';
        const farmerName = String(farmer.name || 'FARMER').toUpperCase();
        const dtRangeLine = `DT:${formatShortIstDate(startKey)}(M) To DT:${formatShortIstDate(endKey)}(E)`;

        doc.fillColor('#111827').font('Courier-Bold').fontSize(9.5).text(orgTitle, { align: 'left', lineGap: 1.5 });
        doc.font('Courier-Bold').fontSize(9).text('PRODUCER LEDGER', { lineGap: 1.5 });
        doc.font('Courier').fontSize(7.8).text(dtRangeLine, { lineGap: 1.5 });
        doc.font('Courier-Bold').fontSize(8.2).text(`CODE:${farmerCode}  ${farmerName}`, { lineGap: 2 });
        if (params.locationName) {
            doc.font('Courier').fontSize(7.2).text(`CENTER: ${String(params.locationName).toUpperCase()}`, { lineGap: 1.5 });
        }
        doc.font('Courier').fontSize(7.6).text(divider, { lineGap: 1.5 });
        doc.font('Courier-Bold').fontSize(7.6).text('DATE     FAT   SNF   LTR.   AMOUNT', { lineGap: 1.5 });
        doc.font('Courier').fontSize(7.6).text(divider, { lineGap: 2 });

        doc.font('Courier').fontSize(7.6);
        for (const row of lines) {
            doc.text(row, { lineGap: 1.8 });
        }

        doc.font('Courier').fontSize(7.6).text(divider, { lineGap: 2 });
        const fmtKv = (label, value) => `${padRight(label, 18)}${padLeft(value, 17)}`;
        doc.font('Courier-Bold').fontSize(8);
        doc.text(fmtKv('TOTAL LITRE:', totalLitres.toFixed(2)), { lineGap: 1.8 });
        doc.text(fmtKv('TOTAL AMOUNT:', totalAmount.toFixed(2)), { lineGap: 1.8 });
        doc.text(fmtKv('AVG.FAT=', avgFat.toFixed(2)), { lineGap: 1.8 });
        doc.text(fmtKv('AVG.SNF=', avgSnf.toFixed(2)), { lineGap: 2 });
        if (params.includeBalance !== false) {
            doc.font('Courier').fontSize(7.6).text(divider, { lineGap: 1.8 });
            doc.font('Courier').fontSize(7.8).text(fmtKv('TOTAL PAID:', totalPaid.toFixed(2)), { lineGap: 1.8 });
            doc.font('Courier-Bold').fontSize(8).text(
                pendingBalance < 0
                    ? fmtKv('ADVANCE PAID:', Math.abs(pendingBalance).toFixed(2))
                    : fmtKv('NET DUE:', pendingBalance.toFixed(2)),
                { lineGap: 3 }
            );
        }
        doc.font('Courier').fontSize(7.2).text(`* ${orgTitle} *`, { align: 'center' });
        doc.end();
    });
}
function buildMilkCollectionReportPdfBuffer(params) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({ size: 'A4', layout: 'landscape', margin: 28 });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const rows = Array.isArray(params.collections) ? params.collections : [];
        const accepted = rows.filter((c) => !c.qualityStatus || c.qualityStatus === 'ACCEPTED');
        const totalLitres = accepted.reduce((s, c) => s + Number(c.quantityLitres || 0), 0);
        const totalAmount = accepted.reduce((s, c) => s + Number(c.totalAmount || 0), 0);
        const totalPaid = accepted.reduce((s, c) => s + Number(c.paidAmount || 0), 0);
        const pendingDue = Math.max(0, totalAmount - totalPaid);
        const avgFat = totalLitres > 0
            ? accepted.reduce((s, c) => s + Number(c.fatPercent || 0) * Number(c.quantityLitres || 0), 0) / totalLitres
            : 0;
        const avgSnf = totalLitres > 0
            ? accepted.reduce((s, c) => s + Number(c.snfPercent ?? 0) * Number(c.quantityLitres || 0), 0) / totalLitres
            : 0;

        const orgTitle = String(params.orgName || 'SUDDHANTA DAIRY').toUpperCase();
        const periodLabel = params.periodLabel || 'All Recorded Dates';

        doc.fillColor('#166534').font('Helvetica-Bold').fontSize(15).text(`${orgTitle} — MILK COLLECTION REPORT`, 28, 28);
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(
            `${params.locationName ? `Center: ${params.locationName}  |  ` : ''}Period: ${periodLabel}  |  Generated: ${new Date().toLocaleString('en-IN')}`,
            28,
            47
        );

        // Summary Strip
        const boxY = 63;
        const boxW = 109;
        const boxGap = 4;
        const summaryCards = [
            { label: 'TOTAL ENTRIES', value: `${rows.length} (${accepted.length} ok)` },
            { label: 'ACCEPTED MILK', value: `${totalLitres.toFixed(2)} L` },
            { label: 'AVG. FAT', value: `${avgFat.toFixed(2)}%` },
            { label: 'AVG. SNF', value: `${avgSnf.toFixed(2)}%` },
            { label: 'TOTAL AMOUNT', value: `Rs.${totalAmount.toFixed(2)}` },
            { label: 'TOTAL PAID', value: `Rs.${totalPaid.toFixed(2)}` },
            { label: 'PENDING DUE', value: `Rs.${pendingDue.toFixed(2)}` },
        ];
        summaryCards.forEach((card, i) => {
            const x = 28 + i * (boxW + boxGap);
            doc.rect(x, boxY, boxW, 34).fill('#F0FDF4').strokeColor('#BBF7D0').lineWidth(0.5).stroke();
            doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(6.5).text(card.label, x + 5, boxY + 6, { width: boxW - 10 });
            doc.fillColor(i === 6 && pendingDue > 0 ? '#B91C1C' : '#14532D').font('Helvetica-Bold').fontSize(9.5).text(card.value, x + 5, boxY + 17, { width: boxW - 10 });
        });

        doc.y = boxY + 44;

        const cols = [
            { label: 'Date / Shift', x: 28, w: 88, align: 'left' },
            { label: 'Farmer ID', x: 118, w: 54, align: 'left' },
            { label: 'Farmer Name', x: 174, w: 118, align: 'left' },
            { label: 'Milk', x: 294, w: 48, align: 'left' },
            { label: 'Qty (L)', x: 344, w: 50, align: 'right' },
            { label: 'Fat %', x: 396, w: 42, align: 'right' },
            { label: 'SNF %', x: 440, w: 42, align: 'right' },
            { label: 'Rate/Fat', x: 484, w: 52, align: 'right' },
            { label: 'Rate/L', x: 538, w: 54, align: 'right' },
            { label: 'Amount', x: 594, w: 66, align: 'right' },
            { label: 'Paid', x: 662, w: 60, align: 'right' },
            { label: 'Status', x: 724, w: 88, align: 'left' },
        ];

        const drawHeader = () => {
            const top = doc.y;
            doc.rect(28, top, 786, 20).fill('#14532D');
            doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
            for (const c of cols) {
                doc.text(c.label, c.x + 2, top + 6, { width: c.w - 4, align: c.align });
            }
            doc.y = top + 23;
        };

        drawHeader();

        if (!rows.length) {
            doc.fillColor('#64748B').font('Helvetica').fontSize(9.5).text('No milk collection entries found for the selected date range.', 28, doc.y + 12, { width: 786, align: 'center' });
        }
        else {
            // Group by IST date (YYYY-MM-DD), newest date first (Today -> Yesterday -> older),
            // and inside each day sort chronologically by arrival time (whoever came first appears first).
            const byDateMap = new Map();
            for (const m of rows) {
                const dk = toIstDateKey(m.collectionDate || m.createdAt) || 'UNKNOWN';
                const list = byDateMap.get(dk) || [];
                list.push(m);
                byDateMap.set(dk, list);
            }
            const sortedDateKeys = [...byDateMap.keys()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
            const formatIstTime = (rawDate) => {
                const dt = new Date(rawDate);
                if (Number.isNaN(dt.getTime()))
                    return '';
                const ist = new Date(dt.getTime() + 5.5 * 60 * 60 * 1000);
                let hh = ist.getUTCHours();
                const mm = String(ist.getUTCMinutes()).padStart(2, '0');
                const ampm = hh >= 12 ? 'PM' : 'AM';
                hh = hh % 12 || 12;
                return `${String(hh).padStart(2, '0')}:${mm} ${ampm}`;
            };
            const showDateHeaders = sortedDateKeys.length > 1;
            let rowIndex = 0;

            for (const dk of sortedDateKeys) {
                const dayRows = byDateMap.get(dk).slice().sort((a, b) => {
                    const ta = new Date(a.collectionDate || a.createdAt || 0).getTime();
                    const tb = new Date(b.collectionDate || b.createdAt || 0).getTime();
                    if (ta !== tb)
                        return ta - tb;
                    const ca = new Date(a.createdAt || 0).getTime();
                    const cb = new Date(b.createdAt || 0).getTime();
                    if (ca !== cb)
                        return ca - cb;
                    return String(a._id || '').localeCompare(String(b._id || ''));
                });

                if (showDateHeaders) {
                    const dayAcc = dayRows.filter((d) => !d.qualityStatus || d.qualityStatus === 'ACCEPTED');
                    const dayLtr = dayAcc.reduce((s, d) => s + Number(d.quantityLitres || 0), 0);
                    const dayAmt = dayAcc.reduce((s, d) => s + Number(d.totalAmount || 0), 0);
                    const dayFat = dayLtr > 0
                        ? dayAcc.reduce((s, d) => s + Number(d.fatPercent || 0) * Number(d.quantityLitres || 0), 0) / dayLtr
                        : 0;
                    const dkDisplay = dk === 'UNKNOWN' ? 'Unknown Date' : dk.split('-').reverse().join('/');
                    if (doc.y + 38 > 545) {
                        doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
                        doc.y = 28;
                        drawHeader();
                    }
                    const dhY = doc.y + 1;
                    doc.rect(28, dhY, 786, 17).fill('#ECFDF5').strokeColor('#BBF7D0').lineWidth(0.5).stroke();
                    doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(7.5).text(
                        `DATE: ${dkDisplay}   |   Entries: ${dayRows.length}   |   Milk: ${dayLtr.toFixed(2)} L   |   Avg Fat: ${dayFat.toFixed(2)}%   |   Total: Rs.${dayAmt.toFixed(2)}`,
                        34,
                        dhY + 4.5,
                        { width: 774 }
                    );
                    doc.y = dhY + 20;
                }

                for (const m of dayRows) {
                    const sup = m.supplierId && typeof m.supplierId === 'object' ? m.supplierId : {};
                    const dt = new Date(m.collectionDate || m.createdAt);
                    const ist = Number.isNaN(dt.getTime()) ? null : new Date(dt.getTime() + 5.5 * 60 * 60 * 1000);
                    const shiftShort = String(m.shift || '').toUpperCase().startsWith('E') ? 'EVE' : 'MOR';
                    const timeStr = formatIstTime(m.createdAt || m.collectionDate);
                    const dateText = ist
                        ? `${String(ist.getUTCDate()).padStart(2, '0')}/${String(ist.getUTCMonth() + 1).padStart(2, '0')}/${String(ist.getUTCFullYear()).slice(-2)} ${shiftShort}${timeStr ? `\n${timeStr}` : ''}`
                        : '-';
                    const farmerName = String(sup.name || '-');
                    const statusText = m.qualityStatus === 'REJECTED'
                        ? 'REJECTED'
                        : `${m.qualityStatus || 'ACCEPTED'} / ${m.paymentStatus || 'PENDING'}`;
                    doc.font('Helvetica').fontSize(7.2);
                    const dateH = doc.heightOfString(dateText, { width: cols[0].w - 4 });
                    const nameH = doc.heightOfString(farmerName, { width: cols[2].w - 4 });
                    const statusH = doc.heightOfString(statusText, { width: cols[11].w - 4 });
                    const rowH = Math.max(19, dateH + 4, nameH + 5, statusH + 5);

                    if (doc.y + rowH > 545) {
                        doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
                        doc.y = 28;
                        drawHeader();
                    }

                    const y = doc.y;
                    if (rowIndex % 2 === 1) {
                        doc.rect(28, y - 2, 786, rowH).fill('#F8FAFC');
                    }
                    const isRej = m.qualityStatus === 'REJECTED';
                    doc.fillColor(isRej ? '#991B1B' : '#1F2937').font('Helvetica').fontSize(7.1);
                    doc.text(dateText, cols[0].x + 2, y, { width: cols[0].w - 4, align: 'left' });
                    doc.font('Helvetica-Bold').fontSize(7.3).text(String(sup.farmerCode || '-'), cols[1].x + 2, y, { width: cols[1].w - 4, align: 'left' });
                    doc.font('Helvetica').text(farmerName, cols[2].x + 2, y, { width: cols[2].w - 4, align: 'left' });
                    doc.text(String(m.milkType || '-'), cols[3].x + 2, y, { width: cols[3].w - 4, align: 'left' });
                    doc.font('Helvetica-Bold').text(Number(m.quantityLitres || 0).toFixed(2), cols[4].x + 2, y, { width: cols[4].w - 4, align: 'right' });
                    doc.font('Helvetica').text(Number(m.fatPercent || 0).toFixed(1), cols[5].x + 2, y, { width: cols[5].w - 4, align: 'right' });
                    doc.text(Number(m.snfPercent ?? 0).toFixed(1), cols[6].x + 2, y, { width: cols[6].w - 4, align: 'right' });
                    doc.text(m.ratePerFat ? Number(m.ratePerFat).toFixed(2) : '-', cols[7].x + 2, y, { width: cols[7].w - 4, align: 'right' });
                    doc.text(Number(m.ratePerLitre || 0).toFixed(2), cols[8].x + 2, y, { width: cols[8].w - 4, align: 'right' });
                    doc.font('Helvetica-Bold').fillColor(isRej ? '#991B1B' : '#166534').text(Number(m.totalAmount || 0).toFixed(2), cols[9].x + 2, y, { width: cols[9].w - 4, align: 'right' });
                    doc.font('Helvetica').fillColor('#1F2937').text(Number(m.paidAmount || 0).toFixed(2), cols[10].x + 2, y, { width: cols[10].w - 4, align: 'right' });
                    doc.fontSize(6.6).text(statusText, cols[11].x + 2, y, { width: cols[11].w - 4, align: 'left' });
                    doc.y = y + rowH;
                    rowIndex += 1;
                }
            }

            if (doc.y + 24 > 560) {
                doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
                doc.y = 28;
            }
            const totY = doc.y + 2;
            doc.rect(28, totY, 786, 21).fill('#DCFCE7');
            doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(7.8);
            doc.text('TOTAL (ACCEPTED)', cols[0].x + 2, totY + 6, { width: 260 });
            doc.text(`${totalLitres.toFixed(2)}`, cols[4].x + 2, totY + 6, { width: cols[4].w - 4, align: 'right' });
            doc.text(`${avgFat.toFixed(2)}%`, cols[5].x + 2, totY + 6, { width: cols[5].w - 4, align: 'right' });
            doc.text(`${avgSnf.toFixed(2)}%`, cols[6].x + 2, totY + 6, { width: cols[6].w - 4, align: 'right' });
            doc.text(`Rs.${totalAmount.toFixed(2)}`, cols[9].x + 2, totY + 6, { width: cols[9].w - 4, align: 'right' });
            doc.text(`Rs.${totalPaid.toFixed(2)}`, cols[10].x + 2, totY + 6, { width: cols[10].w - 4, align: 'right' });
            doc.text(`Due: Rs.${pendingDue.toFixed(2)}`, cols[11].x + 2, totY + 6, { width: cols[11].w - 4, align: 'left' });
        }

        doc.end();
    });
}
function buildFarmerMilkSummaryReportPdfBuffer(params) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({ size: 'A4', layout: 'landscape', margin: 28 });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const rows = Array.isArray(params.farmerSummaries) ? params.farmerSummaries : [];
        const totalFarmers = rows.length;
        const totalLitres = rows.reduce((s, r) => s + Number(r.totalLitres || 0), 0);
        const totalAmount = rows.reduce((s, r) => s + Number(r.totalAmount || 0), 0);
        const totalPaid = rows.reduce((s, r) => s + Number(r.totalPaid || 0), 0);
        const netBalance = Number((totalAmount - totalPaid).toFixed(2));
        const avgFat = totalLitres > 0
            ? rows.reduce((s, r) => s + Number(r.fatWeighted || 0), 0) / totalLitres
            : 0;
        const avgSnf = totalLitres > 0
            ? rows.reduce((s, r) => s + Number(r.snfWeighted || 0), 0) / totalLitres
            : 0;
        const totalEntries = rows.reduce((s, r) => s + Number(r.entriesCount || 0), 0);

        const orgTitle = String(params.orgName || 'SUDDHANTA DAIRY').toUpperCase();
        const periodLabel = params.periodLabel || 'All Recorded Dates';

        doc.fillColor('#166534').font('Helvetica-Bold').fontSize(15).text(`${orgTitle} — FARMER-WISE MILK SUMMARY REPORT`, 28, 28);
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(
            `${params.locationName ? `Center: ${params.locationName}  |  ` : ''}Period: ${periodLabel}  |  Sorted by Farmer ID  |  Generated: ${new Date().toLocaleString('en-IN')}`,
            28,
            47
        );

        // Summary Strip
        const boxY = 63;
        const boxW = 109;
        const boxGap = 4;
        const summaryCards = [
            { label: 'TOTAL FARMERS', value: `${totalFarmers} (${totalEntries} ent)` },
            { label: 'TOTAL MILK', value: `${totalLitres.toFixed(2)} L` },
            { label: 'AVG. FAT', value: `${avgFat.toFixed(2)}%` },
            { label: 'AVG. SNF', value: `${avgSnf.toFixed(2)}%` },
            { label: 'TOTAL AMOUNT', value: `Rs.${totalAmount.toFixed(2)}` },
            { label: 'TOTAL PAID', value: `Rs.${totalPaid.toFixed(2)}` },
            {
                label: netBalance < 0 ? 'NET ADVANCE' : 'NET DUE',
                value: `Rs.${Math.abs(netBalance).toFixed(2)}`,
            },
        ];
        summaryCards.forEach((card, i) => {
            const x = 28 + i * (boxW + boxGap);
            doc.rect(x, boxY, boxW, 34).fill('#F0FDF4').strokeColor('#BBF7D0').lineWidth(0.5).stroke();
            doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(6.5).text(card.label, x + 5, boxY + 6, { width: boxW - 10 });
            doc.fillColor(i === 6 && netBalance > 0 ? '#B91C1C' : '#14532D').font('Helvetica-Bold').fontSize(9.5).text(card.value, x + 5, boxY + 17, { width: boxW - 10 });
        });

        doc.y = boxY + 44;

        const cols = [
            { label: 'Farmer ID', x: 28, w: 66, align: 'left' },
            { label: 'Farmer Name', x: 96, w: 148, align: 'left' },
            { label: 'Mobile', x: 246, w: 80, align: 'left' },
            { label: 'Entries', x: 328, w: 48, align: 'right' },
            { label: 'Total Milk (L)', x: 378, w: 72, align: 'right' },
            { label: 'Avg Fat %', x: 452, w: 54, align: 'right' },
            { label: 'Avg SNF %', x: 508, w: 54, align: 'right' },
            { label: 'Total Amount', x: 564, w: 82, align: 'right' },
            { label: 'Total Paid', x: 648, w: 80, align: 'right' },
            { label: 'Due / Advance', x: 730, w: 84, align: 'right' },
        ];

        const drawHeader = () => {
            const top = doc.y;
            doc.rect(28, top, 786, 20).fill('#14532D');
            doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
            for (const c of cols) {
                doc.text(c.label, c.x + 2, top + 6, { width: c.w - 4, align: c.align });
            }
            doc.y = top + 23;
        };

        drawHeader();

        if (!rows.length) {
            doc.fillColor('#64748B').font('Helvetica').fontSize(9.5).text('No farmer milk records found for the selected date range.', 28, doc.y + 12, { width: 786, align: 'center' });
        }
        else {
            for (let i = 0; i < rows.length; i += 1) {
                const r = rows[i];
                const farmerName = String(r.name || '-');
                doc.font('Helvetica').fontSize(8);
                const nameH = doc.heightOfString(farmerName, { width: cols[1].w - 4 });
                const rowH = Math.max(18, nameH + 6);

                if (doc.y + rowH > 545) {
                    doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
                    doc.y = 28;
                    drawHeader();
                }

                const y = doc.y;
                if (i % 2 === 1) {
                    doc.rect(28, y - 2, 786, rowH).fill('#F8FAFC');
                }
                const bal = Number((Number(r.totalAmount || 0) - Number(r.totalPaid || 0)).toFixed(2));
                const balLabel = bal < -0.009
                    ? `Rs.${Math.abs(bal).toFixed(2)} Adv`
                    : bal > 0.009
                        ? `Rs.${bal.toFixed(2)} Due`
                        : 'Rs.0.00';

                doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(7.8).text(String(r.farmerCode || '-'), cols[0].x + 2, y, { width: cols[0].w - 4, align: 'left' });
                doc.fillColor('#1F2937').font('Helvetica-Bold').text(farmerName, cols[1].x + 2, y, { width: cols[1].w - 4, align: 'left' });
                doc.font('Helvetica').fontSize(7.5).text(String(r.phone || '-'), cols[2].x + 2, y, { width: cols[2].w - 4, align: 'left' });
                doc.text(String(r.entriesCount || 0), cols[3].x + 2, y, { width: cols[3].w - 4, align: 'right' });
                doc.font('Helvetica-Bold').text(Number(r.totalLitres || 0).toFixed(2), cols[4].x + 2, y, { width: cols[4].w - 4, align: 'right' });
                doc.font('Helvetica').text(`${Number(r.avgFat || 0).toFixed(2)}%`, cols[5].x + 2, y, { width: cols[5].w - 4, align: 'right' });
                doc.text(`${Number(r.avgSnf || 0).toFixed(2)}%`, cols[6].x + 2, y, { width: cols[6].w - 4, align: 'right' });
                doc.font('Helvetica-Bold').fillColor('#166534').text(`Rs.${Number(r.totalAmount || 0).toFixed(2)}`, cols[7].x + 2, y, { width: cols[7].w - 4, align: 'right' });
                doc.font('Helvetica').fillColor('#1F2937').text(`Rs.${Number(r.totalPaid || 0).toFixed(2)}`, cols[8].x + 2, y, { width: cols[8].w - 4, align: 'right' });
                doc.font('Helvetica-Bold').fillColor(bal > 0.009 ? '#B91C1C' : bal < -0.009 ? '#B45309' : '#166534').text(balLabel, cols[9].x + 2, y, { width: cols[9].w - 4, align: 'right' });
                doc.y = y + rowH;
            }

            if (doc.y + 24 > 560) {
                doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
                doc.y = 28;
            }
            const totY = doc.y + 2;
            doc.rect(28, totY, 786, 21).fill('#DCFCE7');
            doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(7.8);
            doc.text(`GRAND TOTAL (${totalFarmers} Farmers)`, cols[0].x + 2, totY + 6, { width: 290 });
            doc.text(String(totalEntries), cols[3].x + 2, totY + 6, { width: cols[3].w - 4, align: 'right' });
            doc.text(totalLitres.toFixed(2), cols[4].x + 2, totY + 6, { width: cols[4].w - 4, align: 'right' });
            doc.text(`${avgFat.toFixed(2)}%`, cols[5].x + 2, totY + 6, { width: cols[5].w - 4, align: 'right' });
            doc.text(`${avgSnf.toFixed(2)}%`, cols[6].x + 2, totY + 6, { width: cols[6].w - 4, align: 'right' });
            doc.text(`Rs.${totalAmount.toFixed(2)}`, cols[7].x + 2, totY + 6, { width: cols[7].w - 4, align: 'right' });
            doc.text(`Rs.${totalPaid.toFixed(2)}`, cols[8].x + 2, totY + 6, { width: cols[8].w - 4, align: 'right' });
            doc.text(
                netBalance < -0.009
                    ? `Rs.${Math.abs(netBalance).toFixed(2)} Adv`
                    : `Rs.${netBalance.toFixed(2)} Due`,
                cols[9].x + 2,
                totY + 6,
                { width: cols[9].w - 4, align: 'right' }
            );
        }

        doc.end();
    });
}
function buildAllCustomersLedgerPdfBuffer(params) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({ size: 'A4', layout: 'landscape', margin: 28 });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const rows = Array.isArray(params.customers) ? params.customers : [];
        const totalCustomers = rows.length;
        const totalDue = rows.reduce((s, r) => s + Math.max(0, Number(r.outstanding || 0)), 0);
        const totalAdvance = rows.reduce((s, r) => s + Math.max(0, -Number(r.outstanding || 0)), 0);
        const totalPurchaseAll = rows.reduce((s, r) => s + Number(r.totalPurchase || 0), 0);
        const totalPaidAll = rows.reduce((s, r) => s + Number(r.totalPaid || 0), 0);
        const netBalance = Number((totalDue - totalAdvance).toFixed(2));

        const orgTitle = String(params.orgName || 'SUDDHANTA DAIRY').toUpperCase();
        doc.fillColor('#166534').font('Helvetica-Bold').fontSize(15).text(`${orgTitle} — ALL CUSTOMERS LEDGER SUMMARY`, 28, 28);
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(
            `${params.locationName ? `Center: ${params.locationName}  |  ` : ''}${params.periodLabel ? `Period: ${params.periodLabel}  |  ` : ''}Sorted by Highest Purchase  |  Total Customers: ${totalCustomers}  |  Generated: ${new Date().toLocaleString('en-IN')}`,
            28,
            47
        );

        const boxY = 63;
        const boxW = 152;
        const boxGap = 6;
        const cards = [
            { label: 'TOTAL CUSTOMERS', value: String(totalCustomers) },
            { label: 'TOTAL PURCHASES', value: `Rs.${totalPurchaseAll.toFixed(2)}` },
            { label: 'TOTAL PAID / ADV', value: `Rs.${totalPaidAll.toFixed(2)}` },
            { label: 'TOTAL PENDING DUE', value: `Rs.${totalDue.toFixed(2)}` },
            { label: 'TOTAL ADVANCE HELD', value: `Rs.${totalAdvance.toFixed(2)}` },
        ];
        cards.forEach((card, i) => {
            const x = 28 + i * (boxW + boxGap);
            doc.rect(x, boxY, boxW, 34).fill('#F0FDF4').strokeColor('#BBF7D0').lineWidth(0.5).stroke();
            doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(6.5).text(card.label, x + 6, boxY + 6, { width: boxW - 12 });
            doc.fillColor(i === 3 && totalDue > 0 ? '#B91C1C' : '#14532D').font('Helvetica-Bold').fontSize(10).text(card.value, x + 6, boxY + 17, { width: boxW - 12 });
        });

        doc.y = boxY + 44;

        const cols = [
            { label: '#', x: 28, w: 28, align: 'left' },
            { label: 'Customer Name', x: 58, w: 128, align: 'left' },
            { label: 'Mobile', x: 188, w: 74, align: 'left' },
            { label: 'Products Purchased', x: 264, w: 250, align: 'left' },
            { label: 'Total Purchase', x: 516, w: 78, align: 'right' },
            { label: 'Total Paid', x: 596, w: 72, align: 'right' },
            { label: 'Balance (Due/Adv)', x: 670, w: 92, align: 'right' },
            { label: 'Status', x: 764, w: 50, align: 'center' },
        ];

        const drawHeader = () => {
            const top = doc.y;
            doc.rect(28, top, 786, 20).fill('#14532D');
            doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
            for (const c of cols) {
                doc.text(c.label, c.x + 2, top + 6, { width: c.w - 4, align: c.align });
            }
            doc.y = top + 23;
        };

        drawHeader();

        if (!rows.length) {
            doc.fillColor('#64748B').font('Helvetica').fontSize(9.5).text('No customers found.', 28, doc.y + 14, { width: 786, align: 'center' });
        }
        else {
            for (let i = 0; i < rows.length; i += 1) {
                const r = rows[i];
                const nameText = String(r.name || '-');
                const productsText = String(r.productsText || '-');
                doc.font('Helvetica').fontSize(7.4);
                const nameH = doc.heightOfString(nameText, { width: cols[1].w - 4 });
                const prodH = doc.heightOfString(productsText, { width: cols[3].w - 4 });
                const rowH = Math.max(18, nameH + 5, prodH + 5);
                if (doc.y + rowH > 545) {
                    doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
                    doc.y = 28;
                    drawHeader();
                }
                const y = doc.y;
                if (i % 2 === 1) {
                    doc.rect(28, y - 2, 786, rowH).fill('#F8FAFC');
                }
                const bal = Number(r.outstanding || 0);
                const balText = bal < -0.009
                    ? `Rs.${Math.abs(bal).toFixed(2)} Adv`
                    : bal > 0.009
                        ? `Rs.${bal.toFixed(2)} Due`
                        : 'Rs.0.00';
                const statusText = bal < -0.009 ? 'ADV' : bal > 0.009 ? 'DUE' : 'CLEAR';

                doc.fillColor('#64748B').font('Helvetica').fontSize(7.4).text(String(i + 1), cols[0].x + 2, y, { width: cols[0].w - 4, align: 'left' });
                doc.fillColor('#1F2937').font('Helvetica-Bold').fontSize(7.8).text(nameText, cols[1].x + 2, y, { width: cols[1].w - 4, align: 'left' });
                doc.font('Helvetica').fontSize(7.4).text(String(r.phone || '-'), cols[2].x + 2, y, { width: cols[2].w - 4, align: 'left' });
                doc.fillColor('#334155').fontSize(7.2).text(productsText, cols[3].x + 2, y, { width: cols[3].w - 4, align: 'left' });
                doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(7.8).text(`Rs.${Number(r.totalPurchase || 0).toFixed(2)}`, cols[4].x + 2, y, { width: cols[4].w - 4, align: 'right' });
                doc.fillColor('#166534').font('Helvetica').fontSize(7.5).text(`Rs.${Number(r.totalPaid || 0).toFixed(2)}`, cols[5].x + 2, y, { width: cols[5].w - 4, align: 'right' });
                doc.font('Helvetica-Bold').fillColor(bal > 0.009 ? '#B91C1C' : bal < -0.009 ? '#B45309' : '#166534').text(balText, cols[6].x + 2, y, { width: cols[6].w - 4, align: 'right' });
                doc.fontSize(7).text(statusText, cols[7].x + 2, y, { width: cols[7].w - 4, align: 'center' });
                doc.y = y + rowH;
            }

            if (doc.y + 24 > 560) {
                doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
                doc.y = 28;
            }
            const totY = doc.y + 2;
            doc.rect(28, totY, 786, 21).fill('#DCFCE7');
            doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(7.8);
            doc.text(`GRAND TOTAL (${totalCustomers} Customers)`, cols[0].x + 2, totY + 6, { width: 420 });
            doc.text(`Rs.${totalPurchaseAll.toFixed(2)}`, cols[4].x + 2, totY + 6, { width: cols[4].w - 4, align: 'right' });
            doc.text(`Rs.${totalPaidAll.toFixed(2)}`, cols[5].x + 2, totY + 6, { width: cols[5].w - 4, align: 'right' });
            doc.text(
                netBalance < -0.009
                    ? `Rs.${Math.abs(netBalance).toFixed(2)} Adv`
                    : `Rs.${netBalance.toFixed(2)} Due`,
                cols[6].x + 2,
                totY + 6,
                { width: cols[6].w - 4, align: 'right' }
            );
            doc.text(`Due:${totalDue.toFixed(0)}`, cols[7].x + 2, totY + 6, { width: cols[7].w - 4, align: 'center' });
        }

        doc.end();
    });
}
