import { useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { errMsg } from '../../api/client';
import { printTable, toExcel } from '../../utils/exporter';
import { Spinner } from './index';

/** Print + Excel buttons. `getData` returns { headers, rows } for everything the page currently lists (fetched on click). */
export default function ExportMenu({ title, filename, getData, disabled }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState('');
  const run = (kind) => async () => {
    setBusy(kind);
    try {
      const { headers, rows, note } = await getData();
      if (!rows.length) return toast.error(t('common.noData'));
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === 'print') printTable(title, headers, rows, note);
      else await toExcel(`${filename || 'export'}-${stamp}`, title, headers, rows);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <button type="button" className="btn btn-outline" disabled={disabled || !!busy} onClick={run('print')} title={t('common.print')}>
        {busy === 'print' ? <Spinner className="h-4 w-4" /> : <Printer className="h-4 w-4" />} <span className="hidden sm:inline">{t('common.print')}</span>
      </button>
      <button type="button" className="btn btn-outline" disabled={disabled || !!busy} onClick={run('excel')} title={t('common.excel')}>
        {busy === 'excel' ? <Spinner className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />} <span className="hidden sm:inline">{t('common.excel')}</span>
      </button>
    </>
  );
}
