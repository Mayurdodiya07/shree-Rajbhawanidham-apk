import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Upload, X, Crop } from 'lucide-react';
import ImageCropper, { CROP_PRESETS } from './ImageCropper';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg, fileUrl } from '../../api/client';
import { cx, loc } from '../../utils/format';
import { Spinner, Toggle } from '../ui';
import { isValidPhone, normalizePhone } from '../../utils/phone';
import PhoneInput from './PhoneInput';

export const LANG_CHIPS = [
  { code: 'en', label: 'EN' },
  { code: 'gu', label: 'ગુ' },
  { code: 'hi', label: 'हि' },
];

/* ---------- relation options (cached per endpoint) ---------- */
const optionCache = new Map();
export const useRelationOptions = (endpoint, params) => {
  const key = `${endpoint}?${JSON.stringify(params || {})}`;
  const [rows, setRows] = useState(optionCache.get(key) || []);
  const [loading, setLoading] = useState(Boolean(endpoint) && !optionCache.has(key));
  useEffect(() => {
    if (!endpoint) return undefined;
    let live = true;
    api
      .get(`${endpoint}/options`, { params })
      .then((res) => {
        optionCache.set(key, res.data.data);
        if (live) setRows(res.data.data);
      })
      .catch(() => {})
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { rows, loading };
};
export const clearOptionCache = () => optionCache.clear();

export const labelOf = (t) => t;

/* ---------- individual controls ---------- */
const Select = ({ value, onChange, options, placeholder, disabled }) => (
  <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
    {placeholder !== null && <option value="">{placeholder}</option>}
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);
export { Select };

function RelationSelect({ field, value, onChange, disabled }) {
  const { t, i18n } = useTranslation();
  const { rows, loading } = useRelationOptions(field.relation.endpoint, field.relation.params);
  const options = rows.map((r) => ({ value: r._id, label: field.relation.label(r, i18n.language) }));
  return <Select value={value} onChange={onChange} options={options} disabled={disabled || loading} placeholder={loading ? t('common.loading') : t('common.select')} />;
}

export function L10nInput({ field, value = {}, onChange, rows }) {
  const { t } = useTranslation();
  const Tag = field.multiline ? 'textarea' : 'input';
  return (
    <div className="space-y-2">
      {LANG_CHIPS.map((l) => (
        <div key={l.code} className="flex items-start gap-2">
          <span
            className={cx(
              'mt-1.5 inline-flex h-6 min-w-8 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-bold',
              l.code === 'en' && field.required ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-500'
            )}
            title={t(`enums.language.${l.code}`)}
          >
            {l.label}
          </span>
          <Tag
            className="input"
            rows={field.multiline ? rows || 3 : undefined}
            value={value?.[l.code] || ''}
            placeholder={t(`enums.language.${l.code}`)}
            onChange={(e) => onChange({ ...(value || {}), [l.code]: e.target.value })}
          />
        </div>
      ))}
    </div>
  );
}

function OptionsEditor({ field, values, setValues }) {
  const { t } = useTranslation();
  const options = values.options || [];
  const correct = values.correctIndex;
  const set = (next, nextCorrect = correct) => setValues((v) => ({ ...v, options: next, correctIndex: nextCorrect }));

  return (
    <div className="space-y-2.5">
      {options.map((opt, i) => (
        <div key={i} className={cx('rounded-lg border p-2.5', correct === i ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-200')}>
          <div className="mb-2 flex items-center justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="radio"
                name="correct-option"
                checked={correct === i}
                onChange={() => set(options, i)}
                className="h-4 w-4 accent-emerald-600"
              />
              {t('f.option', { n: i + 1 })}
              {correct === i && <span className="text-xs font-semibold text-emerald-600">✓</span>}
            </label>
            {options.length > 2 && (
              <button
                type="button"
                className="icon-btn h-7 w-7 hover:text-red-600"
                onClick={() => set(options.filter((_, x) => x !== i), correct === i ? 0 : correct > i ? correct - 1 : correct)}
                aria-label={t('common.remove')}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {LANG_CHIPS.map((l) => (
              <input
                key={l.code}
                className="input"
                placeholder={t(`enums.language.${l.code}`)}
                value={opt?.[l.code] || ''}
                onChange={(e) => set(options.map((o, x) => (x === i ? { ...o, [l.code]: e.target.value } : o)))}
              />
            ))}
          </div>
        </div>
      ))}
      {options.length < 6 && (
        <button type="button" className="btn btn-outline btn-sm" onClick={() => set([...options, { en: '', gu: '', hi: '' }])}>
          <Plus className="h-4 w-4" /> {t('common.add')}
        </button>
      )}
    </div>
  );
}

function TopicsEditor({ value = [], onChange }) {
  const { t } = useTranslation();
  const update = (i, patch) => onChange(value.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-3">
      {value.map((tp, i) => (
        <div key={i} className="rounded-lg border border-slate-200 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">#{i + 1}</span>
            <button type="button" className="icon-btn h-7 w-7 hover:text-red-600" onClick={() => onChange(value.filter((_, n) => n !== i))} aria-label={t('common.remove')}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="input sm:col-span-2" placeholder={t('f.topicSubject')} value={tp.subject || ''} onChange={(e) => update(i, { subject: e.target.value })} />
            <textarea className="input" rows={2} placeholder={t('f.topicSources')} value={tp.sources || ''} onChange={(e) => update(i, { sources: e.target.value })} />
            <textarea className="input" rows={2} placeholder={t('f.topicTarget')} value={tp.target || ''} onChange={(e) => update(i, { target: e.target.value })} />
          </div>
        </div>
      ))}
      <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange([...value, { subject: '', sources: '', target: '' }])}>
        <Plus className="h-4 w-4" /> {t('common.add')}
      </button>
    </div>
  );
}

const VIDEO_FILE = /\.(mp4|m4v|webm|mkv)$/i;

function FileField({ field, values, setValues }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [cropSource, setCropSource] = useState(null); // File (new pick) or URL (re-adjust an uploaded image)
  const url = values[field.name] || '';
  const fname = field.nameField ? values[field.nameField] : '';
  const cropRatio = field.crop ? CROP_PRESETS[field.crop[0]].ratio : null;

  const onPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    // image fields shown in a fixed frame in the app: crop / fit to that frame first
    if (field.crop && file.type.startsWith('image/') && file.type !== 'image/gif') {
      setCropSource(file);
      return;
    }
    await doUpload(file);
  };

  const doUpload = async (file) => {
    const body = new FormData();
    body.append('file', file);
    setBusy(true);
    setProgress(0);
    try {
      // Lecture videos go to the large-file endpoint (up to 5 GB); no client timeout so long uploads are not cut off
      const isVideo = file.type.startsWith('video/') || VIDEO_FILE.test(file.name);
      const res = await api.post(isVideo ? '/uploads/video' : '/uploads', body, {
        timeout: 0,
        onUploadProgress: (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)),
      });
      setValues((v) => ({ ...v, [field.name]: res.data.data.url, ...(field.nameField ? { [field.nameField]: res.data.data.name } : {}) }));
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          className="input"
          placeholder="https://…"
          value={url}
          onChange={(e) => setValues((v) => ({ ...v, [field.name]: e.target.value }))}
        />
        <label className={cx('btn btn-outline shrink-0 cursor-pointer', busy && 'pointer-events-none opacity-60')}>
          {busy ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
          <span className="hidden sm:inline">{busy ? `${t('common.uploading')} ${progress}%` : t('common.upload')}</span>
          <input type="file" className="hidden" accept={field.accept} onChange={onPick} />
        </label>
      </div>
      {busy && (
        <div className="h-2 overflow-hidden rounded-full bg-orange-100" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      {url && field.image && field.crop ? (
        <div>
          {/* exactly the frame the student app shows (anything outside it is cut there) */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100" style={{ aspectRatio: String(cropRatio) }}>
            <img src={fileUrl(url)} alt="" className="h-full w-full object-cover" />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500">{t('plus.crop.asInApp')}</span>
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setCropSource(fileUrl(url))}><Crop className="h-3.5 w-3.5" /> {t('plus.crop.adjust')}</button>
          </div>
        </div>
      ) : (
        /* show the whole picture (no cropping), whatever its shape */
        url && field.image && <img src={fileUrl(url)} alt="" className="max-h-56 w-full rounded-lg border border-slate-200 bg-slate-50 object-contain" />
      )}
      {field.crop && (
        <ImageCropper
          open={!!cropSource}
          source={cropSource}
          presets={field.crop}
          onCancel={() => setCropSource(null)}
          onSkip={() => { const f0 = cropSource; setCropSource(null); doUpload(f0); }}
          onDone={(file) => { setCropSource(null); doUpload(file); }}
        />
      )}
      {url && (
        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
          <a href={fileUrl(url)} target="_blank" rel="noreferrer" className="truncate text-brand-700 hover:underline">
            {fname || url}
          </a>
          <button type="button" className="ml-2 text-slate-400 hover:text-red-600" onClick={() => setValues((v) => ({ ...v, [field.name]: '', ...(field.nameField ? { [field.nameField]: '' } : {}) }))} aria-label={t('common.remove')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- main renderer ---------- */
export function FieldRenderer({ field, values, setValues, error, isEdit }) {
  const { t } = useTranslation();
  const value = values[field.name];
  const set = (v) => setValues((s) => ({ ...s, [field.name]: v }));
  const disabled = field.disabledOnEdit && isEdit;

  const selectOptions = useMemo(() => {
    if (field.type !== 'select') return [];
    if (field.optionsGroup) return field.options.map((v) => ({ value: v, label: t(`enums.${field.optionsGroup}.${v}`, v) }));
    return field.options || [];
  }, [field, t]);

  if (field.type === 'section') {
    return <h4 className="col-span-full mt-2 border-b border-slate-100 pb-1.5 text-sm font-semibold text-slate-800">{t(field.labelKey)}</h4>;
  }

  let control;
  switch (field.type) {
    case 'textarea':
      control = <textarea className="input" rows={field.rows || 3} value={value ?? ''} onChange={(e) => set(e.target.value)} placeholder={field.placeholder} />;
      break;
    case 'select':
      control = <Select value={value} onChange={set} options={selectOptions} disabled={disabled} placeholder={field.required ? t('common.select') : field.emptyLabel ?? t('common.none')} />;
      break;
    case 'relation':
      control = <RelationSelect field={field} value={value} onChange={set} disabled={disabled} />;
      break;
    case 'checkbox':
      control = (
        <div className="flex h-[38px] items-center gap-3">
          <Toggle checked={!!value} onChange={set} />
          <span className="text-sm text-slate-600">{value ? t('common.yes') : t('common.no')}</span>
        </div>
      );
      break;
    case 'l10n':
      control = <L10nInput field={field} value={value} onChange={set} rows={field.rows} />;
      break;
    case 'options':
      control = <OptionsEditor field={field} values={values} setValues={setValues} />;
      break;
    case 'topics':
      control = <TopicsEditor value={value} onChange={set} />;
      break;
    case 'file':
      control = <FileField field={field} values={values} setValues={setValues} />;
      break;
    case 'custom':
      control = field.render({ values, setValues, value, set });
      break;
    case 'tel':
      control = <PhoneInput value={value ?? ''} onChange={set} disabled={disabled} />;
      break;
    default:
      control = (
        <input
          className="input"
          type={field.type || 'text'}
          value={value ?? ''}
          onChange={(e) => set(e.target.value)}
          placeholder={field.placeholder}
          min={field.min}
          max={field.max}
          step={field.step}
          disabled={disabled}
          autoComplete={field.type === 'password' ? 'new-password' : 'off'}
        />
      );
  }

  return (
    <div className={cx(field.span === 2 || ['l10n', 'options', 'topics', 'file', 'textarea', 'custom'].includes(field.type) ? 'col-span-full' : '')}>
      <label className="label">
        {t(field.labelKey)}
        {field.required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {control}
      {field.hintKey && !error && <p className="mt-1 text-xs text-slate-400">{t(field.hintKey)}</p>}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

/* ---------- value <-> payload conversion ---------- */
const emptyL10n = { en: '', gu: '', hi: '' };

export const buildInitialValues = (fields, row) => {
  const v = {};
  fields.forEach((f) => {
    if (f.type === 'section') return;
    const raw = row ? row[f.name] : undefined;
    switch (f.type) {
      case 'relation':
        v[f.name] = raw?._id || raw || '';
        break;
      case 'date':
        v[f.name] = raw ? new Date(raw).toISOString().slice(0, 10) : f.default ?? '';
        break;
      case 'datetime-local': {
        if (raw) {
          const d = new Date(raw);
          const p = (n) => String(n).padStart(2, '0');
          v[f.name] = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
        } else v[f.name] = f.default ?? '';
        break;
      }
      case 'checkbox':
        v[f.name] = raw ?? f.default ?? false;
        break;
      case 'l10n':
        v[f.name] = { ...emptyL10n, ...(raw || {}) };
        break;
      case 'options':
        v.options = raw?.length ? raw.map((o) => ({ ...emptyL10n, ...o })) : [{ ...emptyL10n }, { ...emptyL10n }, { ...emptyL10n }, { ...emptyL10n }];
        v.correctIndex = row?.correctIndex ?? 0;
        break;
      case 'topics':
        v[f.name] = raw ? raw.map((x) => ({ subject: x.subject || '', sources: x.sources || '', target: x.target || '' })) : [];
        break;
      case 'tags':
        v[f.name] = Array.isArray(raw) ? raw.join(', ') : '';
        break;
      case 'file':
        v[f.name] = raw || '';
        if (f.nameField) v[f.nameField] = row?.[f.nameField] || '';
        break;
      case 'custom':
        v[f.name] = raw ?? f.default ?? [];
        break;
      case 'password':
        v[f.name] = '';
        break;
      case 'tel':
        v[f.name] = normalizePhone(raw ?? '').slice(0, 10);
        break;
      default:
        v[f.name] = raw ?? f.default ?? '';
    }
  });
  return v;
};

export const buildPayload = (fields, values) => {
  const out = {};
  fields.forEach((f) => {
    if (f.type === 'section') return;
    const val = values[f.name];
    switch (f.type) {
      case 'number':
        out[f.name] = val === '' || val === null || val === undefined ? null : Number(val);
        break;
      case 'date':
        out[f.name] = val || null;
        break;
      case 'datetime-local':
        out[f.name] = val ? new Date(val).toISOString() : null;
        break;
      case 'relation':
        out[f.name] = val || null;
        break;
      case 'tags':
        out[f.name] = String(val || '').split(',').map((s) => s.trim()).filter(Boolean);
        break;
      case 'options':
        out.options = values.options;
        out.correctIndex = Number(values.correctIndex ?? 0);
        break;
      case 'file':
        out[f.name] = val || '';
        if (f.nameField) out[f.nameField] = values[f.nameField] || '';
        break;
      case 'password':
        if (val) out[f.name] = val;
        break;
      default:
        out[f.name] = val;
    }
  });
  return out;
};

export const validate = (fields, values, t) => {
  const errors = {};
  fields.forEach((f) => {
    if (f.type === 'tel' && values[f.name] && !isValidPhone(values[f.name])) {
      errors[f.name] = t('common.phoneInvalid');
      return;
    }
    if (!f.required || f.type === 'section' || (f.visible && !f.visible(values))) return;
    const v = values[f.name];
    const empty = f.type === 'l10n' ? !v?.en?.trim() : Array.isArray(v) ? v.length === 0 : v === '' || v === null || v === undefined;
    if (empty) errors[f.name] = t('common.required', { field: t(f.labelKey) });
  });
  const q = fields.find((f) => f.type === 'options');
  if (q && (values.options || []).filter((o) => o.en?.trim() || o.gu?.trim() || o.hi?.trim()).length < 2) {
    errors[q.name] = t('common.required', { field: t(q.labelKey) });
  }
  return errors;
};

export { loc };
