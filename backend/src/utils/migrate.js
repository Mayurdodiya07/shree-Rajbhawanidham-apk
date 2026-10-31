const M = require('../models');

/** Idempotent startup fix-ups: fields added later get a value on records created before them. */
module.exports = async () => {
  try {
    await M.Question.updateMany({ status: { $exists: false } }, { $set: { status: 'published' } });
    await M.Question.updateMany({ type: { $exists: false } }, { $set: { type: 'mcq' } });
    await M.Subject.updateMany({ status: { $exists: false } }, { $set: { status: 'published' } });
    await Promise.all([M.Chapter, M.Topic, M.RoadmapItem, M.SyllabusProgress, M.AuditLog, M.Syllabus].map((m) => m.init()));
  } catch (e) {
    console.error('Startup migration warning:', e.message);
  }
};
