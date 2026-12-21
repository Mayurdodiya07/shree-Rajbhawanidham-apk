/** Student app: today's current-affairs videos & headlines, newspapers and free books. Mounted under /student. */
const router = require('express').Router();
const M = require('../models');
const { asyncHandler, parsePaging, pagedMeta } = require('../utils/helpers');

const LANGS = ['en', 'hi', 'gu'];

router.get(
  '/current-affairs',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 20);
    const filter = { isHidden: false };
    if (['video', 'news'].includes(req.query.category)) filter.category = req.query.category;
    if (LANGS.includes(req.query.language)) filter.language = req.query.language;
    // items whose source the admin switched off disappear straight away
    const live = await M.CurrentAffairsSource.find({ isActive: true }).select('_id');
    filter.source = { $in: live.map((s) => s._id) };
    const [data, total] = await Promise.all([
      M.CurrentAffairsItem.find(filter).sort('-publishedAt').skip(skip).limit(limit).select('-guid -source -isHidden'),
      M.CurrentAffairsItem.countDocuments(filter),
    ]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

router.get(
  '/reading-links',
  asyncHandler(async (req, res) => {
    const filter = { isActive: true };
    if (['newspaper', 'book'].includes(req.query.kind)) filter.kind = req.query.kind;
    res.json({ success: true, data: await M.ReadingLink.find(filter).sort('order title') });
  })
);

module.exports = router;
