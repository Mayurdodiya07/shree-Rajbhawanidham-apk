const M = require('../models');
const { AIError } = require('./ai');
const tutor = require('./aiTutor');

/**
 * Admin / staff assistant: a general chat that also knows this project (how each admin-panel module works)
 * and a small live snapshot of the institute's numbers. Uses the same provider, caps and usage log as the tutor.
 */

const GUIDE = `
ADMIN PANEL GUIDE (Shri Rajbhavani Saraswati Dham, GPSC Class 1-2 coaching; admin panel + student mobile app + Node/MongoDB backend)
- Students: add/edit students, assign batch, subscription end date. Student detail page shows fees, attempts, notes. New students normally come through the app's admission form.
- Payments (QR) page: tab "Admissions" = new admission forms with documents and payment screenshot; Approve creates the student account, a password (admin can type one), a 3-year subscription and a fee record, and shows the login ID + password to share. Tab "Student payments" = offline payment proofs to approve/reject. Tab "QR" = Google Pay/PhonePe/UPI accounts shown to students.
- Fees page: fee plans, instalments, dues, collection status.
- Batches: course batches with start date and total fee. The roadmap quarter shown to a student depends on the batch start date.
- Syllabus page: Syllabus > Subject > Chapter > Topic > Subtopic (unlimited depth). New chapters/topics are Draft; students see only Published items. Drag to reorder, select topics for bulk publish/enable/disable/move/copy/delete, Import/Export CSV (Excel can save as CSV). Topics used by questions or the roadmap cannot be deleted; disable them instead.
- Roadmap (3 Years): quarters per year. Click "Plan" on a quarter to assign topics (study/revision) or practice tests to a month/week, with dates, hours and priority. The same topic can be in many periods. New topics can be added inside the picker.
- Question Bank: 11 types (single/multiple MCQ, true/false, match, fill blank, assertion-reason, statement, passage, image, descriptive, essay). Questions link to subject/chapter/topic. Status Draft -> Reviewed -> Published; only Published auto-marked types can go in tests. Descriptive/essay need manual evaluation.
- Tests: builder with Manual, Random, Mixed and Blueprint selection, sections (optional time per section), marks and negative marks per question, shuffle, attempts allowed, batch, schedule. Preview, Save draft, Publish (freezes a snapshot of every question so later edits never change old results), Duplicate. A published test cannot be changed; duplicate it.
- Reports: batch-wise, student-wise and test analysis (subject/chapter/topic accuracy, weak topics). Audit Log (admin) lists important admin actions.
- Study Material: PDFs, notes, videos, links; can be linked to a topic. Notices, Events, Banners go to the student app home. App Settings: exam date, contacts, quotes, privacy/terms.
- AI Tutor page (admin): free Gemini tier; master switch, pilot students, per-student and global limits, usage log, try-it box, AI draft questions (saved as Draft for review). The API key is only in backend/.env (GEMINI_API_KEY).
- Student app: Home, Study, Roadmap (Plan + Syllabus tabs), Tests, More (AI Tutor, fees, notices, saved, history). The phone reaches the PC backend over WiFi, so "Cannot reach server" usually means the PC IP changed and the APK must be rebuilt or the server address changed in the app.
`.trim();

const snapshot = async () => {
  const [students, expired, batches, tests, draftTests, questions, draftQ, topics, draftTopics, pendingAdm, pendingPay, fees, noteCount] = await Promise.all([
    M.User.countDocuments({ role: 'student', status: 'active' }),
    M.User.countDocuments({ role: 'student', subscriptionEnd: { $lt: new Date() } }),
    M.Batch.countDocuments(),
    M.Test.countDocuments({ status: 'published' }),
    M.Test.countDocuments({ status: 'draft' }),
    M.Question.countDocuments({ status: { $nin: ['draft', 'reviewed'] } }),
    M.Question.countDocuments({ status: { $in: ['draft', 'reviewed'] } }),
    M.Topic.countDocuments({ status: 'published' }),
    M.Topic.countDocuments({ status: 'draft' }),
    M.Admission.countDocuments({ status: 'pending' }),
    M.PaymentRequest.countDocuments({ status: 'pending' }),
    M.Fee.aggregate([{ $group: { _id: null, due: { $sum: '$dueAmount' }, paid: { $sum: '$paidAmount' } } }]),
    M.Notice.countDocuments({ isPublished: true }),
  ]);
  const f = fees[0] || { due: 0, paid: 0 };
  return `LIVE NUMBERS (now): active students ${students} (subscription expired: ${expired}); batches ${batches}; published tests ${tests}, draft tests ${draftTests}; published questions ${questions}, draft/reviewed questions ${draftQ}; published topics ${topics}, draft topics ${draftTopics}; pending admissions ${pendingAdm}; pending payment proofs ${pendingPay}; fees collected Rs ${f.paid}, pending Rs ${f.due}; published notices ${noteCount}.`;
};

const SYSTEM = (user) =>
  [
    `You are the built-in AI assistant for the admin panel of Shri Rajbhavani Saraswati Dham. You are talking to ${user.name} (${user.role}).`,
    'You can (1) explain how to do things in this admin panel and student app using the GUIDE, (2) discuss the institute numbers in LIVE NUMBERS, and (3) answer any other general question (teaching, GPSC preparation, writing notices, planning, tech help).',
    'For questions about this project use only the GUIDE and LIVE NUMBERS; if a feature is not in them, say you are not sure instead of inventing a button or page. Give short step-by-step answers.',
    'You can only talk; you cannot click, change data or send anything. Never show or ask for passwords or API keys.',
    'For general questions answer helpfully and say when you are unsure of a fact. Reply in the language the user writes in (English, Gujarati or Hindi).',
  ].join('\n');

const ask = async ({ user, message, history = [] }) => {
  const text = String(message || '').trim().slice(0, 1500);
  if (!text) throw new AIError('bad_request', 'Type a question');
  const s = await tutor.getSettings();
  const past = (Array.isArray(history) ? history : [])
    .filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.text === 'string')
    .slice(-s.maxHistory)
    .map((m) => ({ role: m.role, text: m.text.slice(0, 1500) }));
  const messages = [...past, { role: 'user', text: `${GUIDE}\n\n${await snapshot()}\n\nQUESTION:\n${text}` }];
  const out = await tutor.runLogged({ user: user._id, kind: 'admin_assistant' }, { system: SYSTEM(user), messages });
  return { answer: out.text };
};

module.exports = { ask };
