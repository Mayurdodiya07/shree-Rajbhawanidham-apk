import { useNavigate } from 'react-router-dom';
import { ChartColumn, ExternalLink, Eye } from 'lucide-react';
import ResourcePage from '../components/ResourcePage';
import QuestionPicker from '../components/form/QuestionPicker';
import { Avatar, Badge, EnumBadge } from '../components/ui';
import { fileUrl } from '../api/client';
import { fmtDate, fmtDateTime, fmtMoney, loc } from '../utils/format';
import { fmtPhone, normalizePhone } from '../utils/phone';

/* ---------- shared bits ---------- */
const batchRel = { endpoint: '/batches', label: (r) => r.name };
const subjectRel = { endpoint: '/subjects', label: (r, l) => loc(r.name, l) };
const studentRel = { endpoint: '/students', label: (r) => `${r.name}${r.rollNo ? ` · ${r.rollNo}` : r.phone ? ` · ${fmtPhone(r.phone)}` : ''}` };

const ACTIVE = ['active', 'inactive'];
const LANGS = ['en', 'gu', 'hi'];
const PAPERS = ['PRELIMS_GS', 'CSAT', 'GS1', 'GS2', 'GS3', 'GS4', 'ESSAY', 'GUJARATI', 'ENGLISH', 'INTERVIEW', 'OTHER'];
const MAINS_PAPERS = ['ESSAY', 'GS1', 'GS2', 'GS3', 'GS4', 'GUJARATI', 'ENGLISH'];

const f = (name, labelKey, type = 'text', extra = {}) => ({ name, labelKey: `f.${labelKey || name}`, type, ...extra });
const sel = (name, group, values, extra = {}) => f(name, extra.label || name, 'select', { optionsGroup: group, options: values, ...extra });
const rel = (name, relation, extra = {}) => f(name, extra.label || name, 'relation', { relation, ...extra });

const Person = ({ name, sub }) => (
  <div className="flex items-center gap-3">
    <Avatar name={name} />
    <div className="min-w-0">
      <p className="truncate font-medium text-slate-900">{name}</p>
      {sub && <p className="truncate text-xs text-slate-500">{sub}</p>}
    </div>
  </div>
);

const LText = ({ value, lang }) => (
  <div className="max-w-xs">
    <p className="truncate font-medium text-slate-900" title={loc(value, lang)}>{loc(value, lang)}</p>
  </div>
);

/* ---------- Students ---------- */
export const studentFields = [
  f('name', 'name', 'text', { required: true }),
  f('phone', 'phone', 'tel'),
  f('email', 'email', 'email'),
  f('password', 'password', 'password', { requiredCreate: true, hintKey: 'f.passwordHint' }),
  rel('batch', batchRel),
  sel('language', 'language', LANGS, { default: 'gu' }),
  sel('gender', 'gender', ['male', 'female', 'other'], { emptyLabel: '—' }),
  f('dob', 'dob', 'date'),
  f('college', 'college'),
  f('course', 'course'),
  f('city', 'city'),
  f('guardianName', 'guardianName'),
  f('guardianPhone', 'guardianPhone', 'tel'),
  f('address', 'address', 'textarea', { rows: 2 }),
  sel('status', 'status', ACTIVE, { default: 'active', required: true }),
];

const studentImport = {
  endpoint: '/students',
  filename: 'students-template.csv',
  columns: ['name', 'phone', 'email', 'password', 'college', 'city'],
  sample: [['Rajdeep Jadeja', '9876543210', 'rajdeep@example.com', 'Student@123', 'Gujarat University', 'Gandhinagar']],
  extraFields: [rel('batch', batchRel)],
  mapRow: (r, d) => ({
    name: r.name, phone: normalizePhone(r.phone), email: r.email, college: r.college, city: r.city,
    password: r.password || 'Student@123', batch: d.batch || undefined,
  }),
};

