import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useRelationOptions } from '../components/form/FormFields';
import { ChartColumn, ExternalLink, Eye, Plus, Settings2, Trash2 } from 'lucide-react';
import ResourcePage from '../components/ResourcePage';
import PopupDisplayEditor, { POPUP_DISPLAY_DEFAULTS } from '../components/PopupDisplayEditor';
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
  { name: 'canManageBooks', labelKey: 'books.staffAccess', hintKey: 'books.staffAccessHint', type: 'checkbox', default: false, span: 2 },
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
  {
    name: 'totalFee', labelKey: 'f.totalFee', type: 'custom', default: 0,
    render: ({ values, value, set }) => <CourseFeeInput heads={values.feeHeads} value={value} onChange={set} />,
  },
  f('description', 'description', 'textarea'),
  { name: 'feeHeads', labelKey: 'bat.feeHeads', type: 'custom', span: 2, default: [], render: ({ value, set }) => <FeeHeadsEditor value={value} onChange={set} /> },
  { name: 'examName', labelKey: 'bat.examName', type: 'text', span: 2 },
  { name: 'banner', labelKey: 'bat.banner', type: 'file', image: true, accept: 'image/*', span: 2, crop: ['banner', 'wide', 'square'] },
  { name: 'courseDetails', labelKey: 'bat.courseDetails', type: 'textarea', rows: 5, span: 2 },
  { name: 'teachers', labelKey: 'mod.teachers', type: 'custom', span: 2, default: [], render: ({ value, set }) => <TeacherPicker value={value} onChange={set} /> },
];

/* ---------- course fee + fee breakdown (heads) ---------- */
const GST_RATES = [0, 5, 12, 18, 28];
const headTotal = (h) => Math.round((Number(h.amount) || 0) * (1 + (Number(h.gstRate) || 0) / 100));
const headsTotal = (heads) => (heads || []).reduce((sum, h) => sum + headTotal(h), 0);

/** One course fee typed by hand, or (when a breakdown exists) the breakdown's total, read-only. The server works it out the same way. */
function CourseFeeInput({ heads, value, onChange }) {
  const { t } = useTranslation();
  if (heads?.length) {
    return (
      <div>
        <div className="input bg-slate-50 font-semibold text-slate-900">{fmtMoney(headsTotal(heads))}</div>
        <p className="mt-1 text-xs text-slate-500">{t('bat.feeFromHeads')}</p>
      </div>
    );
  }
  return <input className="input" type="number" min={0} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;
}

