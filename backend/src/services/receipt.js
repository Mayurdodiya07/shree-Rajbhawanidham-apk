/**
 * PDF fee receipts. One receipt per recorded payment (payments are only recorded once verified: cash entered by the
 * office, an approved UPI screenshot, or a captured Razorpay payment), so unverified money never gets a receipt.
 * The layout follows the institute's printed receipt book (maroon header, logo, "RECEIPT (પહોંચ)", candidate name,
 * fee heads, amount in words, RS. box, stamp box), with the batch's fee breakdown and GST.
 * Latin text uses Helvetica; Gujarati / Devanagari runs (student names...) switch to Noto Sans automatically.
 */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT_DIR = path.join(__dirname, '..', '..', 'node_modules', '@fontsource');
const FONTS = {
  gu: path.join(FONT_DIR, 'noto-sans-gujarati', 'files', 'noto-sans-gujarati-gujarati-400-normal.woff'),
  guB: path.join(FONT_DIR, 'noto-sans-gujarati', 'files', 'noto-sans-gujarati-gujarati-700-normal.woff'),
  hi: path.join(FONT_DIR, 'noto-sans-devanagari', 'files', 'noto-sans-devanagari-devanagari-400-normal.woff'),
  hiB: path.join(FONT_DIR, 'noto-sans-devanagari', 'files', 'noto-sans-devanagari-devanagari-700-normal.woff'),
};
const LOGO = path.join(__dirname, '..', '..', 'assets', 'logo.png');
const STAMP = path.join(__dirname, '..', '..', 'assets', 'stamp_blue.png'); // institute seal in stamp-pad blue
const MAROON = '#7f1d1d';
const GOLD = '#b8860b';
const INK = '#1f2937';
const MUTED = '#6b7280';
const TINT = '#fdf2f2';

const INSTITUTE = 'Shri Rajbhavani Saraswati Dham';
const INSTITUTE_GU = 'શ્રી રાજભવાની સરસ્વતી ધામ';
const PARENT_GU = 'શ્રી રાજપૂત ક્ષત્રિય મહાપરિષદ, ગુજરાત સંચાલિત';
const PARENT_EN = 'C/O SHRI RAJPUT KSHATRIYA MAHAPARISHAD';

/* ---------- text helpers ---------- */
const script = (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 0x0a80 && c <= 0x0aff) return 'gu';
  if (c >= 0x0900 && c <= 0x097f) return 'hi';
  return 'la';
};
/** Splits text into runs of one script so each run can use a font that has its glyphs */
const runs = (text) => {
  const out = [];
  for (const ch of String(text ?? '')) {
    const s = /\s/.test(ch) && out.length ? out[out.length - 1].s : script(ch);
    if (out.length && out[out.length - 1].s === s) out[out.length - 1].t += ch;
    else out.push({ s, t: ch });
  }
  return out;
};
const fontFor = (s, bold) => (s === 'gu' ? (bold ? FONTS.guB : FONTS.gu) : s === 'hi' ? (bold ? FONTS.hiB : FONTS.hi) : bold ? 'Helvetica-Bold' : 'Helvetica');

/**
 * The PDF library's shaper crashes on a few Gujarati syllables (e.g. "અંકે": anusvara over a vowel letter) in the Noto
 * fonts. Measuring first finds those; they are then drawn without above-base mark positioning, which only nudges the
 * dot and keeps the receipt working for every name.
 */
const SAFE = { features: { abvm: false } };
const shapeOpts = (doc, t) => {
  try {
    doc.widthOfString(t);
    return {};
  } catch {
    return SAFE;
  }
};
const measure = (doc, text, { size = 10, bold = false } = {}) => {
  doc.fontSize(size);
  return runs(text).reduce((w, p) => {
    doc.font(fontFor(p.s, bold));
    return w + doc.widthOfString(p.t, shapeOpts(doc, p.t));
  }, 0);
};

