import { useEffect, useMemo, useState } from 'react';
import { ImageOff, RotateCcw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '../api/client';
import { cx } from '../utils/format';

/** Same defaults as the backend model (AppPopup.display) */
export const POPUP_DISPLAY_DEFAULTS = {
  fit: 'contain', widthMode: 'percent', width: 90, heightMode: 'auto', height: 70, maxWidth: 480, maxHeight: 85,
  position: 'center', overlay: true, overlayOpacity: 75, radius: 16, border: false, borderWidth: 2, borderColor: '#ffffff',
  showClose: true, closePosition: 'outside',
};

const CLOSE = 34; // close button size (dp)
const MARGIN = 16; // gap to the screen edge (dp)

/**
 * Pop-up box size on a phone screen (all values in dp). The Flutter app (launch_popup.dart -> popupLayout) uses the
 * exact same steps, so this preview matches the phone.
 *  screen = usable screen (inside the status / navigation bars), img = natural image size (px), d = display settings
 */
export function popupLayout(screen, img, d) {
  const below = d.showClose && d.closePosition === 'below';
  const outside = d.showClose && d.closePosition === 'outside';
  const availW = Math.max(100, screen.w - MARGIN * 2 - (outside ? CLOSE / 2 : 0));
  const availH = Math.max(100, screen.h - MARGIN * 2 - (below ? CLOSE + 16 : 0) - (outside ? CLOSE / 2 : 0));
  const aspect = img && img.w > 0 && img.h > 0 ? img.w / img.h : 3 / 4;
  const maxW = Math.min(Number(d.maxWidth) || 480, availW);
  const maxH = (availH * (Number(d.maxHeight) || 85)) / 100;

  let w = d.widthMode === 'custom' ? Number(d.width) || maxW : d.widthMode === 'percent' ? (availW * (Number(d.width) || 90)) / 100 : maxW;
  w = Math.min(w, maxW);
  let h = d.heightMode === 'custom' ? Number(d.height) || w / aspect : d.heightMode === 'percent' ? (availH * (Number(d.height) || 70)) / 100 : w / aspect;
  h = Math.min(h, maxH);
  // auto height that hit the limit: shrink the width too, so a tall poster is shown whole (not cropped / no side bars)
  if (d.heightMode === 'auto' && w / aspect > maxH && d.fit !== 'cover') w = h * aspect;
  // original aspect ratio: the box hugs the image exactly (border and corners follow the picture)
  if (d.fit === 'original') {
    if (w / h > aspect) w = h * aspect;
    else h = w / aspect;
  }
  return { w: Math.round(w), h: Math.round(h), fit: d.fit === 'cover' ? 'cover' : d.fit === 'original' ? 'fill' : 'contain' };
}

const PHONES = { small: { w: 320, h: 640, label: '320 × 640' }, normal: { w: 360, h: 760, label: '360 × 760' }, large: { w: 412, h: 860, label: '412 × 860' }, land: { w: 760, h: 360, label: '760 × 360' } };

function Seg({ value, options, onChange }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {options.map(([v, label]) => (
        <button key={v} type="button" onClick={() => onChange(v)} className={cx('rounded-md px-2.5 py-1 text-xs font-medium', value === v ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>{label}</button>
      ))}
    </div>
  );
}

function Num({ value, onChange, min, max, step = 1, suffix }) {
  return (
    <div className="flex items-center gap-1">
      <input type="number" className="input py-1.5" min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
      {suffix && <span className="shrink-0 text-xs text-slate-500">{suffix}</span>}
    </div>
  );
}

const Row = ({ label, children }) => (
  <div>
    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    {children}
  </div>
);

/** Phone mock-up drawing the pop-up exactly as the app will */
export function PopupPreview({ image, display, phone = 'normal', title }) {
  const { t } = useTranslation();
  const d = { ...POPUP_DISPLAY_DEFAULTS, ...(display || {}) };
  const [img, setImg] = useState(null);
  const [failed, setFailed] = useState(false);
  const src = image ? fileUrl(image) : '';
  useEffect(() => {
    setImg(null);
    setFailed(false);
    if (!src) return undefined;
    const el = new window.Image();
    el.onload = () => setImg({ w: el.naturalWidth, h: el.naturalHeight });
    el.onerror = () => setFailed(true);
    el.src = src;
    return () => { el.onload = null; el.onerror = null; };
  }, [src]);

  const screen = PHONES[phone] || PHONES.normal;
  const scale = phone === 'land' ? 0.42 : 0.72;
  const box = popupLayout(screen, img, d);
  const S = (n) => n * scale;
  const justify = d.position === 'top' ? 'flex-start' : d.position === 'bottom' ? 'flex-end' : 'center';
  const closeBtn = (style) => (
    <span className="absolute flex items-center justify-center rounded-full bg-white text-slate-800 shadow-md" style={{ width: S(CLOSE), height: S(CLOSE), ...style }}>
      <X style={{ width: S(18), height: S(18) }} />
    </span>
  );

  return (
    <div className="flex flex-col items-center">
      <div className="relative overflow-hidden rounded-[22px] border-[6px] border-slate-800 bg-slate-800 shadow-xl" style={{ width: S(screen.w) + 12, height: S(screen.h) + 12 }}>
        {/* fake home screen behind the pop-up */}
        <div className="absolute inset-0 bg-gradient-to-b from-orange-50 to-white p-3">
          <div className="mb-2 h-3 w-1/2 rounded bg-slate-300" />
          <div className="mb-3 h-20 rounded-xl bg-gradient-to-r from-orange-500 to-orange-700" />
          {[0, 1, 2, 3].map((i) => <div key={i} className="mb-2 h-8 rounded-lg bg-slate-200" />)}
        </div>
        <div className="absolute inset-0 flex flex-col items-center" style={{ justifyContent: justify, padding: S(MARGIN), background: d.overlay ? `rgba(0,0,0,${(Number(d.overlayOpacity) || 0) / 100})` : 'transparent' }}>
          {!src ? (
            <div className="rounded-xl bg-white/90 px-4 py-6 text-center text-xs text-slate-500">{t('pop.noImage')}</div>
          ) : failed ? (
            <div className="flex flex-col items-center gap-1 rounded-xl bg-white/90 px-4 py-6 text-xs text-red-600"><ImageOff className="h-5 w-5" /> {t('pop.imageFailed')}</div>
          ) : (
            <div className="flex flex-col items-center" style={{ paddingTop: d.showClose && d.closePosition === 'outside' ? S(CLOSE / 2) : 0 }}>
              <div className="relative" style={{ width: S(box.w), height: S(box.h) }}>
                <div className="h-full w-full overflow-hidden" style={{ borderRadius: S(Number(d.radius) || 0), border: d.border ? `${S(Number(d.borderWidth) || 1)}px solid ${d.borderColor}` : 'none' }}>
                  {img ? <img src={src} alt={title || ''} className="block h-full w-full" style={{ objectFit: box.fit }} /> : <div className="h-full w-full animate-pulse bg-white/40" />}
                </div>
                {d.showClose && d.closePosition === 'top_right' && closeBtn({ top: S(8), right: S(8) })}
                {d.showClose && d.closePosition === 'top_left' && closeBtn({ top: S(8), left: S(8) })}
                {d.showClose && d.closePosition === 'outside' && closeBtn({ top: -S(CLOSE / 2), right: -S(CLOSE / 2) })}
              </div>
              {d.showClose && d.closePosition === 'below' && <span className="relative mt-[8px] block" style={{ width: S(CLOSE), height: S(CLOSE) }}>{closeBtn({ top: 0, left: 0 })}</span>}
            </div>
          )}
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">{img ? t('pop.previewInfo', { w: img.w, h: img.h, bw: box.w, bh: box.h }) : screen.label}</p>
    </div>
  );
}

/** "Popup Display Settings" + live phone preview, used inside the Add / Edit pop-up form */
export default function PopupDisplayEditor({ value, set, image, title }) {
  const { t } = useTranslation();
  const d = useMemo(() => ({ ...POPUP_DISPLAY_DEFAULTS, ...(value || {}) }), [value]);
  const [phone, setPhone] = useState('normal');
  const up = (p) => set({ ...d, ...p });
  const sizeOpts = [['auto', t('pop.auto')], ['percent', '%'], ['custom', t('pop.custom')]];

  return (
    <div className="rounded-2xl border border-orange-100 bg-orange-50/30 p-4">
      <div className="mb-3 flex items-center gap-2">
        <p className="text-xs text-slate-500">{t('pop.sub')}</p>
        <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={() => set({ ...POPUP_DISPLAY_DEFAULTS })}><RotateCcw className="h-3.5 w-3.5" /> {t('pop.reset')}</button>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_auto]">
        <div className="space-y-4">
          <Row label={t('pop.fit')}>
            <Seg value={d.fit} onChange={(fit) => up({ fit })} options={[['contain', t('pop.fit_contain')], ['cover', t('pop.fit_cover')], ['original', t('pop.fit_original')]]} />
            <p className="mt-1 text-xs text-slate-500">{t(`pop.fitHelp_${d.fit}`)}</p>
          </Row>
          <div className="grid gap-4 sm:grid-cols-2">
            <Row label={t('pop.width')}>
              <Seg value={d.widthMode} onChange={(widthMode) => up({ widthMode, width: widthMode === 'custom' ? 320 : 90 })} options={sizeOpts} />
              {d.widthMode !== 'auto' && <div className="mt-2"><Num value={d.width} onChange={(width) => up({ width })} min={10} max={d.widthMode === 'percent' ? 100 : 2000} suffix={d.widthMode === 'percent' ? t('pop.ofScreen') : 'dp'} /></div>}
            </Row>
            <Row label={t('pop.height')}>
              <Seg value={d.heightMode} onChange={(heightMode) => up({ heightMode, height: heightMode === 'custom' ? 480 : 70 })} options={sizeOpts} />
              {d.heightMode !== 'auto' && <div className="mt-2"><Num value={d.height} onChange={(height) => up({ height })} min={10} max={d.heightMode === 'percent' ? 100 : 3000} suffix={d.heightMode === 'percent' ? t('pop.ofScreen') : 'dp'} /></div>}
            </Row>
            <Row label={t('pop.maxWidth')}><Num value={d.maxWidth} onChange={(maxWidth) => up({ maxWidth })} min={100} max={2000} suffix="dp" /></Row>
            <Row label={t('pop.maxHeight')}><Num value={d.maxHeight} onChange={(maxHeight) => up({ maxHeight })} min={20} max={100} suffix={t('pop.ofScreen')} /></Row>
          </div>
          <Row label={t('pop.position')}>
            <Seg value={d.position} onChange={(position) => up({ position })} options={[['center', t('pop.pos_center')], ['top', t('pop.pos_top')], ['bottom', t('pop.pos_bottom')]]} />
          </Row>
          <div className="grid gap-4 sm:grid-cols-2">
            <Row label={t('pop.overlay')}>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.overlay} onChange={(e) => up({ overlay: e.target.checked })} /> {t('pop.overlayOn')}</label>
              {d.overlay && (
                <div className="mt-2 flex items-center gap-2">
                  <input type="range" min={0} max={100} value={d.overlayOpacity} onChange={(e) => up({ overlayOpacity: Number(e.target.value) })} className="w-full accent-orange-700" />
                  <span className="w-10 text-right text-xs text-slate-600">{d.overlayOpacity}%</span>
                </div>
              )}
            </Row>
            <Row label={t('pop.radius')}>
              <div className="flex items-center gap-2">
                <input type="range" min={0} max={40} value={d.radius} onChange={(e) => up({ radius: Number(e.target.value) })} className="w-full accent-orange-700" />
                <span className="w-10 text-right text-xs text-slate-600">{d.radius}</span>
              </div>
            </Row>
            <Row label={t('pop.border')}>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.border} onChange={(e) => up({ border: e.target.checked })} /> {t('pop.borderOn')}</label>
              {d.border && (
                <div className="mt-2 flex items-center gap-2">
                  <input type="color" value={d.borderColor} onChange={(e) => up({ borderColor: e.target.value })} className="h-8 w-10 cursor-pointer rounded border border-slate-200" />
                  <Num value={d.borderWidth} onChange={(borderWidth) => up({ borderWidth })} min={1} max={12} suffix="dp" />
                </div>
              )}
            </Row>
            <Row label={t('pop.close')}>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.showClose} onChange={(e) => up({ showClose: e.target.checked })} /> {t('pop.closeOn')}</label>
              {d.showClose && (
                <select className="input mt-2 py-1.5" value={d.closePosition} onChange={(e) => up({ closePosition: e.target.value })}>
                  {['outside', 'top_right', 'top_left', 'below'].map((x) => <option key={x} value={x}>{t(`pop.close_${x}`)}</option>)}
                </select>
              )}
              {!d.showClose && <p className="mt-1 text-xs text-slate-500">{t('pop.noCloseHint')}</p>}
            </Row>
          </div>
        </div>
        <div className="flex flex-col items-center gap-2">
          <Seg value={phone} onChange={setPhone} options={[['small', 'S'], ['normal', 'M'], ['large', 'L'], ['land', '⟲']]} />
          <PopupPreview image={image} display={d} phone={phone} title={title} />
          <p className="max-w-[260px] text-center text-xs text-slate-400">{t('pop.previewNote')}</p>
        </div>
      </div>
    </div>
  );
}