function FeeHeadsEditor({ value, onChange }) {
  const { t } = useTranslation();
  const heads = Array.isArray(value) ? value : [];
  const update = (i, patch) => onChange(heads.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="mb-3 text-xs text-slate-500">{t('bat.feeHeadsHint')}</p>
      {heads.length > 0 && (
        <div className="mb-1 hidden grid-cols-[1fr_8rem_7rem_7rem_2rem] gap-2 px-1 text-xs font-medium text-slate-500 sm:grid">
          <span>{t('bat.headName')}</span><span>{t('bat.headAmount')}</span><span>{t('bat.gst')}</span><span className="text-right">Total</span><span />
        </div>
      )}
      <div className="space-y-2">
        {heads.map((h, i) => (
          <div key={i} className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_8rem_7rem_7rem_2rem]">
            <input className="input col-span-2 sm:col-span-1" value={h.name || ''} placeholder="Academic fee" onChange={(e) => update(i, { name: e.target.value })} />
            <input className="input" type="number" min={0} value={h.amount ?? ''} placeholder="3000" onChange={(e) => update(i, { amount: e.target.value === '' ? '' : Number(e.target.value) })} />
            <select className="input" value={h.gstRate || 0} onChange={(e) => update(i, { gstRate: Number(e.target.value) })}>
              {GST_RATES.map((r) => <option key={r} value={r}>{r ? `${r}% GST` : t('bat.noGst')}</option>)}
            </select>
            <span className="text-right text-sm font-semibold text-slate-800">{fmtMoney(headTotal(h))}</span>
            <button type="button" className="icon-btn hover:text-red-600" aria-label={t('common.delete')} onClick={() => onChange(heads.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange([...heads, { name: '', amount: '', gstRate: 0 }])}>
          <Plus className="h-4 w-4" /> {t('bat.addHead')}
        </button>
        {heads.length > 0 && (
          <span className="text-sm text-slate-600">{t('bat.headsTotal')}: <b className="text-slate-900">{fmtMoney(headsTotal(heads))}</b></span>
        )}
      </div>
    </div>
  );
}

/** Teachers in charge of a batch: admins choose, everyone else sees the names (the API ignores changes from teachers) */
function TeacherPicker({ value, onChange }) {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const staff = useRelationOptions('/staff', { role: 'teacher', limit: 100 });
  const ids = (value || []).map((x) => (x && x._id) || x);
  const names = (value || []).map((x) => x?.name).filter(Boolean);
  if (!isAdmin) return <p className="text-sm text-slate-700">{names.join(', ') || '—'}</p>;
  const teachers = staff.rows.filter((s) => s.role === 'teacher');
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {teachers.map((s) => (
          <label key={s._id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm hover:bg-orange-50">
            <input type="checkbox" checked={ids.includes(s._id)} onChange={(e) => onChange(e.target.checked ? [...ids, s._id] : ids.filter((x) => x !== s._id))} />
            {s.name}
          </label>
        ))}
        {!teachers.length && <span className="text-sm text-slate-500">—</span>}
      </div>
      <p className="mt-1 text-xs text-slate-500">{t('mod.teachersHint')}</p>
    </div>
  );
}

export function BatchesPage() {
  const navigate = useNavigate();
  return (
    <ResourcePage
      titleKey="nav.batches" subKey="sub.batches" endpoint="/batches" fields={batchFields}
      filters={[{ name: 'status', labelKey: 'f.status', optionsGroup: 'status', options: ['upcoming', 'active', 'completed'] }]}
      columns={() => [
        {
          key: 'name',
          headerKey: 'f.name',
          render: (r) => (
            <button type="button" className="flex items-center gap-3 text-left" onClick={() => navigate(`/batches/${r._id}/setup`)}>
              {r.banner ? <img src={fileUrl(r.banner)} alt="" className="h-9 w-14 shrink-0 rounded-md object-cover ring-1 ring-slate-200" /> : <span className="h-9 w-14 shrink-0 rounded-md bg-slate-100" />}
              <span className="min-w-0">
                <span className="block font-medium text-slate-900 hover:text-brand-700">{r.name}</span>
                {r.examName && <span className="block truncate text-xs text-slate-500">{r.examName}</span>}
              </span>
            </button>
          ),
        },
        { key: 'code', headerKey: 'f.code', render: (r) => r.code || '—' },
        { key: 'start', headerKey: 'f.startDate', render: (r) => fmtDate(r.startDate) },
        { key: 'end', headerKey: 'f.endDate', render: (r) => fmtDate(r.endDate) },
        { key: 'capacity', headerKey: 'f.capacity', render: (r) => r.capacity },
        { key: 'totalFee', headerKey: 'f.totalFee', render: (r) => (r.totalFee ? fmtMoney(r.totalFee) : '—') },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.status} /> },
      ]}
      rowActions={(r) => (
        <button type="button" className="icon-btn hover:text-brand-700" onClick={() => navigate(`/batches/${r._id}/setup`)} title="Batch setup" aria-label="Batch setup">
          <Settings2 className="h-4 w-4" />
        </button>
      )}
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
  f('allowDownload', 'allowDownload', 'checkbox', { default: false, hintKey: 'f.allowDownloadHint' }),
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
const NOTICE_TARGETS = ['none', 'fees', 'tests', 'study', 'roadmap', 'current_affairs', 'events', 'ai_tutor'];
const noticeFields = [
  f('title', 'title', 'l10n', { required: true }),
  f('body', 'body', 'l10n', { multiline: true, rows: 3 }),
  sel('priority', 'priority', ['normal', 'important', 'urgent'], { default: 'normal', required: true }),
  sel('audience', 'audience', ['all', 'batch'], { default: 'all', required: true }),
  rel('batch', batchRel, { visible: (v) => v.audience === 'batch', required: true }),
  f('publishAt', 'publishAt', 'datetime-local'),
  f('attachmentUrl', 'attachment', 'url', { placeholder: 'https://…' }),
  sel('target', 'noticeTarget', NOTICE_TARGETS, { default: 'none', label: 'openPage', hintKey: 'f.openPageHint' }),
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
        { key: 'target', headerKey: 'f.openPage', render: (r) => t(`enums.noticeTarget.${r.target || 'none'}`) },
        { key: 'date', headerKey: 'f.publishAt', render: (r) => fmtDateTime(r.publishAt) },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isPublished ? 'published' : 'draft'} /> },
      ]}
    />
  );
}