/** Writes text that may mix English and Gujarati / Hindi. width + align work for one-script text and for 'center' / 'right'. */
const write = (doc, text, x, y, { size = 10, bold = false, color = INK, width, align } = {}) => {
  const parts = runs(text);
  doc.fillColor(color).fontSize(size);
  if (!parts.length) return;
  if (parts.length === 1) {
    doc.font(fontFor(parts[0].s, bold));
    doc.text(parts[0].t, x, y, { width, align, lineBreak: !!width, ...shapeOpts(doc, parts[0].t) });
    return;
  }
  let sx = x;
  if (width && (align === 'center' || align === 'right')) {
    const w = measure(doc, text, { size, bold });
    sx = align === 'center' ? x + (width - w) / 2 : x + width - w;
    doc.fontSize(size);
  }
  parts.forEach((p, i) => {
    doc.font(fontFor(p.s, bold));
    const o = shapeOpts(doc, p.t);
    if (i === 0) doc.text(p.t, sx, y, { continued: true, lineBreak: false, ...o });
    else doc.text(p.t, { continued: i < parts.length - 1, lineBreak: false, ...o });
  });
};

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '-');
const MODES = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', online: 'Online (Razorpay)' };

/** 125000 -> "One Lakh Twenty Five Thousand Rupees Only" (Indian numbering) */
const inWords = (num) => {
  const n = Math.round(Number(num) || 0);
  if (!n) return 'Zero Rupees Only';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x) => (x < 20 ? a[x] : `${b[Math.floor(x / 10)]}${x % 10 ? ` ${a[x % 10]}` : ''}`);
  const three = (x) => `${x >= 100 ? `${a[Math.floor(x / 100)]} Hundred${x % 100 ? ' ' : ''}` : ''}${x % 100 ? two(x % 100) : ''}`;
  const parts = [];
  const crore = Math.floor(n / 1e7);
  const lakh = Math.floor((n % 1e7) / 1e5);
  const thousand = Math.floor((n % 1e5) / 1e3);
  const rest = n % 1e3;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  return `${parts.join(' ')} Rupees Only`;
};

/** Running totals up to and including this payment (for "paid so far / balance after this payment") */
const totalsAt = (fee, payment) => {
  const ordered = [...fee.payments].sort((x, y) => new Date(x.date) - new Date(y.date) || String(x._id).localeCompare(String(y._id)));
  let paid = 0;
  for (const p of ordered) {
    paid += p.amount;
    if (String(p._id) === String(payment._id)) break;
  }
  const net = fee.netAmount ?? Math.max((fee.totalAmount || 0) - (fee.discount || 0), 0);
  return { net, paid, balance: Math.max(net - paid, 0) };
};

/**
 * Fee breakdown rows for the table: the heads saved on the fee (copied from the batch when it was made); for older
 * records, the batch's current heads if they still add up to this fee; otherwise one "Course fee" line.
 */
const feeLines = (fee, batchHeads) => {
  const fromHeads = (heads) =>
    heads.map((h) => {
      const amount = Number(h.amount) || 0;
      const total = Math.round(amount * (1 + (h.gstRate || 0) / 100));
      return { name: h.name, amount, gstRate: h.gstRate || 0, gst: total - amount, total };
    });
  if (fee.heads?.length) return fromHeads(fee.heads);
  if (batchHeads?.length) {
    const lines = fromHeads(batchHeads);
    if (lines.reduce((s, l) => s + l.total, 0) === fee.totalAmount) return lines;
  }
  return [{ name: 'Course fee', amount: fee.totalAmount || 0, gstRate: 0, gst: 0, total: fee.totalAmount || 0 }];
};

/**
 * Draws the receipt of one payment on `doc` (A4 portrait).
 * fee: populated with student (name rollNo phone email) and batch (name feeHeads); settings: the admin's App settings.
 */