export function StudentsPage() {
  const navigate = useNavigate();
  return (
    <ResourcePage
      titleKey="nav.students" subKey="sub.students" endpoint="/students" fields={studentFields} importConfig={studentImport} formSize="lg"
      summaryItems={[
        { key: 'entered', labelKey: 'dr.entered', tone: 'brand' },
        { key: 'active', labelKey: 'dr.active', tone: 'green' },
        { key: 'inactive', labelKey: 'dr.inactive', tone: 'amber' },
        { key: 'left', labelKey: 'dr.left', hintKey: 'dr.leftHint', tone: 'red' },
      ]}
      filters={[
        { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ACTIVE },
        { name: 'batch', labelKey: 'f.batch', relation: batchRel },
        { name: 'language', labelKey: 'f.language', optionsGroup: 'language', options: LANGS },
      ]}
      columns={() => [
        { key: 'name', headerKey: 'f.name', render: (r) => <Person name={r.name} sub={r.rollNo} /> },
        { key: 'contact', headerKey: 'f.contact', render: (r) => (<div><p className="tabular-nums">{r.phone ? fmtPhone(r.phone) : '—'}</p><p className="text-xs text-slate-500">{r.email}</p></div>) },
        { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || '—' },
        { key: 'college', headerKey: 'f.college', render: (r) => (<div><p>{r.college || '—'}</p><p className="text-xs text-slate-500">{r.city}</p></div>) },
        { key: 'language', headerKey: 'f.language', render: (r) => <Badge tone="gold">{r.language?.toUpperCase()}</Badge> },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
        { key: 'joined', headerKey: 'f.joined', render: (r) => fmtDate(r.createdAt) },
      ]}
      rowActions={(r) => (
        <button type="button" className="icon-btn hover:text-brand-700" onClick={() => navigate(`/students/${r._id}`)} aria-label="View">
          <Eye className="h-4 w-4" />
        </button>
      )}
    />
  );
}

/* ---------- Staff ---------- */
const staffFields = [
  f('name', 'name', 'text', { required: true }),
  f('phone', 'phone', 'tel'),
  f('email', 'email', 'email'),
  f('password', 'password', 'password', { requiredCreate: true, hintKey: 'f.passwordHint' }),
  sel('role', 'role', ['teacher', 'admin'], { default: 'teacher', required: true }),
  sel('status', 'status', ACTIVE, { default: 'active', required: true }),
];

export function StaffPage() {
  return (
    <ResourcePage
      titleKey="nav.staff" subKey="sub.staff" endpoint="/staff" fields={staffFields} canWrite
      filters={[
        { name: 'role', labelKey: 'f.role', optionsGroup: 'role', options: ['admin', 'teacher'] },
        { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ACTIVE },
      ]}
      columns={() => [
        { key: 'name', headerKey: 'f.name', render: (r) => <Person name={r.name} sub={r.email} /> },
        { key: 'phone', headerKey: 'f.phone', render: (r) => (r.phone ? <span className="tabular-nums">{fmtPhone(r.phone)}</span> : '—') },
        { key: 'role', headerKey: 'f.role', render: (r) => <EnumBadge group="role" value={r.role} /> },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
        { key: 'last', headerKey: 'f.lastLogin', render: (r) => fmtDateTime(r.lastLoginAt) },
      ]}
    />
  );
}

/* ---------- Batches ---------- */
const batchFields = [
  f('name', 'name', 'text', { required: true, span: 2 }),
  f('code', 'code'),
  sel('status', 'status', ['upcoming', 'active', 'completed'], { default: 'active', required: true }),
  f('startDate', 'startDate', 'date'),
  f('endDate', 'endDate', 'date'),
  f('capacity', 'capacity', 'number', { default: 100, min: 1 }),
  f('totalFee', 'totalFee', 'number', { default: 0, min: 0 }),
  f('description', 'description', 'textarea'),
];

export function BatchesPage() {
  return (
    <ResourcePage
      titleKey="nav.batches" subKey="sub.batches" endpoint="/batches" fields={batchFields}
      filters={[{ name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['upcoming', 'active', 'completed'] }]}
      columns={() => [
        { key: 'name', headerKey: 'f.name', render: (r) => <span className="font-medium text-slate-900">{r.name}</span> },
        { key: 'code', headerKey: 'f.code', render: (r) => r.code || '—' },
        { key: 'start', headerKey: 'f.startDate', render: (r) => fmtDate(r.startDate) },
        { key: 'end', headerKey: 'f.endDate', render: (r) => fmtDate(r.endDate) },
        { key: 'capacity', headerKey: 'f.capacity', render: (r) => r.capacity },
        { key: 'totalFee', headerKey: 'f.totalFee', render: (r) => (r.totalFee ? fmtMoney(r.totalFee) : '—') },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
      ]}
    />
  );
}

