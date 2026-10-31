import { useState } from 'react';
import Papa from 'papaparse';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { downloadCsv } from '../../utils/format';
import Modal from '../ui/Modal';
import { Spinner } from '../ui';
import { FieldRenderer, buildInitialValues } from './FormFields';

/**
 * config: { endpoint, columns: [header,...], sample: [[...]], filename, mapRow(csvRow, defaults), extraFields?: [field] }
 */
export default function ImportModal({ open, onClose, config, onDone }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [defaults, setDefaults] = useState(() => buildInitialValues(config.extraFields || [], null));

  const reset = () => {
    setRows([]);
    setResult(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
      complete: (res) => {
        if (!res.data.length) toast.error(t('imp.invalid'));
        setRows(res.data);
        setResult(null);
      },
      error: () => toast.error(t('imp.invalid')),
    });
  };

  const run = async () => {
    setBusy(true);
    try {
      const payload = rows.map((r) => config.mapRow(r, defaults));
      const res = await api.post(`${config.endpoint}/bulk`, { rows: payload });
      setResult(res.data.data);
      if (res.data.data.created) onDone?.();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : close}
      size="lg"
      title={t('imp.title')}
      subtitle={t('imp.hint')}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={close} disabled={busy}>
            {t('common.close')}
          </button>
          {!result && (
            <button type="button" className="btn btn-primary" onClick={run} disabled={busy || rows.length === 0}>
              {busy && <Spinner className="h-4 w-4" />}
              {busy ? t('imp.importing') : t('imp.start', { count: rows.length })}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <label className="btn btn-outline cursor-pointer">
            <FileSpreadsheet className="h-4 w-4" /> {t('imp.choose')}
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
          </label>
          <button type="button" className="btn btn-ghost" onClick={() => downloadCsv(config.filename, [config.columns, ...(config.sample || [])])}>
            <Download className="h-4 w-4" /> {t('common.template')}
          </button>
        </div>

        <p className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600">{config.columns.join(', ')}</p>

        {config.extraFields?.length > 0 && (
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('imp.defaults')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {config.extraFields.map((f) => (
                <FieldRenderer key={f.name} field={f} values={defaults} setValues={setDefaults} />
              ))}
            </div>
          </div>
        )}

        {rows.length > 0 && !result && (
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">
              {t('imp.found', { count: rows.length })} · {t('imp.preview')}
            </p>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[500px] text-left text-xs">
                <thead className="bg-slate-50">
                  <tr>
                    {Object.keys(rows[0]).map((h) => (
                      <th key={h} className="whitespace-nowrap px-3 py-2 font-semibold text-slate-600">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.slice(0, 5).map((r, i) => (
                    <tr key={i}>
                      {Object.values(r).map((c, j) => (
                        <td key={j} className="max-w-48 truncate px-3 py-1.5 text-slate-700">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {result && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <p className="font-semibold">{t('imp.done', { created: result.created, failed: result.failed })}</p>
            {result.errors?.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-red-700">
                {result.errors.map((er) => (
                  <li key={er.row}>
                    #{er.row}: {er.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
