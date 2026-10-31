const { AUTO_TYPES } = require('../models');

/** Questions that may go into an online test: switched on, published, and markable by the app */
const usableFilter = () => ({
  isActive: { $ne: false },
  status: { $nin: ['draft', 'reviewed'] },
  type: { $in: AUTO_TYPES },
});

const round2 = (n) => Math.round(n * 100) / 100;
const text = (v) => (v && typeof v === 'object' ? { en: v.en, gu: v.gu, hi: v.hi } : v);
const named = (doc) => (doc && doc._id ? { _id: String(doc._id), name: text(doc.name) } : undefined);

/** Frozen copy of a question (incl. answer key) so later edits never change an old test or result */
const snapshotQuestion = (q, pick = {}) => {
  const marks = pick.marks != null ? Number(pick.marks) : q.marks != null ? q.marks : 1;
  const negative = pick.negative != null ? Number(pick.negative) : q.negativeMarks || 0;
  return {
    q: String(q._id),
    section: pick.section || 0,
    type: q.type || 'mcq',
    marks,
    negative,
    difficulty: q.difficulty,
    subject: named(q.subject),
    chapter: named(q.chapter),
    topic: named(q.topic),
    subtopic: named(q.subtopic),
    question: text(q.question),
    passage: text(q.passage),
    image: q.image,
    options: (q.options || []).map(text),
    correctIndex: q.correctIndex,
    correctIndexes: q.correctIndexes || [],
    answers: q.answers || [],
    pairs: (q.pairs || []).map((p) => ({ left: text(p.left), right: text(p.right) })),
    explanation: text(q.explanation),
    source: q.source,
  };
};

const shuffled = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const SHUFFLE_OPTION_TYPES = ['mcq', 'multi', 'passage', 'image'];

/** What a student sees while attempting: no answer key. Options keep their original index `i` so answers stay unambiguous after shuffling. */
const studentQuestion = (it, { shuffleOptions }) => {
  const base = { _id: it.q, section: it.section || 0, type: it.type, question: it.question, passage: it.passage, image: it.image, marks: it.marks, negative: it.negative };
  if (it.type === 'match') {
    return { ...base, lefts: it.pairs.map((p) => p.left), rights: shuffled(it.pairs.map((p, i) => ({ id: i, text: p.right }))) };
  }
  if (it.type === 'fill') return base;
  let opts = it.options.map((o, i) => ({ i, ...o }));
  if (shuffleOptions && SHUFFLE_OPTION_TYPES.includes(it.type)) opts = shuffled(opts);
  return { ...base, options: opts };
};

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Mark one answer. Returns { status: correct|wrong|skipped, marks } - wrong answers lose `negative`. */
const gradeItem = (it, value) => {
  const blank =
    value === undefined || value === null || value === '' || (Array.isArray(value) && value.every((v) => v === null || v === undefined));
  if (blank) return { status: 'skipped', marks: 0 };
  let ok = false;
  if (it.type === 'multi') {
    const given = [...new Set((Array.isArray(value) ? value : [value]).map(Number))].sort();
    const right = [...new Set(it.correctIndexes.map(Number))].sort();
    ok = given.length === right.length && given.every((v, i) => v === right[i]);
  } else if (it.type === 'fill') {
    ok = it.answers.some((a) => norm(a) === norm(value));
  } else if (it.type === 'match') {
    ok = Array.isArray(value) && value.length === it.pairs.length && value.every((v, i) => Number(v) === i);
  } else {
    ok = Number(value) === it.correctIndex;
  }
  return ok ? { status: 'correct', marks: it.marks } : { status: 'wrong', marks: -it.negative };
};

/** Value as stored/echoed: normalise what the client sent for this question type */
const cleanValue = (it, raw) => {
  if (raw === undefined || raw === null) return undefined;
  if (it.type === 'multi') return Array.isArray(raw) ? raw.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < it.options.length) : undefined;
  if (it.type === 'match') return Array.isArray(raw) ? it.pairs.map((_, i) => (Number.isInteger(Number(raw[i])) && raw[i] !== null ? Number(raw[i]) : null)) : undefined;
  if (it.type === 'fill') return String(raw).slice(0, 300);
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n < it.options.length ? n : undefined;
};

/** The right answer in a readable form for the review screen */
const correctView = (it) => {
  if (it.type === 'multi') return { correctIndexes: it.correctIndexes };
  if (it.type === 'fill') return { answers: it.answers };
  if (it.type === 'match') return { pairs: it.pairs };
  return { correctIndex: it.correctIndex };
};

/** Roll review rows (one per question) up by subject / chapter / topic. Accuracy = correct / attempted. */
const analyze = (reviews) => {
  const groups = { subject: new Map(), chapter: new Map(), topic: new Map() };
  for (const r of reviews) {
    for (const key of ['subject', 'chapter', 'topic']) {
      const ref = r[key];
      const id = ref ? String(ref._id) : 'none';
      const row = groups[key].get(id) || { _id: ref ? ref._id : null, name: ref ? ref.name : null, total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0, maxMarks: 0 };
      row.total += 1;
      row[r.status] += 1;
      row.marks += r.awarded || 0;
      row.maxMarks += r.max || 0;
      groups[key].set(id, row);
    }
  }
  const fin = (m) =>
    [...m.values()].map((x) => {
      const attempted = x.correct + x.wrong;
      return { ...x, marks: round2(x.marks), maxMarks: round2(x.maxMarks), accuracy: attempted ? Math.round((x.correct / attempted) * 100) : 0, weak: x.total >= 2 && (attempted ? x.correct / attempted < 0.5 : true) };
    });
  return { bySubject: fin(groups.subject), byChapter: fin(groups.chapter), byTopic: fin(groups.topic) };
};

module.exports = { analyze, usableFilter, snapshotQuestion, studentQuestion, gradeItem, cleanValue, correctView, round2, shuffled };
