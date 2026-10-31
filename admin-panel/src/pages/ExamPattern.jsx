import { useTranslation } from 'react-i18next';
import { Card, PageHeader } from '../components/ui';
import { cx, loc } from '../utils/format';

const L = (en, gu, hi) => ({ en, gu, hi });

const STAGES = [
  { tone: 'bg-brand-700', label: L('Stage 1', 'તબક્કો ૧', 'चरण 1'), name: L('Preliminary Screening', 'પ્રિલિમ્સ સ્ક્રિનિંગ', 'प्रारंभिक स्क्रीनिंग'), marks: 200, note: L('1 paper, 3 hours', '૧ પેપર (૩ કલાક)', '1 पेपर (3 घंटे)') },
  { tone: 'bg-indigo-700', label: L('Stage 2', 'તબક્કો ૨', 'चरण 2'), name: L('Mains Written (Merit)', 'મુખ્ય લેખિત પરીક્ષા', 'मुख्य लिखित (मेरिट)'), marks: 1250, note: L('5 papers x 250 marks', '૫ પેપર્સ × ૨૫૦ ગુણ', '5 पेपर × 250 अंक') },
  { tone: 'bg-amber-700', label: L('Stage 3', 'તબક્કો ૩', 'चरण 3'), name: L('Interview', 'ઇન્ટરવ્યૂ', 'साक्षात्कार'), marks: 150, note: L('Personality test', 'વ્યક્તિત્વ કસોટી', 'व्यक्तित्व परीक्षण') },
  { tone: 'bg-emerald-700', label: L('Final merit', 'ફાઇનલ મેરિટ', 'अंतिम मेरिट'), name: L('Total final score', 'કુલ આખરી સ્કોર', 'कुल अंतिम स्कोर'), marks: 1400, note: L('Mains 1250 + Interview 150', 'મેઈન્સ ૧૨૫૦ + ઇન્ટરવ્યૂ ૧૫૦', 'मुख्य 1250 + साक्षात्कार 150') },
];

const PRELIMS = {
  paper: L('General Studies (GS)', 'જનરલ સ્ટડીઝ (GS)', 'सामान्य अध्ययन (GS)'),
  scope: L(
    'History, culture, polity and governance, general mental ability (reasoning), economy, geography, science and current affairs.',
    'ઇતિહાસ, સંસ્કૃતિ, બંધારણ અને રાજ્યવ્યવસ્થા, સામાન્ય માનસિક ક્ષમતા (રીઝનિંગ), અર્થતંત્ર, ભૂગોળ, વિજ્ઞાન અને કરંટ અફેર્સ.',
    'इतिहास, संस्कृति, संविधान व शासन, सामान्य मानसिक क्षमता (रीज़निंग), अर्थव्यवस्था, भूगोल, विज्ञान और करंट अफेयर्स।'
  ),
  questions: 200,
  marks: 200,
  time: L('3 hours (180 min), 0.33 negative marking', '૩ કલાક (૧૮૦ મિ.), ૦.૩૩ નેગેટિવ', '3 घंटे (180 मिनट), 0.33 नेगेटिव मार्किंग'),
};

const QUALIFYING = [
  { paper: L('Gujarati Language', 'ગુજરાતી ભાષા', 'गुजराती भाषा'), scope: L('Essay, expansion of ideas, precis writing, letters, reports and grammar.', 'નિબંધ, વિચાર વિસ્તાર, સંક્ષેપીકરણ, પત્ર, ચર્ચાપત્ર, અહેવાલ અને વ્યાકરણ.', 'निबंध, भाव विस्तार, संक्षेपण, पत्र, रिपोर्ट और व्याकरण।'), marks: 300 },
  { paper: L('English Language', 'અંગ્રેજી ભાષા', 'अंग्रेज़ी भाषा'), scope: L('Essay, precis, letter, press release, report, formal speech and grammar.', 'Essay, Precis, Letter, Press Release, Report, Formal Speech, Grammar.', 'Essay, Precis, Letter, Press Release, Report, Formal Speech, Grammar.'), marks: 300 },
];