/* ---------- Subjects ---------- */
const subjectFields = [
  f('name', 'name', 'l10n', { required: true }),
  sel('paper', 'paper', PAPERS, { default: 'OTHER', required: true }),
  f('image', 'image', 'file', { image: true, accept: 'image/*' }),
  f('order', 'order', 'number', { default: 0 }),
  f('description', 'description', 'textarea', { rows: 2 }),
  f('isActive', 'isActive', 'checkbox', { default: true }),
];

export function SubjectsPage() {
  return (
    <ResourcePage
      titleKey="nav.subjects" subKey="sub.subjects" endpoint="/subjects" sort="order" fields={subjectFields}
      rowName={(r, l) => loc(r.name, l)}
      filters={[{ name: 'paper', labelKey: 'f.paper', optionsGroup: 'paper', options: PAPERS }]}
      columns={({ lang }) => [
        {
          key: 'name', headerKey: 'f.name',
          render: (r) => (
            <div className="flex items-center gap-3">
              {r.image ? <img src={fileUrl(r.image)} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <span className="h-9 w-9 rounded-lg bg-slate-100" />}
              <LText value={r.name} lang={lang} />
            </div>
          ),
        },
        { key: 'paper', headerKey: 'f.paper', render: (r) => <EnumBadge group="paper" value={r.paper} /> },
        { key: 'order', headerKey: 'f.order', render: (r) => r.order },
        { key: 'active', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isActive ? 'active' : 'inactive'} /> },
      ]}
    />
  );
}

/* ---------- Question bank ---------- */
const questionFields = [
  rel('subject', subjectRel),
  sel('difficulty', 'difficulty', ['easy', 'medium', 'hard'], { default: 'medium', required: true }),
  f('question', 'question', 'l10n', { required: true, multiline: true, rows: 3 }),
  f('options', 'options', 'options', { required: true }),
  f('explanation', 'explanation', 'l10n', { multiline: true, rows: 2 }),
  f('source', 'source'),
  f('pyqYear', 'pyqYear', 'number', { min: 1990, max: 2100 }),
  f('tags', 'tags', 'tags', { span: 2 }),
  f('isActive', 'isActive', 'checkbox', { default: true }),
];

const questionTransform = (payload) => {
  const kept = [];
  let correct = payload.correctIndex;
  payload.options.forEach((o, i) => {
    const has = o.en?.trim() || o.gu?.trim() || o.hi?.trim();
    if (has) kept.push(o);
    else if (i < payload.correctIndex) correct -= 1;
  });
  return { ...payload, options: kept, correctIndex: Math.max(0, Math.min(correct, kept.length - 1)) };
};

const questionImport = {
  endpoint: '/questions',
  filename: 'questions-template.csv',
  columns: ['lang', 'question', 'option1', 'option2', 'option3', 'option4', 'correct', 'difficulty', 'explanation'],
  sample: [
    ['en', 'Who was the founder of the Maurya dynasty?', 'Ashoka', 'Chandragupta Maurya', 'Bindusara', 'Harsha', '2', 'easy', ''],
    ['gu', 'ગુજરાતની સૌથી લાંબી નદી કઈ છે?', 'તાપી', 'સાબરમતી', 'નર્મદા', 'મહી', '3', 'medium', ''],
  ],
  extraFields: [rel('subject', subjectRel)],
  mapRow: (r, d) => {
    const lang = LANGS.includes(r.lang) ? r.lang : 'en';
    const options = [r.option1, r.option2, r.option3, r.option4].filter((o) => o && o.trim()).map((o) => ({ [lang]: o.trim() }));
    return {
      subject: d.subject || undefined,
      question: { [lang]: r.question },
      options,
      correctIndex: Math.max(0, (parseInt(r.correct, 10) || 1) - 1),
      difficulty: ['easy', 'medium', 'hard'].includes(r.difficulty) ? r.difficulty : 'medium',
      explanation: r.explanation ? { [lang]: r.explanation } : undefined,
    };
  },
};

