import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize, Minimize, Move, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Modal from '../ui/Modal';
import { cx } from '../../utils/format';

/** Frames offered in the cropper. 2:1 is the shape the student app uses for home banners and batch covers. */
export const CROP_PRESETS = {
  banner: { key: 'banner', ratio: 2, labelKey: 'plus.crop.p_banner' },
  wide: { key: 'wide', ratio: 16 / 9, labelKey: 'plus.crop.p_wide' },
  square: { key: 'square', ratio: 1, labelKey: 'plus.crop.p_square' },
  portrait: { key: 'portrait', ratio: 4 / 5, labelKey: 'plus.crop.p_portrait' },
};

/** Average colour along the image's border: a natural fill for the empty sides when the whole image is fitted */
const edgeColour = (el) => {
  try {
    const n = 48;
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(el, 0, 0, n, n);
    const px = ctx.getImageData(0, 0, n, n).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let k = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (x > 1 && x < n - 2 && y > 1 && y < n - 2) continue; // border pixels only
        const i = (y * n + x) * 4;
        if (px[i + 3] < 128) continue; // ignore transparent pixels
        r += px[i];
        g += px[i + 1];
        b += px[i + 2];
        k += 1;
      }
    }
    if (!k) return '#ffffff';
    const hex = (v) => Math.round(v / k).toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  } catch {
    return '#ffffff'; // image from another site without CORS: keep white
  }
};

const OUT_LONG_SIDE = 1600; // exported image: 1600 px on the long side (2:1 -> 1600 x 800)
const BOX_MAX_W = 620;
const BOX_MAX_H = 420;

/**
 * Crop / fit an image to the exact frame the app shows, before it is uploaded.
 * - drag to move, slider / wheel / buttons to zoom
 * - "Fit whole image": the full picture stays visible and the empty space is filled with a colour (nothing is cut)
 * - "Fill frame": covers the frame (the parts outside are cut, as the app would)
 * Calls onDone(File) with a JPEG (or PNG for transparent images); onSkip uploads the original unchanged.
 * `source` is a File or an image URL (for re-adjusting an already uploaded image; needs CORS on the server).
 */