const MERIT = [
  { paper: L('Paper 1: Essay', 'પેપર ૧: નિબંધ', 'पेपर 1: निबंध'), scope: L('Three essays on social, economic, environmental and philosophical topics.', 'સામાજિક, આર્થિક, પર્યાવરણીય, વહીવટી અને ચિંતનાત્મક વિષયો પર ૩ સર્જનાત્મક નિબંધો.', 'सामाजिक, आर्थिक, पर्यावरणीय और दार्शनिक विषयों पर 3 निबंध।') },
  { paper: L('Paper 2: GS-1', 'પેપર ૨: GS-૧', 'पेपर 2: GS-1'), scope: L('History and culture of India and Gujarat; world, India and Gujarat geography.', 'ભારત અને ગુજરાતનો ઇતિહાસ, સાંસ્કૃતિક વારસો અને વિશ્વ/ભારત/ગુજરાત ભૂગોળ.', 'भारत और गुजरात का इतिहास, सांस्कृतिक विरासत; विश्व/भारत/गुजरात का भूगोल।') },
  { paper: L('Paper 3: GS-2', 'પેપર ૩: GS-૨', 'पेपर 3: GS-2'), scope: L('Indian constitution, governance, social justice and international relations.', 'ભારતીય બંધારણ, શાસનપ્રણાલી, સામાજિક ન્યાય અને આંતરરાષ્ટ્રીય સંબંધો.', 'भारतीय संविधान, शासन, सामाजिक न्याय और अंतर्राष्ट्रीय संबंध।') },
  { paper: L('Paper 4: GS-3', 'પેપર ૪: GS-૩', 'पेपर 4: GS-3'), scope: L('Economy, science and technology, environment and disaster management.', 'અર્થતંત્ર, વિજ્ઞાન અને ટેકનોલોજી, પર્યાવરણ અને આપત્તિ વ્યવસ્થાપન.', 'अर्थव्यवस्था, विज्ञान व तकनीक, पर्यावरण और आपदा प्रबंधन।') },
  { paper: L('Paper 5: GS-4', 'પેપર ૫: GS-૪', 'पेपर 5: GS-4'), scope: L('Ethics, integrity and aptitude, plus case studies.', 'નીતિશાસ્ત્ર, સત્યનિષ્ઠા અને યોગ્યતા + કેસ સ્ટડીઝ.', 'नीतिशास्त्र, सत्यनिष्ठा और अभिक्षमता + केस स्टडी।') },
];

const TEXT = {
  title: L('Exam Pattern', 'પરીક્ષા પેટર્ન', 'परीक्षा पैटर्न'),
  subtitle: L('GPSC Class 1-2, new pattern 2025 (1400 marks merit)', 'GPSC વર્ગ ૧-૨, નવીન પરીક્ષા પેટર્ન ૨૦૨૫ (૧૪૦૦ ગુણ મેરિટ)', 'GPSC वर्ग 1-2, नया पैटर्न 2025 (1400 अंक मेरिट)'),
  prelims: L('Stage 1: Preliminary examination (200 marks)', 'તબક્કો ૧: પ્રાથમિક પરીક્ષા (૨૦૦ ગુણ)', 'चरण 1: प्रारंभिक परीक्षा (200 अंक)'),
  mains: L('Stage 2: Mains examination (new pattern)', 'તબક્કો ૨: મુખ્ય લેખિત પરીક્ષા (નવી પેટર્ન)', 'चरण 2: मुख्य परीक्षा (नया पैटर्न)'),
  qualifying: L('A. Language papers - qualifying only (marks not counted in merit)', 'A. ભાષા પેપર્સ - માત્ર પાસ થવું અનિવાર્ય (ગુણ મેરિટમાં ગણાતા નથી)', 'A. भाषा पेपर - केवल उत्तीर्ण होना अनिवार्य (अंक मेरिट में नहीं)'),
  merit: L('B. Merit papers - these 5 papers count towards final merit', 'B. મેરિટ પેપર્સ - આ ૫ પેપર્સના ગુણ ફાઇનલ મેરિટ માટે ગણાય છે', 'B. मेरिट पेपर - इन 5 पेपरों के अंक अंतिम मेरिट में गिने जाते हैं'),
  paper: L('Paper', 'પેપર', 'पेपर'),
  scope: L('Scope', 'વિષયવસ્તુ', 'विषय'),
  questions: L('Questions', 'પ્રશ્નો', 'प्रश्न'),
  marks: L('Marks', 'ગુણ', 'अंक'),
  timing: L('Time & mode', 'સમય અને પદ્ધતિ', 'समय व माध्यम'),
  qualifyingBadge: L('Qualifying', 'ક્વોલિફાઈંગ', 'क्वालीफाइंग'),
  meritTime: L('3 hours (Gujarati / English)', '૩ કલાક (ગુજ/અંગ્રેજી)', '3 घंटे (गुजराती/अंग्रेज़ी)'),
  qualTime: L('3 hours', '૩ કલાક', '3 घंटे'),
  meritTotal: L('Mains written merit', 'મેઈન્સ લેખિત મેરિટ', 'मुख्य लिखित मेरिट'),
  interview: L('Interview', 'ઇન્ટરવ્યૂ', 'साक्षात्कार'),
  finalMerit: L('Final merit', 'કુલ આખરી મેરિટ', 'अंतिम मेरिट'),
};

