import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';

/**
 * The whole syllabus in one request: syllabi, subjects, chapters and topics (with question counts),
 * plus ready-made lookups. `reload()` refreshes after any change.
 */
export default function useTree() {
  const [raw, setRaw] = useState({ syllabi: [], subjects: [], chapters: [], topics: [] });
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const res = await api.get('/syllabus/tree');
      setRaw(res.data.data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const derived = useMemo(() => {
    const chaptersBySubject = {};
    raw.chapters.forEach((c) => (chaptersBySubject[c.subject] = chaptersBySubject[c.subject] || []).push(c));
    const topicsByChapter = {};
    const kids = {};
    raw.topics.forEach((t) => {
      if (t.parent) (kids[t.parent] = kids[t.parent] || []).push(t);
      else (topicsByChapter[t.chapter] = topicsByChapter[t.chapter] || []).push(t);
    });
    const topicById = Object.fromEntries(raw.topics.map((t) => [t._id, t]));
    const chapterById = Object.fromEntries(raw.chapters.map((c) => [c._id, c]));
    const subjectById = Object.fromEntries(raw.subjects.map((s) => [s._id, s]));
    // a topic's own usable questions plus everything below it
    const memo = {};
    const usableIn = (t) => {
      if (memo[t._id] !== undefined) return memo[t._id];
      memo[t._id] = t.questions.usable + (kids[t._id] || []).reduce((s, k) => s + usableIn(k), 0);
      return memo[t._id];
    };
    const descendants = (id) => (kids[id] || []).flatMap((k) => [k._id, ...descendants(k._id)]);
    return { chaptersBySubject, topicsByChapter, kids, topicById, chapterById, subjectById, usableIn, descendants };
  }, [raw]);

  return { ...raw, ...derived, loading, reload };
}

/** "Subject › Chapter › Topic" for a topic id */
export const topicPath = (tree, id, lang, loc) => {
  const t = tree.topicById[id];
  if (!t) return '';
  const parts = [];
  let cur = t;
  while (cur) {
    parts.unshift(loc(cur.name, lang));
    cur = cur.parent ? tree.topicById[cur.parent] : null;
  }
  const ch = tree.chapterById[t.chapter];
  const sub = tree.subjectById[t.subject];
  return [sub && loc(sub.name, lang), ch && loc(ch.name, lang), ...parts].filter(Boolean).join(' › ');
};