export default function ImageCropper({ open, source, presets = ['banner'], onCancel, onDone, onSkip, title }) {
  const { t } = useTranslation();
  const [img, setImg] = useState(null);
  const [error, setError] = useState('');
  const [preset, setPreset] = useState(presets[0]);
  const [free, setFree] = useState(false);
  const [scale, setScale] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [bg, setBg] = useState('#ffffff');
  const [busy, setBusy] = useState(false);
  const drag = useRef(null);

  // the image itself
  useEffect(() => {
    if (!open || !source) return undefined;
    setImg(null);
    setError('');
    const el = new Image();
    let objectUrl = null;
    if (typeof source === 'string') {
      el.crossOrigin = 'anonymous';
      el.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      el.src = objectUrl;
    }
    el.onload = () => {
      setImg(el);
      setBg(edgeColour(el));
    };
    el.onerror = () => setError(t('plus.crop.loadError'));
    return () => objectUrl && URL.revokeObjectURL(objectUrl);
  }, [open, source, t]);

  const ratio = free && img ? img.naturalWidth / img.naturalHeight : CROP_PRESETS[preset]?.ratio || 2;
  const screenW = typeof window === 'undefined' ? BOX_MAX_W : window.innerWidth - 96; // narrower frame on small screens
  const boxW = Math.min(BOX_MAX_W, screenW, BOX_MAX_H * ratio);
  const boxH = boxW / ratio;
  const iw = img?.naturalWidth || 1;
  const ih = img?.naturalHeight || 1;
  const cover = Math.max(boxW / iw, boxH / ih);
  const contain = Math.min(boxW / iw, boxH / ih);
  const minScale = contain;
  const maxScale = cover * 4;

  /** keep the picture inside the frame on any axis where it is larger than the frame; centre it where it is smaller */
  const clamp = useCallback(
    (o, s) => {
      const w = iw * s;
      const h = ih * s;
      const mx = Math.max(0, (w - boxW) / 2);
      const my = Math.max(0, (h - boxH) / 2);
      return { x: w <= boxW ? 0 : Math.min(mx, Math.max(-mx, o.x)), y: h <= boxH ? 0 : Math.min(my, Math.max(-my, o.y)) };
    },
    [iw, ih, boxW, boxH]
  );

  // start as "fill frame" whenever the image or the frame changes
  useEffect(() => {
    if (!img) return;
    setScale(cover);
    setOff({ x: 0, y: 0 });
  }, [img, preset, free, cover]);

  const zoomTo = (s) => {
    const ns = Math.min(maxScale, Math.max(minScale, s));
    setScale(ns);
    setOff((o) => clamp({ x: (o.x * ns) / scale, y: (o.y * ns) / scale }, ns));
  };

  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, o: off };
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const d = drag.current;
    setOff(clamp({ x: d.o.x + e.clientX - d.x, y: d.o.y + e.clientY - d.y }, scale));
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onWheel = (e) => zoomTo(scale * (e.deltaY < 0 ? 1.08 : 1 / 1.08));

  const exportImage = async () => {
    if (!img) return;
    setBusy(true);
    try {
      const outW = ratio >= 1 ? OUT_LONG_SIDE : Math.round(OUT_LONG_SIDE * ratio);
      const outH = Math.round(outW / ratio);
      const k = outW / boxW;
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      const transparent = typeof source !== 'string' && source.type === 'image/png' && scale < cover;
      if (!transparent) {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, outW, outH);
      }
      ctx.imageSmoothingQuality = 'high';
      const w = iw * scale * k;
      const h = ih * scale * k;
      ctx.drawImage(img, outW / 2 - w / 2 + off.x * k, outH / 2 - h / 2 + off.y * k, w, h);
      const type = transparent ? 'image/png' : 'image/jpeg';
      const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('export'))), type, 0.9));
      const base = (typeof source === 'string' ? 'banner' : source.name.replace(/\.[^.]+$/, '')) || 'image';
      onDone(new File([blob], `${base}-${outW}x${outH}.${type === 'image/png' ? 'png' : 'jpg'}`, { type }));
    } catch {
      setError(t('plus.crop.exportError'));
    } finally {
      setBusy(false);
    }
  };

  const fitted = scale < cover - 0.0001;
  const lowRes = img && (iw * (cover / scale) < (ratio >= 1 ? OUT_LONG_SIDE : OUT_LONG_SIDE * ratio) * 0.6);

  return (
    <Modal open={open} onClose={onCancel} title={title || t('plus.crop.title')} size="lg">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => (
            <button key={p} type="button" onClick={() => { setFree(false); setPreset(p); }} className={cx('rounded-full px-3 py-1.5 text-sm font-semibold ring-1', !free && preset === p ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-orange-50')}>
              {t(CROP_PRESETS[p].labelKey)}
            </button>
          ))}
          <button type="button" onClick={() => setFree(true)} className={cx('rounded-full px-3 py-1.5 text-sm font-semibold ring-1', free ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-orange-50')}>
            {t('plus.crop.p_original')}
          </button>
        </div>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-center rounded-xl bg-slate-800 p-4">
          <div
            className="relative cursor-grab touch-none select-none overflow-hidden rounded-lg ring-2 ring-white/80 active:cursor-grabbing"
            style={{ width: boxW, height: boxH, background: bg }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
          >
            {img && (
              <img
                src={img.src}
                alt=""
                draggable={false}
                className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
                style={{ width: iw * scale, height: ih * scale, transform: `translate(calc(-50% + ${off.x}px), calc(-50% + ${off.y}px))` }}
              />
            )}
            {/* rule-of-thirds guide */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {[...Array(9)].map((_, i) => <div key={i} className="border border-white/20" />)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="icon-btn" onClick={() => zoomTo(scale / 1.15)} aria-label={t('plus.crop.zoomOut')}><ZoomOut className="h-4 w-4" /></button>
          <input type="range" className="min-w-[160px] flex-1 accent-brand-700" min={minScale} max={maxScale} step={(maxScale - minScale) / 200 || 0.001} value={scale} onChange={(e) => zoomTo(Number(e.target.value))} aria-label={t('plus.crop.zoom')} />
          <button type="button" className="icon-btn" onClick={() => zoomTo(scale * 1.15)} aria-label={t('plus.crop.zoomIn')}><ZoomIn className="h-4 w-4" /></button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => { setScale(contain); setOff({ x: 0, y: 0 }); }}><Minimize className="h-3.5 w-3.5" /> {t('plus.crop.fit')}</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => { setScale(cover); setOff({ x: 0, y: 0 }); }}><Maximize className="h-3.5 w-3.5" /> {t('plus.crop.fill')}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setScale(cover); setOff({ x: 0, y: 0 }); }}><RotateCcw className="h-3.5 w-3.5" /> {t('plus.crop.reset')}</button>
          {fitted && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              {t('plus.crop.background')}
              <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-slate-200" />
            </label>
          )}
        </div>

        <p className="flex items-start gap-1.5 text-xs text-slate-500"><Move className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {free ? t('plus.crop.hintOriginal') : t('plus.crop.hint')}</p>
        {lowRes && <p className="text-xs text-amber-700">{t('plus.crop.lowRes')}</p>}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>{t('common.cancel')}</button>
          {onSkip && typeof source !== 'string' && <button type="button" className="btn btn-outline" onClick={onSkip}>{t('plus.crop.skip')}</button>}
          <button type="button" className="btn btn-primary" disabled={!img || busy} onClick={exportImage}>{t('plus.crop.apply')}</button>
        </div>
      </div>
    </Modal>
  );
}
