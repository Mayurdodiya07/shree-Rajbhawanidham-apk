/**
 * Material issue slip (PDF): what one student received in one go, with signature lines for the student and the
 * office, and the in-app acknowledgement when the student has confirmed it. Uses the fee receipt's PDF helpers.
 */
const PDFDocument = require('pdfkit');
const { write, money, fmtDate, INSTITUTE, MAROON, GOLD, INK, MUTED } = require('./receipt');

const TYPE = { book: 'Book', printed_notes: 'Printed notes', study_material: 'Study material', other: 'Other' };
const STATUS = { issued: 'Issued', partially_returned: 'Part returned', returned: 'Returned', cancelled: 'Cancelled' };
const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '-';

/**
 * @param lines BookIssue documents of one slip (same student), item populated with type
 */
const sendSlip = (res, lines, { download = false } = {}) => {
  const first = lines[0];
  const doc = new PDFDocument({ size: 'A5', margin: 28, info: { Title: `Material issue slip ${first.slipNo}`, Author: INSTITUTE } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="Issue-slip-${first.slipNo.replace(/[^\w-]+/g, '-')}.pdf"`);
  doc.pipe(res);

  const W = doc.page.width;
  const H = doc.page.height;
  const L = 28;
  const R = W - 28;

  doc.rect(14, 14, W - 28, H - 28).lineWidth(1.2).strokeColor(GOLD).stroke();
  doc.rect(14, 14, W - 28, 62).fill(MAROON);
  write(doc, INSTITUTE, L, 24, { size: 14, bold: true, color: '#ffffff' });
  write(doc, 'Books & Material Issue Slip', L, 46, { size: 9, color: '#fde68a' });
  write(doc, first.slipNo, R - 150, 46, { size: 9, color: '#fde68a', width: 150, align: 'right' });

  let y = 92;
  [
    ['Student', first.studentName || first.student?.name || '-'],
    ['Roll no.', first.rollNo || '-'],
    ['Batch', first.batchName || '-'],
    ['Issued on', fmtDateTime(first.issuedAt)],
    ['Issued by', first.issuedByName || '-'],
  ].forEach(([k, v], i) => {
    write(doc, k, L, y + i * 17, { size: 8.5, color: MUTED });
    write(doc, v, L + 80, y + i * 17, { size: 10, bold: i === 0 });
  });

  // item table
  y = 190;
  const cols = [L, L + 22, L + 190, L + 260, L + 300];
  doc.rect(L, y, R - L, 18).fill('#fff7ed');
  ['#', 'Item', 'Type', 'Qty', 'Status'].forEach((h, i) => write(doc, h, cols[i] + 4, y + 5, { size: 8, bold: true, color: MAROON }));
  y += 22;
  let value = 0;
  lines.forEach((l, i) => {
    if (y > H - 150) return; // a slip holds ~14 lines; more is unusual (the list in the app / panel has them all)
    const title = `${l.itemTitle || '-'}${l.itemCode ? `  (${l.itemCode})` : ''}${l.kind !== 'regular' ? `  [${l.kind}]` : ''}`;
    write(doc, String(i + 1), cols[0] + 4, y, { size: 8.5 });
    write(doc, title, cols[1] + 4, y, { size: 8.5, width: cols[2] - cols[1] - 8 });
    write(doc, TYPE[l.item?.type] || '-', cols[2] + 4, y, { size: 8, color: MUTED });
    write(doc, String(l.qty), cols[3] + 4, y, { size: 9, bold: true });
    write(doc, STATUS[l.status] || l.status, cols[4] + 4, y, { size: 8, color: l.status === 'cancelled' ? '#b91c1c' : INK });
    if (l.status !== 'cancelled') value += (l.unitPrice || 0) * l.qty;
    y += 20;
  });
  doc.moveTo(L, y).lineTo(R, y).lineWidth(0.5).strokeColor('#e5e7eb').stroke();
  if (value > 0) write(doc, `Value of material: ${money(value)}`, L, y + 8, { size: 9, color: INK });

  // acknowledgement
  y = H - 128;
  const ack = lines.find((l) => l.acknowledged?.at)?.acknowledged;
  if (ack) {
    doc.roundedRect(L, y, R - L, 26, 5).fill('#ecfdf5');
    write(doc, `Received and acknowledged ${ack.via === 'app' ? 'in the student app' : 'at the office'} on ${fmtDateTime(ack.at)}${ack.byName ? ` (${ack.byName})` : ''}`, L + 10, y + 9, { size: 8.5, color: '#065f46' });
  } else {
    write(doc, 'I have received the material listed above in good condition.', L, y + 9, { size: 8.5, color: INK });
  }
  y = H - 70;
  doc.moveTo(L, y).lineTo(L + 140, y).lineWidth(0.6).strokeColor('#9ca3af').stroke();
  doc.moveTo(R - 140, y).lineTo(R, y).stroke();
  write(doc, 'Student signature', L, y + 5, { size: 8, color: MUTED });
  write(doc, 'Issued by (office)', R - 140, y + 5, { size: 8, color: MUTED, width: 140, align: 'right' });
  write(doc, `Generated ${fmtDate(new Date())}`, L, H - 40, { size: 7, color: MUTED });
  doc.end();
};

module.exports = { sendSlip };
