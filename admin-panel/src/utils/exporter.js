import api from '../api/client';

const INSTITUTE = 'Shri Rajbhavani Saraswati Dham';
const MAX_ROWS = 5000;

/** Plain text of a rendered cell (React element tree) so table columns can be exported without extra config */
const TEXT_PROPS = ['name', 'label', 'title', 'sub', 'value', 'text'];
export const textOf = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).filter(Boolean).join(' ');
  const p = node.props;
  if (!p) return '';
  if (p.children !== undefined) return textOf(p.children);
  return TEXT_PROPS.map((k) => (typeof p[k] === 'string' || typeof p[k] === 'number' ? p[k] : '')).filter(Boolean).join(' ');
};

/** Turns table columns ([{ key, header, render?, exportValue? }]) + rows into { headers, rows } for print / Excel */
export const tableData = (columns, rows) => {
  const cols = columns.filter((c) => c.header && !String(c.key).startsWith('__') && !c.noExport);
  return {
    headers: cols.map((c) => String(c.header)),
    rows: rows.map((row, i) =>
      cols.map((c) => {
        let v = c.exportValue ? c.exportValue(row, i) : c.render ? textOf(c.render(row, i)) : row[c.key];
        if (v === '' || v === undefined || v === null) v = typeof row[c.key] === 'string' || typeof row[c.key] === 'number' ? row[c.key] : '';
        return typeof v === 'object' ? textOf(v) : v;
      })
    ),
  };
};

/** Every row behind a paginated list endpoint with the current search / filters (the API serves 100 per page) */
export const fetchAll = async (endpoint, params = {}) => {
  const out = [];
  for (let page = 1; out.length < MAX_ROWS; page += 1) {
    const res = await api.get(endpoint, { params: { ...params, page, limit: 100 } });
    out.push(...res.data.data);
    if (page >= (res.data.meta?.totalPages || 1)) break;
  }
  return out;
};

export const toExcel = async (filename, sheetName, headers, rows) => {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const data = [
    headers.map((h) => ({ value: h, fontWeight: 'bold' })),
    ...rows.map((r) => r.map((v) => (v === '' || v === undefined || v === null ? null : typeof v === 'number' || typeof v === 'boolean' ? v : String(v)))),
  ];
  await writeExcelFile(data, { sheet: String(sheetName).slice(0, 30).replace(/[\/?*[\]:]/g, ' ') }).toFile(`${filename}.xlsx`);
};

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Prints a clean A4 table through a hidden frame (no pop-up window, so it is never blocked) */
export const printTable = (title, headers, rows, note = '') => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11px; }
    h1 { font-size: 16px; margin: 0; } h2 { font-size: 13px; margin: 2px 0 0; font-weight: 600; }
    .meta { color: #555; margin: 4px 0 10px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #eee; } tr { page-break-inside: avoid; } thead { display: table-header-group; }
  </style></head><body>
    <h1>${esc(INSTITUTE)}</h1><h2>${esc(title)}</h2>
    <p class="meta">${esc(new Date().toLocaleString('en-IN'))} · ${rows.length} rows${note ? ` · ${esc(note)}` : ''}</p>
    <table><thead><tr><th>#</th>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  </body></html>`;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 2000);
  }, 250);
};
