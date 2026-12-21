/**
 * Automatic push notifications for new content. Each helper is fire-and-forget: it never delays or breaks the
 * request that triggered it (see services/push.js notifyLater). Text is given in English, Gujarati and Hindi.
 */
const { notifyLater } = require('./push');

const T = {
  notice: { en: 'New notice', gu: 'નવી નોટિસ', hi: 'नई सूचना' },
  test: { en: 'New test available', gu: 'નવો ટેસ્ટ ઉપલબ્ધ છે', hi: 'नया टेस्ट उपलब्ध है' },
  material: { en: 'New study material', gu: 'નવું અભ્યાસ સાહિત્ય', hi: 'नई अध्ययन सामग्री' },
  live: { en: 'Live class scheduled', gu: 'લાઇવ ક્લાસ નક્કી થયો', hi: 'लाइव क्लास निर्धारित' },
  assignment: { en: 'New assignment', gu: 'નવું અસાઇનમેન્ટ', hi: 'नया असाइनमेंट' },
  fee: { en: 'Payment received', gu: 'ચુકવણી મળી', hi: 'भुगतान प्राप्त हुआ' },
  event: { en: 'New event', gu: 'નવો કાર્યક્રમ', hi: 'नया कार्यक्रम' },
  exam: { en: 'Exam scheduled', gu: 'પરીક્ષા નક્કી થઈ', hi: 'परीक्षा निर्धारित' },
  holiday: { en: 'Holiday', gu: 'રજા', hi: 'अवकाश' },
  doubtReply: { en: 'Your doubt has a reply', gu: 'તમારા પ્રશ્નનો જવાબ આવ્યો', hi: 'आपके प्रश्न का उत्तर आया' },
  doubtNew: { en: 'New doubt from a student', gu: 'વિદ્યાર્થીનો નવો પ્રશ્ન', hi: 'छात्र का नया प्रश्न' },
};

/** Localized title of a content item (l10n object or plain string) */
const name = (t) => (typeof t === 'string' ? { en: t, gu: t, hi: t } : { en: t?.en || t?.gu || t?.hi || '', gu: t?.gu || t?.en || '', hi: t?.hi || t?.en || '' });
const target = (batch) => (batch ? { kind: 'batch', batch } : { kind: 'all' });
const by = (req) => req?.user?._id;

const notice = (doc, req) => {
  if (doc.isPublished === false || (doc.publishAt && new Date(doc.publishAt) > new Date(Date.now() + 60000))) return;
  notifyLater({ type: 'notice', title: T.notice, body: name(doc.title), target: doc.audience === 'batch' && doc.batch ? target(doc.batch) : { kind: 'all' }, data: { route: 'notice', id: String(doc._id) }, createdBy: by(req) });
};
const test = (doc, req) => notifyLater({ type: 'test', title: T.test, body: name(doc.title), target: target(doc.batch), data: { route: 'test', id: String(doc._id) }, createdBy: by(req) });
const material = (doc, req) => {
  if (doc.isPublished === false) return;
  notifyLater({ type: 'material', title: T.material, body: name(doc.title), target: target(doc.batch), data: { route: 'material', id: String(doc._id) }, createdBy: by(req) });
};
const live = (doc, req) => notifyLater({ type: 'live', title: T.live, body: name(doc.title), target: target(doc.batch), data: { route: 'live', id: String(doc._id) }, createdBy: by(req) });
const assignment = (doc, req) => {
  if (doc.status !== 'published') return;
  notifyLater({
    type: 'assignment', title: T.assignment, body: name(doc.title),
    target: doc.students?.length ? { kind: 'students', students: doc.students } : target(doc.batch),
    data: { route: 'assignment', id: String(doc._id) }, createdBy: by(req),
  });
};
const fee = (studentId, amount, receiptNo) =>
  notifyLater({
    type: 'fee', title: T.fee,
    body: { en: `₹${amount} received. Receipt ${receiptNo || ''}`.trim(), gu: `₹${amount} મળ્યા. રસીદ ${receiptNo || ''}`.trim(), hi: `₹${amount} प्राप्त. रसीद ${receiptNo || ''}`.trim() },
    target: { kind: 'students', students: [studentId] }, data: { route: 'fees' },
  });

/** Calendar events (lectures, exams, holidays...) created by staff */
const event = (doc, req) => {
  if (doc.startAt && new Date(doc.startAt) < new Date()) return; // nothing to announce for a past date
  const title = doc.type === 'exam' ? T.exam : doc.type === 'holiday' ? T.holiday : T.event;
  notifyLater({ type: doc.type === 'exam' ? 'exam' : 'event', title, body: name(doc.title), target: target(doc.batch), data: { route: 'calendar', id: String(doc._id) }, createdBy: by(req) });
};
/** A teacher / admin answered a doubt: tell that student */
const doubtReply = (doubt, req) =>
  notifyLater({ type: 'doubt', title: T.doubtReply, body: name(doubt.title), target: { kind: 'students', students: [doubt.student] }, data: { route: 'doubt', id: String(doubt._id) }, createdBy: by(req) });

module.exports = { notice, test, material, live, assignment, fee, event, doubtReply };