export function QuestionsPage() {
  return (
    <ResourcePage
      titleKey="nav.questions" subKey="sub.questions" endpoint="/questions" fields={questionFields} formSize="lg"
      transform={questionTransform} importConfig={questionImport}
      rowName={(r, l) => loc(r.question, l).slice(0, 60)}
      filters={[
        { name: 'subject', labelKey: 'f.subject', relation: subjectRel },
        { name: 'difficulty', labelKey: 'f.difficulty', optionsGroup: 'difficulty', options: ['easy', 'medium', 'hard'] },
      ]}
      columns={({ lang }) => [
        {
          key: 'question', headerKey: 'f.question',
          render: (r) => (
            <div className="max-w-md">
              <p className="line-clamp-2 font-medium text-slate-900">{loc(r.question, lang)}</p>
              <p className="mt-0.5 truncate text-xs text-emerald-700">✓ {loc(r.options?.[r.correctIndex], lang)}</p>
            </div>
          ),
        },
        { key: 'subject', headerKey: 'f.subject', render: (r) => (r.subject ? loc(r.subject.name, lang) : '—') },
        { key: 'difficulty', headerKey: 'f.difficulty', render: (r) => <EnumBadge group="difficulty" value={r.difficulty} /> },
        { key: 'pyq', headerKey: 'f.pyqYear', render: (r) => r.pyqYear || '—' },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isActive ? 'active' : 'inactive'} /> },
      ]}
    />
  );
}

