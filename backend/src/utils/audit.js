const { AuditLog } = require('../models');

const labelOf = (doc) => {
  if (!doc) return '';
  const o = doc.toObject ? doc.toObject() : doc;
  const t = o.title || o.name || o.question;
  if (t && typeof t === 'object') return t.en || t.gu || t.hi || '';
  return t || o.label || String(o._id || '');
};

/** Fire-and-forget audit entry for important admin actions; never breaks the request it belongs to. */
const audit = (req, action, entity, doc, summary) => {
  const entityId = doc && doc._id ? String(doc._id) : doc ? String(doc) : '';
  AuditLog.create({
    user: req.user && req.user._id,
    userName: req.user && req.user.name,
    action,
    entity,
    entityId,
    summary: summary || labelOf(doc),
  }).catch(() => {});
};

module.exports = { audit, labelOf };
