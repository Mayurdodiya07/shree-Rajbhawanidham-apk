import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en';
import gu from './gu';
import hi from './hi';
import syl from './syl';

export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'gu', label: 'ગુજરાતી', short: 'ગુ' },
  { code: 'hi', label: 'हिन्दी', short: 'हि' },
];

/** one level of deep merge: add the new groups (syl) and extend nav / enums without touching the rest */
function merge(base, extra) {
  return { ...base, syl: { ...(base.syl || {}), ...extra.syl }, nav: { ...base.nav, ...extra.nav }, enums: { ...base.enums, ...extra.enums } };
}

const saved = (() => {
  try {
    return localStorage.getItem('rbsd_lang');
  } catch {
    return null;
  }
})();

i18n.use(initReactI18next).init({
  resources: { en: { translation: merge(en, syl.en) }, gu: { translation: merge(gu, syl.gu) }, hi: { translation: merge(hi, syl.hi) } },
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