/* ---------- Tests ---------- */
const testFields = [
  f('title', 'title', 'l10n', { required: true }),
  sel('type', 'type', ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'], { optionsGroup: 'testType', default: 'subject', required: true }),
  sel('status', 'status', ['draft', 'published', 'closed'], { default: 'draft', required: true }),
  rel('batch', batchRel),
  rel('subject', subjectRel),
  f('schedule', 'schedule', 'section', { labelKey: 'f.schedule' }),
  f('scheduledAt', 'scheduledAt', 'datetime-local'),
  f('endsAt', 'endsAt', 'datetime-local'),
  f('marking', 'marking', 'section', { labelKey: 'f.marking' }),
  f('durationMinutes', 'duration', 'number', { default: 60, min: 1, required: true }),
  f('totalMarks', 'totalMarks', 'number', { default: 100, min: 0, required: true }),
  f('negativeMarking', 'negativeMarking', 'number', { default: 0.33, min: 0, step: 0.01, span: 2 }),
  f('instructions', 'instructions', 'l10n', { multiline: true, rows: 2 }),
  f('questions', 'questions', 'custom', { default: [], render: ({ value, set }) => <QuestionPicker value={value} onChange={set} /> }),
];

export function TestsPage() {
  const navigate = useNavigate();
  return (
    <ResourcePage
      titleKey="nav.tests" subKey="sub.tests" endpoint="/tests" fields={testFields} formSize="lg"
      rowName={(r, l) => loc(r.title, l)}
      filters={[
        { name: 'type', labelKey: 'f.type', optionsGroup: 'testType', options: ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'] },
        { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['draft', 'published', 'closed'] },
        { name: 'batch', labelKey: 'f.batch', relation: batchRel },
      ]}
      columns={({ lang, t }) => [
        { key: 'title', headerKey: 'f.title', render: (r) => <LText value={r.title} lang={lang} /> },
        { key: 'type', headerKey: 'f.type', render: (r) => <Badge tone="violet">{t(`enums.testType.${r.type}`)}</Badge> },
        { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || t('common.all') },
        { key: 'q', headerKey: 'f.questions', render: (r) => r.questions?.length || 0 },
        { key: 'marks', headerKey: 'f.totalMarks', render: (r) => `${r.totalMarks} / ${r.durationMinutes}m` },
        { key: 'when', headerKey: 'f.scheduledAt', render: (r) => fmtDateTime(r.scheduledAt) },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
      ]}
      rowActions={(r) => (
        <button type="button" className="icon-btn hover:text-brand-700" onClick={() => navigate(`/tests/${r._id}/results`)} title="Results" aria-label="Results">
          <ChartColumn className="h-4 w-4" />
        </button>
      )}
    />
  );
}

/* ---------- Study material ---------- */
const materialFields = [
  f('title', 'title', 'l10n', { required: true }),
  sel('type', 'type', ['pdf', 'notes', 'video', 'book', 'current_affairs', 'link'], { optionsGroup: 'materialType', default: 'pdf', required: true }),
  rel('subject', subjectRel),
  rel('batch', batchRel),
  f('url', 'fileOrUrl', 'file', { nameField: 'fileName' }),
  f('thumbnail', 'thumbnail', 'file', { image: true, accept: 'image/*' }),
  f('instructor', 'instructor', 'text'),
  f('part', 'part', 'text', { placeholder: 'Part 1 / Chapter 3' }),
  f('durationMinutes', 'duration', 'number', { min: 0 }),
  sel('language', 'lectureLang', ['en', 'gu', 'hi', 'all'], { label: 'lectureLanguage', optionsGroup: 'lectureLang' }),
  f('publishedOn', 'publishedOn', 'date'),
  f('description', 'description', 'textarea', { rows: 2 }),
  f('isPublished', 'published', 'checkbox', { default: true }),
];

export function MaterialsPage() {
  return (
    <ResourcePage
      titleKey="nav.materials" subKey="sub.materials" endpoint="/materials" fields={materialFields} formSize="lg"
      rowName={(r, l) => loc(r.title, l)}
      filters={[
        { name: 'type', labelKey: 'f.type', optionsGroup: 'materialType', options: ['pdf', 'notes', 'video', 'book', 'current_affairs', 'link'] },
        { name: 'subject', labelKey: 'f.subject', relation: subjectRel },
        { name: 'batch', labelKey: 'f.batch', relation: batchRel },
      ]}
      columns={({ lang, t }) => [
        { key: 'title', headerKey: 'f.title', render: (r) => <LText value={r.title} lang={lang} /> },
        { key: 'type', headerKey: 'f.type', render: (r) => <Badge tone="blue">{t(`enums.materialType.${r.type}`)}</Badge> },
        { key: 'subject', headerKey: 'f.subject', render: (r) => (r.subject ? loc(r.subject.name, lang) : '—') },
        { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || t('common.all') },
        {
          key: 'file', headerKey: 'f.file',
          render: (r) =>
            r.url ? (
              <a href={fileUrl(r.url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                <ExternalLink className="h-3.5 w-3.5" /> {t('common.open')}
              </a>
            ) : '—',
        },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isPublished ? 'published' : 'draft'} /> },
      ]}
    />
  );
}

/* ---------- Answer evaluation ---------- */
const evalFields = [
  rel('student', studentRel, { required: true, disabledOnEdit: true }),
  sel('paper', 'paper', MAINS_PAPERS, { default: 'GS1', required: true }),
  f('questionText', 'questionText', 'textarea', { required: true, rows: 3 }),
  f('fileUrl', 'fileOrUrl', 'file', { nameField: 'fileName' }),
  f('maxMarks', 'maxMarks', 'number', { default: 15, min: 1 }),
  f('marks', 'marks', 'number', { min: 0, step: 0.5 }),
  sel('grade', 'grade', ['A', 'B', 'C'], { emptyLabel: '—' }),
  f('feedback', 'feedback', 'textarea', { rows: 3 }),
];

export function EvaluationsPage() {
  return (
    <ResourcePage
      titleKey="nav.evaluations" subKey="sub.evaluations" endpoint="/submissions" fields={evalFields} formSize="lg"
      rowName={(r) => r.student?.name || r.paper}
      filters={[
        { name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['pending', 'evaluated'] },
        { name: 'paper', labelKey: 'f.paper', optionsGroup: 'paper', options: MAINS_PAPERS },
      ]}
      columns={() => [
        { key: 'student', headerKey: 'f.student', render: (r) => <Person name={r.student?.name || '—'} sub={r.student?.rollNo} /> },
        { key: 'paper', headerKey: 'f.paper', render: (r) => <EnumBadge group="paper" value={r.paper} /> },
        { key: 'q', headerKey: 'f.questionText', render: (r) => <p className="max-w-xs truncate">{r.questionText}</p> },
        { key: 'marks', headerKey: 'f.marks', render: (r) => (r.marks != null ? `${r.marks} / ${r.maxMarks}` : '—') },
        { key: 'grade', headerKey: 'f.grade', render: (r) => (r.grade ? <Badge tone="gold">{r.grade}</Badge> : '—') },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
        { key: 'date', headerKey: 'f.submitted', render: (r) => fmtDate(r.createdAt) },
      ]}
    />
  );
}

/* ---------- Mentor notes ---------- */
const noteFields = [
  rel('student', studentRel, { required: true, disabledOnEdit: true }),
  sel('type', 'noteType', ['progress', 'error_log', 'milestone', 'counselling'], { default: 'progress', required: true }),
  sel('milestone', 'milestone', ['year1', 'year2', 'year3', 'result'], { emptyLabel: '—', visible: (v) => v.type === 'milestone' }),
  f('date', 'date', 'date'),
  f('rating', 'rating', 'number', { min: 1, max: 5 }),
  f('note', 'note', 'textarea', { required: true, rows: 4 }),
];

export function MentorNotesPage() {
  return (
    <ResourcePage
      titleKey="nav.mentorNotes" subKey="sub.mentorNotes" endpoint="/mentor-notes" fields={noteFields} sort="-date"
      rowName={(r) => r.student?.name || ''}
      filters={[{ name: 'type', labelKey: 'f.type', optionsGroup: 'noteType', options: ['progress', 'error_log', 'milestone', 'counselling'] }]}
      columns={({ t }) => [
        { key: 'student', headerKey: 'f.student', render: (r) => <Person name={r.student?.name || '—'} sub={r.student?.rollNo} /> },
        { key: 'type', headerKey: 'f.type', render: (r) => <Badge tone="violet">{t(`enums.noteType.${r.type}`)}</Badge> },
        { key: 'note', headerKey: 'f.note', render: (r) => <p className="max-w-sm truncate">{r.note}</p> },
        { key: 'mentor', headerKey: 'f.mentor', render: (r) => r.mentor?.name || '—' },
        { key: 'rating', headerKey: 'f.rating', render: (r) => (r.rating ? `${r.rating}/5` : '—') },
        { key: 'date', headerKey: 'f.date', render: (r) => fmtDate(r.date) },
      ]}
    />
  );
}

/* ---------- Notices ---------- */
const noticeFields = [
  f('title', 'title', 'l10n', { required: true }),
  f('body', 'body', 'l10n', { multiline: true, rows: 3 }),
  sel('priority', 'priority', ['normal', 'important', 'urgent'], { default: 'normal', required: true }),
  sel('audience', 'audience', ['all', 'batch'], { default: 'all', required: true }),
  rel('batch', batchRel, { visible: (v) => v.audience === 'batch', required: true }),
  f('publishAt', 'publishAt', 'datetime-local'),
  f('attachmentUrl', 'attachment', 'url', { placeholder: 'https://…' }),
  f('isPublished', 'published', 'checkbox', { default: true }),
];

export function NoticesPage() {
  return (
    <ResourcePage
      titleKey="nav.notices" subKey="sub.notices" endpoint="/notices" fields={noticeFields} formSize="lg" sort="-publishAt"
      rowName={(r, l) => loc(r.title, l)}
      filters={[
        { name: 'priority', labelKey: 'f.priority', optionsGroup: 'priority', options: ['normal', 'important', 'urgent'] },
        { name: 'audience', labelKey: 'f.audience', optionsGroup: 'audience', options: ['all', 'batch'] },
      ]}
      columns={({ lang, t }) => [
        { key: 'title', headerKey: 'f.title', render: (r) => <LText value={r.title} lang={lang} /> },
        { key: 'priority', headerKey: 'f.priority', render: (r) => <EnumBadge group="priority" value={r.priority} /> },
        { key: 'audience', headerKey: 'f.audience', render: (r) => (r.audience === 'batch' ? r.batch?.name || '—' : t('enums.audience.all')) },
        { key: 'date', headerKey: 'f.publishAt', render: (r) => fmtDateTime(r.publishAt) },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isPublished ? 'published' : 'draft'} /> },
      ]}
    />
  );
}

