const { ApiError, asyncHandler, escapeRegex, parsePaging, pagedMeta } = require('./helpers');
const { audit } = require('./audit');

const SORT_RE = /^-?[a-zA-Z0-9_.]+$/;

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Mongo range for ?from=YYYY-MM-DD&to=YYYY-MM-DD (both inclusive, local days); undefined when neither is given. */
const dateRange = (query = {}) => {
  const range = {};
  const f = DAY_RE.exec(String(query.from || ''));
  const t = DAY_RE.exec(String(query.to || ''));
  if (f) range.$gte = new Date(Number(f[1]), Number(f[2]) - 1, Number(f[3]));
  if (t) range.$lt = new Date(Number(t[1]), Number(t[2]) - 1, Number(t[3]) + 1);
  return Object.keys(range).length ? range : undefined;
};

/**
 * Generic CRUD controller with pagination, search, filters and sorting.
 * Response shape: { success, data, meta: { page, limit, total, totalPages } }
 */
const crud = ({
  Model,
  searchFields = [],
  filterFields = [],
  populate = [],
  sort = '-createdAt',
  baseFilter = {},
  dateField = 'createdAt',
  summary,
  forceBody = {},
  prepare,
  afterSave,
  auditName,
}) => {
  const buildFilter = (query) => {
    const filter = { ...baseFilter };
    for (const f of filterFields) {
      const v = query[f];
      if (typeof v === 'string' && v !== '') filter[f] = v;
    }
    const range = dateRange(query);
    if (range) filter[dateField] = range;
    if (typeof query.q === 'string' && query.q.trim() && searchFields.length) {
      const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
      filter.$or = searchFields.map((f) => ({ [f]: rx }));
    }
    return filter;
  };

  const clean = async (body, req, doc) => {
    const data = { ...body, ...forceBody };
    delete data._id;
    delete data.__v;
    delete data.createdAt;
    delete data.updatedAt;
    return prepare ? prepare(data, req, doc) : data;
  };

  const list = asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query);
    const filter = buildFilter(req.query);
    const sortBy = SORT_RE.test(req.query.sort || '') ? req.query.sort : sort;
    const [data, total] = await Promise.all([
      Model.find(filter).populate(populate).sort(sortBy).skip(skip).limit(limit),
      Model.countDocuments(filter),
    ]);
    const extra = summary ? { summary: await summary(filter, req.query) } : {};
    res.json({ success: true, data, meta: pagedMeta(page, limit, total), ...extra });
  });

  const options = asyncHandler(async (req, res) => {
    const filter = buildFilter(req.query);
    const data = await Model.find(filter).sort(sort).limit(500);
    res.json({ success: true, data });
  });

  const get = asyncHandler(async (req, res) => {
    const doc = await Model.findOne({ ...baseFilter, _id: req.params.id }).populate(populate);
    if (!doc) throw new ApiError(404, 'Record not found');
    res.json({ success: true, data: doc });
  });

  const create = asyncHandler(async (req, res) => {
    const doc = await Model.create(await clean(req.body, req));
    if (afterSave) await afterSave(doc, req);
    if (auditName) audit(req, 'create', auditName, doc);
    const full = await Model.findById(doc._id).populate(populate);
    res.status(201).json({ success: true, message: 'Created successfully', data: full });
  });

  const update = asyncHandler(async (req, res) => {
    const doc = await Model.findOne({ ...baseFilter, _id: req.params.id });
    if (!doc) throw new ApiError(404, 'Record not found');
    doc.set(await clean(req.body, req, doc));
    await doc.save();
    if (afterSave) await afterSave(doc, req);
    if (auditName) audit(req, 'update', auditName, doc);
    const full = await Model.findById(doc._id).populate(populate);
    res.json({ success: true, message: 'Updated successfully', data: full });
  });

  const remove = asyncHandler(async (req, res) => {
    const doc = await Model.findOne({ ...baseFilter, _id: req.params.id });
    if (!doc) throw new ApiError(404, 'Record not found');
    await doc.deleteOne();
    if (auditName) audit(req, 'delete', auditName, doc);
    res.json({ success: true, message: 'Deleted successfully' });
  });

  const bulk = asyncHandler(async (req, res) => {
    const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 1000) : [];
    if (!rows.length) throw new ApiError(400, 'No rows supplied');
    let created = 0;
    const errors = [];
    for (let i = 0; i < rows.length; i += 1) {
      try {
        await Model.create(await clean(rows[i], req));
        created += 1;
      } catch (e) {
        errors.push({ row: i + 1, message: e.message });
      }
    }
    res.status(201).json({
      success: true,
      message: `${created} of ${rows.length} rows imported`,
      data: { created, failed: errors.length, errors: errors.slice(0, 20) },
    });
  });

  return { list, options, get, create, update, remove, bulk };
};

module.exports = { crud, dateRange };