/* ---------- Events ---------- */
const EVENT_TYPES = ['lecture', 'exam', 'holiday', 'important', 'guest_lecture', 'mock_interview', 'daf_session', 'workshop', 'mentorship', 'test', 'other'];
const eventFields = [
  f('title', 'title', 'l10n', { required: true }),
  sel('type', 'eventType', EVENT_TYPES, { optionsGroup: 'eventType', default: 'guest_lecture', required: true, label: 'type' }),
  f('speaker', 'speaker'),
  f('startAt', 'startAt', 'datetime-local', { required: true }),
  f('endAt', 'endAt', 'datetime-local'),
  f('allDay', 'allDay', 'checkbox'),
  sel('remindMinutes', 'remind', ['none', '15', '30', '60', '180', '1440'], { optionsGroup: 'remind', default: 'none', label: 'remind' }),
  f('venue', 'venue'),
  f('link', 'link', 'url', { placeholder: 'https://…' }),
  rel('material', { endpoint: '/materials', label: (r, l) => loc(r.title, l) }, { label: 'eventMaterial', hintKey: 'f.eventMaterialHint' }),
  rel('liveClass', { endpoint: '/live-classes', label: (r, l) => `${loc(r.title, l)} · ${fmtDateTime(r.scheduledAt)}` }, { label: 'eventLiveClass', hintKey: 'f.eventLiveClassHint' }),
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


/* ---------- Launch pop-ups (shown when the student app opens) ---------- */
const POPUP_TARGETS = ['none', 'fees', 'tests', 'study', 'roadmap', 'current_affairs', 'events', 'ai_tutor', 'live', 'downloads'];
const popupFields = [
  f('title', 'title', 'l10n', { required: true }),
  f('image', 'popupImage', 'file', { image: true, accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp', hintKey: 'f.popupImageHint' }),
  f('link', 'bannerLink', 'text', { placeholder: 'https://…' }),
  sel('target', 'noticeTarget', POPUP_TARGETS, { default: 'none', label: 'openPage', hintKey: 'f.popupTargetHint' }),
  sel('frequency', 'popupFrequency', ['daily', 'every_open', 'once'], { default: 'daily', label: 'popupFrequency' }),
  rel('batch', batchRel, { hintKey: 'pop.batchHint' }),
  f('order', 'order', 'number', { default: 0 }),
  f('startsAt', 'startsOn', 'date'),
  f('endsAt', 'endsOn', 'date'),
  f('isActive', 'active', 'checkbox', { default: true }),
  {
    name: 'display', labelKey: 'pop.section', type: 'custom', span: 2, default: { ...POPUP_DISPLAY_DEFAULTS },
    render: ({ values, value, set }) => <PopupDisplayEditor value={value} set={set} image={values.image} title={values.title?.en} />,
  },
];

export function PopupsPage() {
  return (
    <ResourcePage
      titleKey="nav.popups" subKey="sub.popups" endpoint="/popups" sort="order" fields={popupFields} formSize="lg"
      rowName={(r, l) => loc(r.title, l)}
      columns={({ lang, t }) => [
        {
          key: 'popup', headerKey: 'f.title',
          render: (r) => (
            <div className="flex items-center gap-3">
              {r.image ? <img src={fileUrl(r.image)} alt="" className="h-16 w-12 rounded-lg bg-slate-900/5 object-contain" /> : <span className="h-16 w-12 rounded-lg bg-slate-100" />}
              <p className="max-w-xs truncate font-medium text-slate-900">{loc(r.title, lang)}</p>
            </div>
          ),
        },
        { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || t('common.all') },
        { key: 'freq', headerKey: 'f.popupFrequency', render: (r) => t(`enums.popupFrequency.${r.frequency || 'daily'}`) },
        { key: 'window', headerKey: 'f.schedule', render: (r) => (r.startsAt || r.endsAt ? `${fmtDate(r.startsAt)} → ${fmtDate(r.endsAt)}` : '—') },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isActive ? 'active' : 'inactive'} /> },
      ]}
    />
  );
}

/* ---------- Live classes (schedule + stream link; plays inside the student app) ---------- */
const liveFields = [
  f('title', 'title', 'l10n', { required: true }),
  rel('subject', subjectRel),
  rel('batch', batchRel),
  f('instructor', 'instructor', 'text'),
  f('scheduledAt', 'liveStart', 'datetime-local', { required: true }),
  f('endsAt', 'liveEnd', 'datetime-local'),
  f('streamUrl', 'streamUrl', 'text', { placeholder: 'https://www.youtube.com/watch?v=…', hintKey: 'f.streamUrlHint' }),
  f('thumbnail', 'thumbnail', 'file', { image: true, accept: 'image/*' }),
  rel('recording', { endpoint: '/materials', label: (r, l) => loc(r.title, l) }, { label: 'liveRecording', hintKey: 'f.liveRecordingHint' }),
  sel('state', 'liveState', ['auto', 'live', 'ended', 'cancelled'], { default: 'auto', label: 'liveState', hintKey: 'f.liveStateHint' }),
  f('description', 'description', 'textarea', { rows: 2 }),
  f('isPublished', 'published', 'checkbox', { default: true }),
];

export function LiveClassesPage() {
  return (
    <ResourcePage
      titleKey="nav.live" subKey="sub.live" endpoint="/live-classes" sort="-scheduledAt" fields={liveFields} formSize="lg"
      rowName={(r, l) => loc(r.title, l)}
      filters={[
        { name: 'batch', labelKey: 'f.batch', relation: batchRel },
        { name: 'subject', labelKey: 'f.subject', relation: subjectRel },
      ]}
      columns={({ lang, t }) => [
        { key: 'title', headerKey: 'f.title', render: (r) => <LText value={r.title} lang={lang} /> },
        { key: 'subject', headerKey: 'f.subject', render: (r) => (r.subject ? loc(r.subject.name, lang) : '—') },
        { key: 'batch', headerKey: 'f.batch', render: (r) => r.batch?.name || t('common.all') },
        { key: 'when', headerKey: 'f.liveStart', render: (r) => fmtDateTime(r.scheduledAt) },
        { key: 'state', headerKey: 'f.liveState', render: (r) => <Badge tone={r.state === 'live' ? 'red' : r.state === 'cancelled' ? 'slate' : 'blue'}>{t(`enums.liveState.${r.state || 'auto'}`)}</Badge> },
        { key: 'status', headerKey: 'f.status', render: (r) => <EnumBadge value={r.isPublished ? 'published' : 'draft'} /> },
      ]}
    />
  );
}

/* ---------- Banners / offers (student app home slider) ---------- */
const bannerFields = [
  f('title', 'title', 'l10n', { required: true }),
  f('subtitle', 'subtitle', 'l10n'),
  f('image', 'image', 'file', { image: true, accept: 'image/*', crop: ['banner', 'wide', 'square'], hintKey: 'plus.crop.bannerHint' }),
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