const drawReceipt = (doc, fee, payment, settings = {}) => {
  const W = doc.page.width;
  const L = 36;
  const R = W - 36;
  const CW = R - L;

  // outer frame
  doc.rect(18, 18, W - 36, doc.page.height - 36).lineWidth(1.4).strokeColor(MAROON).stroke();

  /* ---- header band: logo + names, like the printed book ---- */
  const HB = 118;
  doc.rect(18, 18, W - 36, HB).fill(MAROON);
  doc.circle(L + 42, 18 + HB / 2, 43).fill('#ffffff');
  if (fs.existsSync(LOGO)) doc.image(LOGO, L + 2, 18 + HB / 2 - 40, { width: 80, height: 80 });
  const TX = L + 96;
  const TW = R - TX;
  write(doc, PARENT_GU, TX, 30, { size: 10, color: '#fde68a', width: TW, align: 'center' });
  write(doc, `${INSTITUTE_GU} - ગાંધીનગર`, TX, 46, { size: 21, bold: true, color: '#ffffff', width: TW, align: 'center' });
  write(doc, 'SHRI RAJBHAVANI SARASWATI DHAM, GANDHINAGAR', TX, 82, { size: 9.5, bold: true, color: '#fde68a', width: TW, align: 'center' });
  const sub = [settings.receiptAddress, settings.gstin ? `GSTIN: ${settings.gstin}` : ''].filter(Boolean).join('   |   ');
  if (sub) write(doc, sub, TX, 98, { size: 8.5, color: '#fef3c7', width: TW, align: 'center' });

  /* ---- title + receipt no / date ---- */
  let y = 18 + HB + 18;
  write(doc, 'RECEIPT (પહોંચ)', L, y, { size: 16, bold: true, color: MAROON });
  write(doc, `પહોંચ નંબર / Receipt No.:  ${payment.receiptNo || '-'}`, L + CW / 2, y, { size: 10, bold: true, width: CW / 2, align: 'right' });
  write(doc, `DATE:  ${fmtDate(payment.date)}`, L + CW / 2, y + 16, { size: 10, width: CW / 2, align: 'right' });

  /* ---- candidate details ---- */
  y += 42;
  const st = fee.student || {};
  doc.roundedRect(L, y, CW, 66, 6).lineWidth(0.8).strokeColor(MAROON).stroke();
  write(doc, 'ઉમેદવારનું પૂરું નામ / Candidate name', L + 12, y + 10, { size: 8.5, color: MUTED });
  write(doc, st.name || '-', L + 12, y + 23, { size: 13, bold: true });
  const facts = [['Roll no.', st.rollNo || '-'], ['Mobile', st.phone || '-'], ['Batch', fee.batch?.name || '-']];
  facts.forEach(([k, v], i) => {
    const fx = L + 12 + i * ((CW - 24) / 3);
    write(doc, k, fx, y + 44, { size: 8, color: MUTED });
    write(doc, v, fx + 44, y + 43, { size: 9.5, bold: true });
  });

  /* ---- fee breakdown table ---- */
  y += 84;
  const lines = feeLines(fee, fee.batch?.feeHeads);
  const anyGst = lines.some((l) => l.gstRate);
  const cols = anyGst
    ? [['#', 24, 'left'], ['વિગત / Particulars', CW - 24 - 90 - 60 - 80 - 90, 'left'], ['Amount', 90, 'right'], ['GST %', 60, 'right'], ['GST', 80, 'right'], ['Total', 90, 'right']]
    : [['#', 24, 'left'], ['વિગત / Particulars', CW - 24 - 110, 'left'], ['Amount', 110, 'right']];
  const cell = (vals, ry, opts = {}) => {
    let cx = L;
    vals.forEach((v, i) => {
      const [, w, align] = cols[i];
      write(doc, v, cx + 8, ry, { size: 9.5, width: w - 16, align, ...opts });
      cx += w;
    });
  };
  doc.rect(L, y, CW, 22).fill(MAROON);
  cell(cols.map((c) => c[0]), y + 6, { color: '#ffffff', bold: true, size: 9 });
  y += 22;
  lines.forEach((l, i) => {
    if (i % 2) doc.rect(L, y, CW, 22).fill(TINT);
    cell(anyGst ? [String(i + 1), l.name, money(l.amount), l.gstRate ? `${l.gstRate}%` : '-', l.gstRate ? money(l.gst) : '-', money(l.total)] : [String(i + 1), l.name, money(l.total)], y + 6);
    y += 22;
  });
  const gross = lines.reduce((s, l) => s + l.total, 0);
  const summary = [];
  if (fee.discount) summary.push(['Less: discount', `- ${money(fee.discount)}`, false]);
  summary.push(['કુલ રકમ / Total course fee', money(Math.max(gross - (fee.discount || 0), 0)), true]);
  doc.moveTo(L, y).lineTo(R, y).lineWidth(0.8).strokeColor(MAROON).stroke();
  summary.forEach(([k, v, strong]) => {
    write(doc, k, L + 8, y + 6, { size: 9.5, bold: strong, width: CW - 130, align: 'right' });
    write(doc, v, R - 120, y + 6, { size: 10, bold: strong, width: 112, align: 'right', color: strong ? MAROON : INK });
    y += 20;
  });
  doc.rect(L, y - 22 * lines.length - 20 * summary.length - 22, CW, 22 * lines.length + 20 * summary.length + 22).lineWidth(0.8).strokeColor(MAROON).stroke();
  if (anyGst) {
    const gstSum = lines.reduce((s, l) => s + l.gst, 0);
    const half = Math.round((gstSum / 2) * 100) / 100;
    write(doc, `GST included in the course fee: ${money(gstSum)} (CGST ${money(half)} + SGST ${money(gstSum - half)})`, L, y + 6, { size: 8, color: MUTED });
    y += 16;
  }

  /* ---- this payment ---- */
  y += 16;
  doc.roundedRect(L, y, CW, 92, 8).fill('#fff7ed');
  write(doc, 'આ પહોંચની રકમ / Amount received', L + 14, y + 10, { size: 9, color: MUTED });
  doc.roundedRect(L + 14, y + 26, 190, 40, 20).lineWidth(1.4).strokeColor(MAROON).stroke();
  write(doc, 'RS.', L + 30, y + 38, { size: 13, bold: true, color: MAROON });
  write(doc, Number(payment.amount || 0).toLocaleString('en-IN'), L + 62, y + 35, { size: 18, bold: true, color: MAROON });
  write(doc, 'અંકે રૂપિયા શબ્દોમાં / In words', L + 222, y + 26, { size: 8.5, color: MUTED });
  write(doc, inWords(payment.amount), L + 222, y + 39, { size: 10.5, bold: true, width: R - L - 236 });
  const pay = [`Mode: ${MODES[payment.mode] || payment.mode || '-'}`, payment.reference ? `Ref.: ${payment.reference}` : ''].filter(Boolean).join('     ');
  write(doc, pay, L + 14, y + 74, { size: 9 });

  /* ---- paid so far / balance ---- */
  y += 106;
  const t = totalsAt(fee, payment);
  [['Course fee (net)', money(t.net)], ['Paid till this receipt', money(t.paid)], ['Balance after this receipt', money(t.balance)]].forEach(([k, v], i) => {
    const x = L + i * (CW / 3);
    write(doc, k, x, y, { size: 8.5, color: MUTED });
    write(doc, v, x, y + 13, { size: 12, bold: true, color: i === 2 && t.balance > 0 ? '#b45309' : INK });
  });
  if (payment.note) write(doc, `Note: ${payment.note}`, L, y + 36, { size: 8.5, color: MUTED, width: CW });

  /* ---- stamp / signature, like the book ---- */
  // the seal is printed about 40 mm wide, like the rubber stamp
  y += 56;
  const SEAL = 104;
  const sx = R - 150 + (150 - SEAL) / 2;
  if (fs.existsSync(STAMP)) doc.image(STAMP, sx, y, { width: SEAL, height: SEAL });
  else doc.rect(sx, y, SEAL, SEAL).lineWidth(0.8).strokeColor(MAROON).stroke();
  write(doc, INSTITUTE_GU, R - 230, y + SEAL + 8, { size: 10.5, bold: true, color: MAROON, width: 230, align: 'right' });
  write(doc, PARENT_EN, R - 260, y + SEAL + 26, { size: 8, bold: true, color: INK, width: 260, align: 'right' });
  write(doc, 'This is a computer-generated receipt for a verified payment.', L, y + SEAL + 12, { size: 7.5, color: MUTED });
  write(doc, `Generated ${fmtDate(new Date())}`, L, y + SEAL + 25, { size: 7.5, color: MUTED });
};

/**
 * Streams the receipt PDF of one payment.
 * @param res  express response
 * @param fee  Fee document populated with student (name rollNo phone email) and batch (name feeHeads)
 * @param payment one element of fee.payments
 */
const sendReceipt = async (res, fee, payment, { download = false } = {}) => {
  const settings = (await require('../models').Setting.findOne({ key: 'app' }).lean())?.value || {};
  const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: `Fee receipt ${payment.receiptNo || ''}`, Author: INSTITUTE } });
  const file = `Receipt-${String(payment.receiptNo || payment._id).replace(/[^\w-]+/g, '-')}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${file}"`);
  doc.pipe(res);
  drawReceipt(doc, fee, payment, settings);
  doc.end();
};

// the PDF helpers are shared with the book issue slip (services/bookSlip.js)
module.exports = { sendReceipt, drawReceipt, inWords, totalsAt, write, money, fmtDate, INSTITUTE, MAROON, GOLD, INK, MUTED };
