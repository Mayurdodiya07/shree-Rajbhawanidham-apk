/**
 * Additive seed: adds the brochure's Standard Resource Directory and Answer Writing Craft
 * to Study Material. Safe to re-run (upserts by English title); does not touch other data.
 *   npm run seed:guide
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const M = require('./models');

const t = (en, gu, hi) => ({ en, gu, hi });

/** [paper, title en, title gu, description] */
const books = [
  ['GS1', 'Ancient & Medieval India - NCERT Class 11, R.S. Sharma, Satish Chandra', 'પ્રાચીન અને મધ્યકાલીન ભારત - NCERT ધોરણ ૧૧, આર.એસ. શર્મા, સતીશ ચંદ્ર', 'History & Culture (GS 1). Tier 2 - standard reference.'],
  ['GS1', 'Modern India - Spectrum (Rajiv Ahir)', 'આધુનિક ભારત - સ્પેક્ટ્રમ (રાજીવ આહિર)', 'History & Culture (GS 1). Tier 2 - standard reference.'],
  ['GS1', 'History of Gujarat - University Granth Nirman Board (Dr. Ishwar Pandya / Harprasad Shastri)', 'ગુજરાતનો ઇતિહાસ - યુનિવર્સિટી ગ્રંથ નિર્માણ બોર્ડ (ડૉ. ઈશ્વર પાંડવ / હરિપ્રસાદ શાસ્ત્રી)', 'History & Culture (GS 1). Maitrak, Solanki, Vaghela, Sultanate and Maratha periods.'],
  ['GS1', 'Art & Culture of India - Nitin Singhania / NCERT Fine Arts', 'ભારતની કલા અને સંસ્કૃતિ - નીતિન સિંઘાનિયા / NCERT ફાઇન આર્ટ્સ', 'History & Culture (GS 1). Tier 2 - standard reference.'],
  ['GS1', 'Tribal Culture - Gujarat Vidyapith publications', 'આદિવાસી સંસ્કૃતિ - ગુજરાત વિદ્યાપીઠ પ્રકાશનો', 'History & Culture (GS 1).'],
  ['GS1', 'Physical Geography - NCERT Class 11 & 12', 'ભૌતિક ભૂગોળ - NCERT ધોરણ ૧૧ અને ૧૨', 'Geography & Environment (GS 1). Tier 1 - foundation.'],
  ['GS1', 'Gujarat Geography - University Granth Nirman Board (Manjul Sir / Prof. Jani)', 'ગુજરાતની ભૂગોળ - યુનિવર્સિટી ગ્રંથ નિર્માણ બોર્ડ (મંજુલ સર / પ્રો. જાની)', 'Geography & Environment (GS 1). Tier 2.'],
  ['GS1', 'Oxford Student Atlas (map practice - mandatory)', 'ઓક્સફોર્ડ સ્ટુડન્ટ એટલાસ (નકશા પ્રેક્ટિસ માટે અનિવાર્ય)', 'Geography & Environment (GS 1). Daily map practice.'],
  ['GS1', 'Environment - Shankar IAS / NCERT Biology', 'પર્યાવરણ - શંકર IAS એન્વાયરમેન્ટ / NCERT બાયોલોજી', 'Geography & Environment (GS 1).'],
  ['GS1', 'Disaster Management - NDMA reports and government publications', 'ડિઝાસ્ટર મેનેજમેન્ટ - NDMA રિપોર્ટ્સ અને સરકારી પરિપત્રો', 'Geography & Environment (GS 1).'],
  ['GS2', 'Indian Polity - M. Laxmikanth (best reference)', 'ભારતીય રાજ્યવ્યવસ્થા - M. લક્ષ્મીકાંત (સર્વશ્રેષ્ઠ ગ્રંથ)', 'Constitution & Governance (GS 2). Tier 2 - standard reference.'],
  ['GS2', 'Panchayati Raj - Kishore Parmar / Yuva Upnishad book', 'પંચાયતી રાજ - કિશોર પરમાર / યુવા ઉપનિષદ પુસ્તક', 'Constitution & Governance (GS 2).'],
  ['GS2', 'Governance - 2nd ARC reports and Gujarat administrative reforms', 'ગવર્નન્સ - ૨ જા ARC ના મુખ્ય અહેવાલો, રાજ્ય વહીવટી સુધારા', 'Constitution & Governance (GS 2). Tier 3 - official data.'],
  ['GS2', 'Social Justice - government welfare schemes and constitutional provisions', 'સામાજિક ન્યાય - સરકારી કલ્યાણકારી યોજનાઓ અને બંધારણીય જોગવાઈઓ', 'Constitution & Governance (GS 2).'],
  ['GS2', 'International Relations - MEA website and daily newspaper', 'આંતરરાષ્ટ્રીય સંબંધો - MEA વેબસાઇટ અને દૈનિક સંપાદકીય', 'Constitution & Governance (GS 2).'],
  ['GS3', 'Indian Economy - Nitin Singhania / Ramesh Singh / Vivek Singh', 'ભારતીય અર્થતંત્ર - નીતિન સિંઘાનિયા / રમેશ સિંહ / વિવેક સિંહ', 'Economy, Science & Tech (GS 3). Tier 2.'],
  ['GS3', 'Budget & Survey - Gujarat and Union annual budget / Economic Survey', 'બજેટ અને સર્વે - ગુજરાત અને ભારત સરકારનું વાર્ષિક અંદાજપત્ર', 'Economy, Science & Tech (GS 3). Tier 3 - official data.'],
  ['GS3', 'Science & Technology - ISRO / DRDO updates, Space, AI, Biotech', 'સાયન્સ અને ટેકનોલોજી - ISRO/DRDO અપડેટ્સ, સ્પેસ, AI, બાયોટેક', 'Economy, Science & Tech (GS 3).'],
  ['GS4', 'Ethics, Integrity & Aptitude - Lexicon', 'નીતિશાસ્ત્ર, સત્યનિષ્ઠા અને યોગ્યતા - Lexicon', 'Ethics (GS 4). Includes case-study practice.'],
  ['ESSAY', 'Essay - Drishti Essay book and selected quotation collection', 'નિબંધ - દૃષ્ટિ નિબંધ બુક અને વિશિષ્ટ ક્વોટ્સ સંગ્રહ', 'Essay paper (250 marks).'],
  ['GUJARATI', 'Gujarati Language - Dr. Vipin Trivedi grammar and Akshar Prakashan essay / drafting guide', 'ગુજરાતી ભાષા - ડૉ. વિપિન ત્રિવેદી વ્યાકરણ અને અક્ષર પ્રકાશન નિબંધ-ડ્રાફ્ટિંગ ગાઇડ', 'Qualifying paper (300 marks). Essay, precis and drafting rules.'],
  ['ENGLISH', 'English Language - Wren & Martin High School Grammar / Word Power Made Easy (Norman Lewis)', 'અંગ્રેજી ભાષા - Wren & Martin High School Grammar / Word Power Made Easy (Norman Lewis)', 'Qualifying paper (300 marks). Precis writing, formal drafting, basic grammar.'],
];