/* ---------- Events ---------- */
const EVENT_TYPES = ['guest_lecture', 'mock_interview', 'daf_session', 'workshop', 'mentorship', 'test', 'other'];
const eventFields = [
  f('title', 'title', 'l10n', { required: true }),
  sel('type', 'eventType', EVENT_TYPES, { optionsGroup: 'eventType', default: 'guest_lecture', required: true, label: 'type' }),
  f('speaker', 'speaker'),
  f('startAt', 'startAt', 'datetime-local', { required: true }),
  f('endAt', 'endAt', 'datetime-local'),
  f('venue', 'venue'),
  f('link', 'link', 'url', { placeholder: 'https://…' }),
  rel('batch', batchRel),
  f('description', 'description', 'textarea', { rows: 3 }),
];

export function EventsPage() {
  return (
    <ResourcePage
      titleKey="nav.events" subKey="sub.events" endpoint="/events" fields={eventFields} formSize="lg" sort="-startAt"
      rowName={(r, l) => loc(r.title, l)}
      filters={[
        { name: 'type', labelKey: 'f.type', optionsGroup: 'eventType', options: EVENT_TYPES },
        { name: 'batch', labelKey: 'f.batch', relation: batchRel },
      ]}
      columns={({ lang, t }) => [
        { key: 'title', headerKey: 'f.title', render: (r) => <LText value={r.title} lang={lang} /> },
        { key: 'type', headerKey: 'f.type', render: (r) => <Badge tone="gold">{t(`enums.eventType.${r.type}`)}</Badge> },
        { key: 'speaker', headerKey: 'f.speaker', render: (r) => r.speaker || '—' },
        { key: 'start', headerKey: 'f.startAt', render: (r) => fmtDateTime(r.startAt) },
        { key: 'venue', headerKey: 'f.venue', render: (r) => r.venue || (r.link ? 'Online' : '—') },
        { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || t('common.all') },
      ]}
    />
  );
}


