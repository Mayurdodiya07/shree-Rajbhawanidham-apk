import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en';
import gu from './gu';
import hi from './hi';
import syl from './syl';
import imp from './imp';
import bat from './bat';
import doc from './doc';
import pop from './pop';
import mod from './mod';
import plus from './plus';
import books from './books';

export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'gu', label: 'ગુજરાતી', short: 'ગુ' },
  { code: 'hi', label: 'हिन्दी', short: 'हि' },
];

/** one level of deep merge: add the new groups (syl) and extend nav / enums without touching the rest */
function merge(base, extra) {
  return { ...base, syl: { ...(base.syl || {}), ...extra.syl }, nav: { ...base.nav, ...extra.nav }, enums: { ...base.enums, ...extra.enums }, imp: extra.imp, bat: extra.bat, doc: extra.doc, pop: extra.pop, mod: extra.mod, plus: extra.plus, books: extra.books, f: { ...base.f, ...(extra.f || {}) } };
}

const saved = (() => {
  try {
    return localStorage.getItem('rbsd_lang');
  } catch {
    return null;
  }
})();

i18n.use(initReactI18next).init({
  resources: Object.fromEntries(['en', 'gu', 'hi'].map((l) => {
    const base = { en, gu, hi }[l];
    const extra = { ...syl[l], imp: imp[l], bat: bat[l], doc: doc[l], pop: pop[l], mod: mod[l].mod, plus: plus[l].plus, books: books[l].books };
    // new module groups extend nav / enums (merge keeps every existing key)
    extra.nav = { ...(syl[l].nav || {}), ...mod[l].nav, ...plus[l].nav, ...books[l].nav };
    extra.enums = { ...(syl[l].enums || {}), ...mod[l].enums, payMode: { ...(base.enums?.payMode || {}), ...mod[l].enums.payMode }, ...plus[l].enums, ...books[l].enums };
    extra.enums.eventType = { ...(base.enums?.eventType || {}), ...plus[l].enums.eventType };
    extra.enums.pushType = { ...mod[l].enums.pushType, ...plus[l].enums.pushType };
    extra.f = { ...(base.f || {}), ...plus[l].f };
    return [l, { translation: merge(base, extra) }];
  })),
  lng: saved && ['en', 'gu', 'hi'].includes(saved) ? saved : 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

document.documentElement.lang = i18n.language;
i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
  try {
    localStorage.setItem('rbsd_lang', lng);
  } catch {
    /* ignore */
  }
});

export default i18n;