const guideTitle = t(
  'Mains Answer Writing - 3-Tier Framework (10 & 15 marker)',
  'મુખ્ય પરીક્ષા ઉત્તર લેખન - ૩-ટીયર ફ્રેમવર્ક (૧૦ અને ૧૫ માર્કર)',
  'मुख्य परीक्षा उत्तर लेखन - 3-टियर फ्रेमवर्क (10 व 15 अंक)'
);

const guideDesc = `The ideal structure for a 10 or 15 mark answer:
1. Introduction (15% - 2 to 3 lines): crisp definition, current-affairs data or a constitutional article.
2. Main body (60% - multi-dimensional analysis): break into sub-headings or bullet points; use PESTLE (social, economic, political, technological, environmental).
3. Gujarat perspective: cite state-government schemes and initiatives.
4. Conclusion (15% - 2 to 3 lines): positive, forward-looking and solution-oriented; link to SDGs or a government vision.

Do:
- Answer exactly what the question asks, without beating around the bush.
- Underline keywords with a pencil or pen.
- Include Gujarat-specific examples and schemes.
- Use small diagrams, flowcharts or maps with relevant data.
- Follow the time limit per question (7 to 8 minutes).

Don't:
- Do not write long paragraphs (avoid walls of text).
- Do not express extreme negative or political opinions.
- Do not write vague facts or wrong data.
- Do not leave any question unattempted.
- Do not exceed the word limit and spoil time for the next question.

Essay paper (250 marks) strategy: use three dimensions - (1) historical and social perspective, (2) current government policies and constitutional provisions, (3) a futuristic, positive conclusion.`;

const run = async () => {
  await connectDB();
  const batch = await M.Batch.findOne({ code: 'ARAMBH-26' });
  const subjects = await M.Subject.find();
  const byPaper = Object.fromEntries(subjects.map((s) => [s.paper, s._id]));
  if (!subjects.length) console.warn('No subjects found - run "npm run seed" first to link materials to subjects.');

  const upsert = (doc) => M.Material.updateOne({ 'title.en': doc.title.en }, { $set: doc }, { upsert: true });

  for (const [paper, en, gu, description] of books) {
    await upsert({ title: { en, gu }, type: 'book', subject: byPaper[paper], batch: batch?._id, description, isPublished: true });
  }
  await upsert({ title: guideTitle, type: 'notes', subject: byPaper.GS1, batch: batch?._id, description: guideDesc, isPublished: true });

  console.log(`Study material upserted: ${books.length} books + 1 answer-writing guide.`);
  await mongoose.disconnect();
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
