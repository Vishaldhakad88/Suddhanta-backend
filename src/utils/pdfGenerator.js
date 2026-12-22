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
        doc.fillColor('#166534').fontSize(18).font('Helvetica-Bold').text('SUDDHANTA DAIRY — CUSTOMER LEDGER STATEMENT');
        doc.fillColor('#1F2937').fontSize(10).font('Helvetica').text(`Shop: ${params.shopName}`);
        doc.text(`Customer: ${params.customerName} (${params.customerPhone})`);
        doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`);
        const balVal = Number(params.outstanding || 0);
        doc.font('Helvetica-Bold').text(balVal < 0
            ? `Current Advance Balance (Pre-Paid): Rs.${Math.abs(balVal).toFixed(2)}`
            : `Current Outstanding Balance: Rs.${balVal.toFixed(2)}`);
        doc.moveDown(1);
        let y = doc.y;
        doc.rect(40, y, 515, 22).fill('#F0FDF4');
        doc.fillColor('#14532D').font('Helvetica-Bold').fontSize(9);
        doc.text('Date', 45, y + 6, { width: 85 });
        doc.text('Type', 135, y + 6, { width: 90 });
        doc.text('Note', 230, y + 6, { width: 130 });
        doc.text('Debit', 365, y + 6, { width: 60, align: 'right' });
        doc.text('Credit', 430, y + 6, { width: 60, align: 'right' });
        doc.text('Balance', 495, y + 6, { width: 55, align: 'right' });
        y += 28;
        doc.font('Helvetica').fontSize(8.5).fillColor('#1F2937');
        for (const entry of params.entries) {
            if (y > 750) {
                doc.addPage();
                y = 40;
            }
            doc.text(new Date(entry.createdAt).toLocaleDateString('en-IN'), 45, y, { width: 85 });
            doc.text(entry.entryType, 135, y, { width: 90 });
            doc.text(entry.note || entry.referenceType || '-', 230, y, { width: 130 });
            doc.text(entry.debitAmount ? `Rs.${entry.debitAmount.toFixed(2)}` : '-', 365, y, { width: 60, align: 'right' });
            doc.text(entry.creditAmount ? `Rs.${entry.creditAmount.toFixed(2)}` : '-', 430, y, { width: 60, align: 'right' });
            const bal = Number(entry.balanceAfter || 0);
            doc.text(`Rs.${Math.abs(bal).toFixed(2)}${bal < 0 ? ' Adv' : bal > 0 ? ' Due' : ''}`, 495, y, { width: 55, align: 'right' });
            y += 18;
        }
        doc.end();
    });
}