/* ---------- Banners / offers (student app home slider) ---------- */
const bannerFields = [
  f('title', 'title', 'l10n', { required: true }),
  f('subtitle', 'subtitle', 'l10n'),
  f('image', 'image', 'file', { image: true, accept: 'image/*' }),
  f('link', 'bannerLink', 'text', { placeholder: 'https://\u2026' }),
  rel('batch', batchRel),
  f('order', 'order', 'number', { default: 0 }),
  f('startsAt', 'startsOn', 'date'),
  f('endsAt', 'endsOn', 'date'),
  f('isActive', 'active', 'checkbox', { default: true }),
];

export function BannersPage() {
  return (
    <ResourcePage
      titleKey="nav.banners" subKey="sub.banners" endpoint="/banners" sort="order" fields={bannerFields} formSize="lg"
      rowName={(r, l) => loc(r.title, l)}
      filters={[{ name: 'batch', labelKey: 'f.batch', relation: batchRel }]}
      columns={({ lang, t }) => [
        {
          key: 'banner', headerKey: 'f.title',
          render: (r) => (
            <div className="flex items-center gap-3">
              {r.image ? <img src={fileUrl(r.image)} alt="" className="h-12 w-20 rounded-lg object-cover" /> : <span className="h-12 w-20 rounded-lg bg-slate-100" />}
              <div className="min-w-0 max-w-xs">
                <p className="truncate font-medium text-slate-900">{loc(r.title, lang)}</p>
                <p className="truncate text-xs text-slate-500">{loc(r.subtitle, lang)}</p>
              </div>
            </div>
          ),
        },
        { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || t('common.all') },
        { key: 'window', headerKey: 'f.schedule', render: (r) => (r.startsAt || r.endsAt ? `${fmtDate(r.startsAt)} \u2192 ${fmtDate(r.endsAt)}` : '\u2014') },
        { key: 'order', headerKey: 'f.order', render: (r) => r.order },
        { key: 'active', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isActive ? 'active' : 'inactive'} /> },
      ]}
    />
  );
}
