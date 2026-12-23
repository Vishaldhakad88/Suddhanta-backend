"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateUpiQrDataUrl = generateUpiQrDataUrl;
exports.buildInvoicePdfBuffer = buildInvoicePdfBuffer;
exports.buildLedgerStatementPdfBuffer = buildLedgerStatementPdfBuffer;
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
        doc.fillColor('#166534').fontSize(17).font('Helvetica-Bold').text('SUDDHANTA DAIRY — CUSTOMER STATEMENT & ITEM HISTORY');
        doc.fillColor('#1F2937').fontSize(9.5).font('Helvetica').text(`Location: ${params.shopName}`);
        doc.text(`Customer: ${params.customerName} (${params.customerPhone})`);
        doc.text(`Period: ${params.periodLabel || 'All Recorded Dates'}  |  Generated: ${new Date().toLocaleString('en-IN')}`);
        const balVal = Number(params.outstanding || 0);
        doc.font('Helvetica-Bold').fillColor(balVal < 0 ? '#166534' : balVal > 0 ? '#B91C1C' : '#1F2937').text(
            balVal < 0
                ? `Current Advance Balance (Pre-Paid): Rs.${Math.abs(balVal).toFixed(2)}`
                : `Current Outstanding Balance: Rs.${balVal.toFixed(2)}`
        );
        doc.moveDown(0.8);

        const productSummary = Array.isArray(params.productSummary) ? params.productSummary : [];
        if (productSummary.length > 0) {
            ensureSpace(65);
            doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(11).text('Product-wise Total Purchased', 40, doc.y);
            doc.moveDown(0.3);
            const pTop = doc.y;
            doc.rect(40, pTop, 515, 20).fill('#14532D');
            doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5);
            doc.text('Product', 46, pTop + 6, { width: 220 });
            doc.text('Total Quantity', 270, pTop + 6, { width: 110, align: 'right' });
            doc.text('Bills', 385, pTop + 6, { width: 55, align: 'right' });
            doc.text('Total Amount', 445, pTop + 6, { width: 102, align: 'right' });
            doc.y = pTop + 24;
            for (let idx = 0; idx < productSummary.length; idx += 1) {
                const p = productSummary[idx];
                const rowH = Math.max(17, doc.heightOfString(String(p.productName || '-'), { width: 220 }) + 5);
                ensureSpace(rowH);
                const rowY = doc.y;
                if (idx % 2 === 1) {
                    doc.rect(40, rowY - 2, 515, rowH).fill('#F8FAFC');
                }
                doc.fillColor('#1F2937').font('Helvetica').fontSize(8.5);
                doc.text(String(p.productName || '-'), 46, rowY, { width: 220 });
                doc.font('Helvetica-Bold').text(`${p.totalQuantity} ${p.unit}`, 270, rowY, { width: 110, align: 'right' });
                doc.font('Helvetica').text(String(p.billsCount || 0), 385, rowY, { width: 55, align: 'right' });
                doc.font('Helvetica-Bold').fillColor('#166534').text(`Rs.${Number(p.totalAmount || 0).toFixed(2)}`, 445, rowY, { width: 102, align: 'right' });
                doc.y = rowY + rowH;
            }
            doc.moveDown(0.8);
        }

        const purchaseHistory = Array.isArray(params.purchaseHistory) ? params.purchaseHistory : [];
        if (purchaseHistory.length > 0) {
            ensureSpace(70);
            doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(11).text('Date-wise Item Purchase History', 40, doc.y);
            doc.moveDown(0.3);
            const drawHistHeader = () => {
                const hTop = doc.y;
                doc.rect(40, hTop, 515, 20).fill('#F0FDF4');
                doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(8.5);
                doc.text('Date', 45, hTop + 6, { width: 72 });
                doc.text('Bill / Order #', 120, hTop + 6, { width: 85 });
                doc.text('Items Taken', 210, hTop + 6, { width: 210 });
                doc.text('Mode', 425, hTop + 6, { width: 55 });
                doc.text('Total', 485, hTop + 6, { width: 65, align: 'right' });
                doc.y = hTop + 24;
            };
            drawHistHeader();
            for (const ph of purchaseHistory) {
                const itemsText = ph.itemsSummaryText || '-';
                doc.font('Helvetica').fontSize(8);
                const rowH = Math.max(17, doc.heightOfString(itemsText, { width: 210 }) + 5);
                if (doc.y + rowH > 780) {
                    doc.addPage();
                    doc.y = 40;
                    drawHistHeader();
                }
                const rowY = doc.y;
                doc.fillColor('#1F2937').font('Helvetica').fontSize(8);
                doc.text(new Date(ph.date).toLocaleDateString('en-IN'), 45, rowY, { width: 72 });
                doc.font('Helvetica-Bold').text(String(ph.referenceNumber || '-'), 120, rowY, { width: 85 });
                doc.font('Helvetica').text(itemsText, 210, rowY, { width: 210 });
                doc.text(String(ph.paymentMethod || '-'), 425, rowY, { width: 55 });
                doc.font('Helvetica-Bold').fillColor('#166534').text(`Rs.${Number(ph.totalAmount || 0).toFixed(2)}`, 485, rowY, { width: 65, align: 'right' });
                doc.y = rowY + rowH;
            }
            doc.moveDown(0.8);
        }

        ensureSpace(70);
        doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(11).text('Accounting Ledger (Debit / Credit)', 40, doc.y);
        doc.moveDown(0.3);
        const drawLedgerHeader = () => {
            const topY = doc.y;
            doc.rect(40, topY, 515, 22).fill('#F0FDF4');
            doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(8.5);
            doc.text('Date', 45, topY + 6, { width: 72 });
            doc.text('Type', 120, topY + 6, { width: 72 });
            doc.text('Note & Items', 196, topY + 6, { width: 174 });
            doc.text('Debit', 372, topY + 6, { width: 58, align: 'right' });
            doc.text('Credit', 432, topY + 6, { width: 58, align: 'right' });
            doc.text('Balance', 492, topY + 6, { width: 58, align: 'right' });
            doc.y = topY + 26;
        };
        drawLedgerHeader();
        for (const entry of params.entries) {
            const noteText = entry.itemsSummaryText ? `${entry.note || ''} — ${entry.itemsSummaryText}` : (entry.note || entry.referenceType || '-');
            doc.font('Helvetica').fontSize(8);
            const rowH = Math.max(17, doc.heightOfString(noteText, { width: 174 }) + 5);
            if (doc.y + rowH > 780) {
                doc.addPage();
                doc.y = 40;
                drawLedgerHeader();
            }
            const y = doc.y;
            doc.fillColor('#1F2937').font('Helvetica').fontSize(8);
            doc.text(new Date(entry.createdAt).toLocaleDateString('en-IN'), 45, y, { width: 72 });
            doc.text(entry.entryType, 120, y, { width: 72 });
            doc.text(noteText, 196, y, { width: 174 });
            doc.text(entry.debitAmount ? `Rs.${entry.debitAmount.toFixed(2)}` : '-', 372, y, { width: 58, align: 'right' });
            doc.text(entry.creditAmount ? `Rs.${entry.creditAmount.toFixed(2)}` : '-', 432, y, { width: 58, align: 'right' });
            const bal = Number(entry.balanceAfter || 0);
            doc.text(`Rs.${Math.abs(bal).toFixed(2)}${bal < 0 ? ' Adv' : bal > 0 ? ' Due' : ''}`, 492, y, { width: 58, align: 'right' });
            doc.y = y + rowH;
        }
        doc.end();
    });
}