const Th = ({ children, className }) => <th className={cx('px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide', className)}>{children}</th>;

export default function ExamPattern() {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const x = (key) => loc(TEXT[key], lang);

  return (
    <div className="fade-in space-y-6">
      <PageHeader title={x('title')} subtitle={x('subtitle')} />

      <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] md:items-stretch">
        {STAGES.map((s, i) => (
          <div key={i} className="contents">
            <div className={cx('rounded-xl p-4 text-white shadow-sm', s.tone)}>
              <p className="text-xs font-medium uppercase tracking-wide text-white/80">{loc(s.label, lang)}</p>
              <p className="mt-1 text-sm font-semibold">{loc(s.name, lang)}</p>
              <p className="mt-2 text-3xl font-bold">{s.marks}</p>
              <p className="text-xs text-white/80">{loc(s.note, lang)}</p>
            </div>
            {i < STAGES.length - 1 && <span className="hidden items-center text-xl text-brand-500 md:flex">{i === 2 ? '=' : '→'}</span>}
          </div>
        ))}
      </div>

      <Card title={x('prelims')} bodyClass="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-brand-700 text-white">
              <tr><Th>{x('paper')}</Th><Th>{x('scope')}</Th><Th>{x('questions')} / {x('marks')}</Th><Th>{x('timing')}</Th></tr>
            </thead>
            <tbody>
              <tr className="border-b border-orange-100">
                <td className="px-4 py-3 font-semibold text-slate-900">{loc(PRELIMS.paper, lang)}</td>
                <td className="px-4 py-3 text-slate-600">{loc(PRELIMS.scope, lang)}</td>
                <td className="px-4 py-3 text-slate-800">{PRELIMS.questions} / {PRELIMS.marks}</td>
                <td className="px-4 py-3 text-slate-600">{loc(PRELIMS.time, lang)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={x('mains')} bodyClass="p-0">
        <p className="border-b border-orange-100 bg-orange-50/60 px-4 py-2.5 text-sm font-semibold text-slate-800">{x('qualifying')}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-brand-700 text-white">
              <tr><Th>{x('paper')}</Th><Th>{x('scope')}</Th><Th>{x('marks')}</Th><Th>{x('timing')}</Th></tr>
            </thead>
            <tbody>
              {QUALIFYING.map((r, i) => (
                <tr key={i} className="border-b border-orange-100 last:border-0">
                  <td className="px-4 py-3 font-semibold text-slate-900">{loc(r.paper, lang)}</td>
                  <td className="px-4 py-3 text-slate-600">{loc(r.scope, lang)}</td>
                  <td className="px-4 py-3 text-slate-800">{r.marks} <span className="ml-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-600/20">{x('qualifyingBadge')}</span></td>
                  <td className="px-4 py-3 text-slate-600">{x('qualTime')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="border-y border-orange-100 bg-orange-50/60 px-4 py-2.5 text-sm font-semibold text-slate-800">{x('merit')}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-amber-700 text-white">
              <tr><Th>{x('paper')}</Th><Th>{x('scope')}</Th><Th>{x('marks')}</Th><Th>{x('timing')}</Th></tr>
            </thead>
            <tbody>
              {MERIT.map((r, i) => (
                <tr key={i} className="border-b border-orange-100 last:border-0">
                  <td className="px-4 py-3 font-semibold text-slate-900">{loc(r.paper, lang)}</td>
                  <td className="px-4 py-3 text-slate-600">{loc(r.scope, lang)}</td>
                  <td className="px-4 py-3 text-slate-800">250</td>
                  <td className="px-4 py-3 text-slate-600">{x('meritTime')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        {[[x('meritTotal'), 1250, 'border-t-brand-600'], [x('interview'), 150, 'border-t-amber-600'], [x('finalMerit'), 1400, 'border-t-emerald-600']].map(([label, v, border]) => (
          <div key={label} className={cx('card border-t-4 p-4 text-center', border)}>
            <p className="text-3xl font-bold text-slate-900">{v}</p>
            <p className="mt-1 text-sm font-medium text-slate-600">{label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
