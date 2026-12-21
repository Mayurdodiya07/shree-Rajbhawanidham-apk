/**
 * Student app: launch pop-ups, live classes and in-app downloads. Mounted under /student (already behind protect + student role).
 */
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { uploadDir } = require('../middleware/upload');
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');

const forBatch = (user, extra = {}) => ({
  ...extra,
  $or: [{ batch: { $exists: false } }, { batch: null }, ...(user.batch ? [{ batch: user.batch }] : [])],
});

const IST_MS = 5.5 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/** Pop-ups that are active now for this student's batch */
router.get(
  '/popups',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const data = await M.AppPopup.find({
      isActive: true,
      $and: [
        { $or: [{ batch: { $exists: false } }, { batch: null }, ...(req.user.batch ? [{ batch: req.user.batch }] : [])] },
        // "Show from / until" are whole days in India time: a date is saved as 00:00 UTC (= 05:30 IST), so the window is
        // [that IST day 00:00, until-day 23:59:59 IST] - previously the pop-up stopped at 05:30 on its last day
        { $or: [{ startsAt: { $exists: false } }, { startsAt: null }, { startsAt: { $lte: new Date(now.getTime() + IST_MS) } }] },
        { $or: [{ endsAt: { $exists: false } }, { endsAt: null }, { endsAt: { $gte: new Date(now.getTime() + IST_MS - DAY_MS) } }] },
      ],
    })
      .sort('order -createdAt')
      .limit(5);
    res.json({ success: true, data });
  })
);

/** The state a class is in right now: upcoming / live / ended / cancelled */
const stateOf = (c, now = new Date()) => {
  if (c.state === 'cancelled') return 'cancelled';
  if (c.state === 'live') return 'live';
  if (c.state === 'ended') return 'ended';
  const start = new Date(c.scheduledAt);
  const end = c.endsAt ? new Date(c.endsAt) : new Date(start.getTime() + 2 * 60 * 60 * 1000); // default 2 h
  if (now < start) return 'upcoming';
  return now <= end ? 'live' : 'ended';
};

/** Live classes: what is on now, what is coming and the recent ones (with recordings when attached) */
router.get(
  '/live',
  asyncHandler(async (req, res) => {
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const rows = await M.LiveClass.find(forBatch(req.user, { isPublished: true, scheduledAt: { $gte: since } }))
      .populate('subject', 'name')
      .populate('recording', 'title url type')
      .sort('scheduledAt')
      .limit(100);
    const now = new Date();
    const data = rows.map((c) => {
      const o = c.toObject();
      o.status = stateOf(c, now);
      // the stream link is only handed out while the class is on (or once ended, if there is a link)
      if (o.status === 'upcoming' || o.status === 'cancelled') delete o.streamUrl;
      return o;
    });
    const order = { live: 0, upcoming: 1, ended: 2, cancelled: 3 };
    data.sort((a, b) => order[a.status] - order[b.status] || (a.status === 'ended' ? new Date(b.scheduledAt) - new Date(a.scheduledAt) : new Date(a.scheduledAt) - new Date(b.scheduledAt)));
    res.json({ success: true, data });
  })
);

/**
 * In-app download of a lecture / PDF. Only files stored on this server, only when the admin allowed it for that item,
 * only for the signed-in student (Bearer token). Supports Range so video can be fetched in parts.
 * The app keeps the bytes encrypted in its private storage; nothing is ever written to gallery / downloads.
 */
router.get(
  '/downloads/:id/file',
  asyncHandler(async (req, res) => {
    const m = await M.Material.findOne(forBatch(req.user, { _id: req.params.id, isPublished: true }));
    if (!m) throw new ApiError(404, 'Not found');
    if (!m.allowDownload) throw new ApiError(403, 'Download is not enabled for this item');
    const url = String(m.url || '');
    if (!url.startsWith('/uploads/')) throw new ApiError(400, 'This item cannot be downloaded');
    const file = path.join(uploadDir, path.basename(url));
    if (!file.startsWith(uploadDir) || !fs.existsSync(file)) throw new ApiError(404, 'File not found');
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    });
    res.sendFile(file, { acceptRanges: true, dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(err.status || 500).json({ success: false, message: 'Could not send the file' });
    });
  })
);

module.exports = router;
