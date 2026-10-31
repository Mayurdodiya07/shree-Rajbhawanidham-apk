require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const M = require('./models');

const t = (en, gu, hi) => ({ en, gu, hi });

const subjectsData = [
  { name: t('General Studies (Prelims)', 'જનરલ સ્ટડીઝ (પ્રિલિમ્સ)', 'सामान्य अध्ययन (प्रारंभिक)'), paper: 'PRELIMS_GS' },
  { name: t('CSAT / Aptitude', 'સીસેટ / એપ્ટિટ્યુડ', 'सीसैट / अभिक्षमता'), paper: 'CSAT' },
  { name: t('GS-1 History, Culture & Geography', 'GS-1 ઇતિહાસ, સંસ્કૃતિ અને ભૂગોળ', 'GS-1 इतिहास, संस्कृति और भूगोल'), paper: 'GS1' },
  { name: t('GS-2 Polity & Governance', 'GS-2 બંધારણ અને શાસન', 'GS-2 संविधान और शासन'), paper: 'GS2' },
  { name: t('GS-3 Economy, Science & Tech', 'GS-3 અર્થતંત્ર, વિજ્ઞાન અને ટેકનોલોજી', 'GS-3 अर्थव्यवस्था, विज्ञान और तकनीक'), paper: 'GS3' },
  { name: t('GS-4 Ethics & Aptitude', 'GS-4 નીતિશાસ્ત્ર અને યોગ્યતા', 'GS-4 नीतिशास्त्र और अभिक्षमता'), paper: 'GS4' },
  { name: t('Essay', 'નિબંધ', 'निबंध'), paper: 'ESSAY' },
  { name: t('Gujarati Language', 'ગુજરાતી ભાષા', 'गुजराती भाषा'), paper: 'GUJARATI' },
  { name: t('English Language', 'અંગ્રેજી ભાષા', 'अंग्रेज़ी भाषा'), paper: 'ENGLISH' },
  { name: t('Interview / DAF', 'ઇન્ટરવ્યૂ / DAF', 'साक्षात्कार / DAF'), paper: 'INTERVIEW' },
];

const q = (year, qn, from, to, title, theme, topics) => ({ year, quarterNo: qn, monthFrom: from, monthTo: to, title, theme, topics });

const quarters = [
  q(1, 1, 1, 3, t('Geography & Mapping Basics', 'ભૂગોળ, મેપિંગ અને રીઝનિંગ પાયો', 'भूगोल, मैपिंग और रीज़निंग की नींव'), 'Foundation', [
    { subject: 'Physical & Indian Geography', sources: 'GCERT / NCERT Std 6-11: Earth structure, climate, soil, river systems', target: 'Map 20 places of India & world every week' },
    { subject: 'Geography of Gujarat', sources: 'Districts, geographical regions, minerals, wildlife sanctuaries', target: 'District-wise blank map drawing practice' },
    { subject: 'Mental Ability & Reasoning (Basic)', sources: 'Number system, units, series, direction, difference', target: 'Daily 15 questions practice' },
  ]),
  q(1, 2, 4, 6, t('History & Cultural Introduction', 'ઇતિહાસ અને સાંસ્કૃતિક પરિચય', 'इतिहास और सांस्कृतिक परिचय'), 'Foundation', [
    { subject: 'Ancient & Medieval India', sources: 'Indus Valley, Vedic age, Maurya, Gupta, Delhi Sultanate, Mughal', target: 'Timeline charts and dynasty classification' },
    { subject: 'Ancient History of Gujarat', sources: 'Maitrak, Solanki, Vaghela, Sultanate rule', target: 'Historical sites list and notes' },
    { subject: 'Cultural Heritage (Basic)', sources: 'Architecture, sculpture, folk arts, festivals and fairs', target: 'Cultural flashcards' },
  ]),
  q(1, 3, 7, 9, t('Constitution & Polity Basics', 'ભારતીય બંધારણ અને રાજ્યવ્યવસ્થા પાયો', 'भारतीय संविधान और राजव्यवस्था की नींव'), 'Foundation', [
    { subject: 'Constitutional Framework', sources: 'Preamble, citizenship, fundamental rights (Arts 12-35), DPSP, fundamental duties', target: 'Article-wise list and notes' },
    { subject: 'Organs of Government', sources: 'President, Parliament, Supreme Court, Governor, Legislature, Panchayati Raj', target: 'Constitutional amendments and case studies' },
  ]),
  q(1, 4, 10, 12, t('Economy, Science & Year-1 Revision', 'અર્થતંત્ર, સાયન્સ અને પ્રથમ વર્ષ રિવિઝન', 'अर्थव्यवस्था, विज्ञान और प्रथम वर्ष पुनरावृत्ति'), 'Foundation', [
    { subject: 'Basic Economy & Science', sources: 'GDP, inflation, budget terms, NCERT Science 8-10, environment & ecology', target: 'Economic terminology dictionary' },
    { subject: 'Year-1 Assessment Test', sources: 'Combined revision of all GCERT/NCERT subjects', target: '10 full mock tests, benchmark 55%+' },
  ]),
  q(2, 5, 13, 15, t('Advanced Polity & Governance', 'એડવાન્સ બંધારણ અને જાહેર વહીવટ', 'उन्नत संविधान और लोक प्रशासन'), 'Mains & Advanced', [
    { subject: 'Polity (Laxmikanth)', sources: 'Centre-State relations, judicial activism, constitutional bodies', target: 'Answer writing on current constitutional issues' },
    { subject: 'Public Administration & Governance', sources: 'Good governance, citizen charter, e-governance, RTI Act, 2nd ARC', target: '15 mark questions practice for GS-2' },
  ]),
  q(2, 6, 16, 18, t('Indian Economy & Ethics', 'ભારતીય અર્થતંત્ર અને નીતિશાસ્ત્ર', 'भारतीय अर्थव्यवस्था और नीतिशास्त्र'), 'Mains & Advanced', [
    { subject: 'Economy (GS-3)', sources: 'Agriculture, industrial policy, NITI Aayog, banking, Gujarat budget', target: 'Data-based 250 mark answers' },
    { subject: 'Ethics (GS-4)', sources: 'Human values, public service ethics, integrity, case studies', target: 'Solve administrative case studies' },
  ]),
  q(2, 7, 19, 21, t('Language Qualifying Papers', 'ભાષા લાયકાત પેપર્સ', 'भाषा क्वालिफाइंग पेपर'), 'Mains & Advanced', [
    { subject: 'Gujarati (Paper A, 300 marks)', sources: 'Essay, letters, precis, report, grammar', target: '1 full essay and 2 drafting formats weekly' },
    { subject: 'English (Paper B, 300 marks)', sources: 'Formal letters, press release, report, speech, precis, grammar', target: '2 English drafting topics weekly' },
  ]),
  q(2, 8, 22, 24, t('Culture, Science-Tech & Simulation', 'કલ્ચર, સાયન્સ-ટેક અને સિમ્યુલેશન', 'संस्कृति, विज्ञान-तकनीक और सिमुलेशन'), 'Mains & Advanced', [
    { subject: 'Culture & Science-Tech', sources: 'NBT books, tribal culture, ISRO/DRDO, AI, biotech, nuclear policy', target: 'Data and scientific fact presentation' },
    { subject: 'Year-2 Mains Evaluation', sources: 'Full evaluation of GS 1-4, Essay and both language papers', target: 'Faculty one-on-one copy evaluation' },
  ]),
  q(3, 9, 25, 27, t('Micro-Notes Revision & PYQ Analysis', 'માઇક્રો-નોટ્સ રિવિઝન અને PYQ વિશ્લેષણ', 'माइक्रो-नोट्स रिवीज़न और PYQ विश्लेषण'), 'Exam Mode', [
    { subject: 'PYQ Analysis', sources: 'Last 10 years GPSC class 1/2, DySO and STI papers, theme-wise', target: 'Identify most-repeated topics' },
    { subject: 'Micro-Notes Finalization', sources: '10-12 page summary sheets, mnemonics, data tables per subject', target: 'Whole syllabus revised in last-day revision' },
  ]),
  q(3, 10, 28, 30, t('Prelims Mock Test Series', 'પ્રિલિમ્સ મોક ટેસ્ટ સિરીઝ', 'प्रारंभिक मॉक टेस्ट सीरीज़'), 'Exam Mode', [
    { subject: 'Subject-wise Mock Tests', sources: '40 tests (4 sectional tests per subject, 100 marks each)', target: 'Identify weak areas' },
    { subject: 'Full-Length Simulation Test', sources: '25 full-length papers (real OMR, 200 marks, negative marking)', target: 'Solve 200 questions in 180 minutes' },
  ]),
  q(3, 11, 31, 33, t('Mains Simulation & Time-Control', 'મેઇન્સ સિમ્યુલેશન અને ટાઇમ-કંટ્રોલ', 'मेन्स सिमुलेशन और टाइम-कंट्रोल'), 'Exam Mode', [
    { subject: 'Full Mock Mains Exam', sources: '5 full-day mains tests (250 marks each) and 2 language papers', target: 'Complete 3-hour papers within time' },
    { subject: 'Model Answer & Debriefing', sources: 'Topper answers and live discussion after each test', target: 'Add 1-2 marks per question' },
  ]),
  q(3, 12, 34, 36, t('Personality Test (150 Marks), DAF & Mock Interview', 'વ્યક્તિત્વ કસોટી (૧૫૦ ગુણ), DAF અને મોક ઇન્ટરવ્યૂ', 'व्यक्तित्व परीक्षण (150 अंक), DAF और मॉक इंटरव्यू'), 'Exam Mode', [
    { subject: 'DAF Analysis', sources: 'Questions on education, hobbies, work experience and optional topics', target: 'One-to-one counselling with ex-officers' },
    { subject: 'Simulated Mock Interview', sources: 'Video-recorded panel interviews with body-language feedback', target: 'Build confident, balanced views' },
  ]),
];

const sampleQuestions = [
  ['Who was the founder of the Maurya dynasty?', 'મૌર્ય વંશના સ્થાપક કોણ હતા?', ['Ashoka', 'Chandragupta Maurya', 'Bindusara', 'Harsha'], 1, 'easy'],
  ['Which Article of the Constitution deals with the Right to Equality?', 'બંધારણની કઈ કલમ સમાનતાના અધિકાર સાથે સંબંધિત છે?', ['Article 14', 'Article 19', 'Article 21', 'Article 32'], 0, 'easy'],
  ['Which is the longest river of Gujarat?', 'ગુજરાતની સૌથી લાંબી નદી કઈ છે?', ['Tapi', 'Sabarmati', 'Narmada', 'Mahi'], 2, 'medium'],
  ['The Rani ki Vav at Patan was built during which dynasty?', 'પાટણની રાણકી વાવ કયા વંશના સમયમાં બંધાઈ?', ['Maitrak', 'Solanki', 'Vaghela', 'Gupta'], 1, 'medium'],
  ['Who is the Constitutional head of a State?', 'રાજ્યના બંધારણીય વડા કોણ છે?', ['Chief Minister', 'Governor', 'Speaker', 'Chief Justice'], 1, 'easy'],
  ['Which of these is a direct tax?', 'આમાંથી કયો પ્રત્યક્ષ કર છે?', ['GST', 'Customs duty', 'Income tax', 'Excise duty'], 2, 'easy'],
  ['Which organisation launched Chandrayaan-3?', 'ચંદ્રયાન-3 કઈ સંસ્થાએ લોન્ચ કર્યું?', ['DRDO', 'ISRO', 'NASA', 'BARC'], 1, 'easy'],
  ['Which committee recommended the Panchayati Raj system in 1957?', '1957માં પંચાયતી રાજ વ્યવસ્થાની ભલામણ કઈ સમિતિએ કરી?', ['Ashok Mehta', 'Balwantrai Mehta', 'Sarkaria', 'Santhanam'], 1, 'hard'],
];

const run = async () => {
  await connectDB();
  await Promise.all(Object.values(M).map((Model) => Model.deleteMany({})));
  await mongoose.connection.collection('counters').deleteMany({});

  const admin = await M.User.create({
    name: 'Administrator', email: 'admin@rajbhavani.com', phone: '9586171190', password: 'Admin@123', role: 'admin', language: 'en',
  });
  const mentor = await M.User.create({
    name: 'Mentor Teacher', email: 'mentor@rajbhavani.com', phone: '9000000001', password: 'Mentor@123', role: 'teacher', language: 'gu',
  });

  const batch = await M.Batch.create({
    name: 'Arambh Batch 2026', code: 'ARAMBH-26', status: 'active', capacity: 100,
    startDate: new Date('2026-06-01'), endDate: new Date('2029-05-31'),
    description: 'Graduation integrated 3-year GPSC Class 1/2 master plan (1400 marks pattern)',
  });

  const subjects = await M.Subject.insertMany(subjectsData.map((s, i) => ({ ...s, order: i + 1 })));
  await M.Quarter.insertMany(quarters.map((x) => ({ ...x, batch: batch._id })));

  const questions = await M.Question.insertMany(
    sampleQuestions.map(([en, gu, opts, correct, difficulty], i) => ({
      subject: subjects[i % 2 === 0 ? 2 : 3]._id,
      question: { en, gu },
      options: opts.map((o) => ({ en: o })),
      correctIndex: correct,
      difficulty,
    }))
  );

  await M.Test.create({
    title: t('Daily 20 MCQs - Day 1', 'દૈનિક ૨૦ MCQs - દિવસ ૧', 'दैनिक 20 MCQs - दिन 1'),
    type: 'daily', batch: batch._id, questions: questions.map((x) => x._id), durationMinutes: 20,
    totalMarks: questions.length * 2, negativeMarking: 0.33, status: 'published',
  });
  await M.Test.create({
    title: t('Full-Length Prelims Mock 1', 'ફુલ-લેન્થ પ્રિલિમ્સ મોક ૧', 'फुल-लेंथ प्रारंभिक मॉक 1'),
    type: 'full_length', batch: batch._id, questions: [], durationMinutes: 180, totalMarks: 200, negativeMarking: 0.33, status: 'draft',
  });

  await M.Material.create({
    title: t('GCERT Std 6-12 Social Science Set', 'GCERT ધોરણ ૬-૧૨ સામાજિક વિજ્ઞાન સેટ', 'GCERT कक्षा 6-12 सामाजिक विज्ञान'),
    type: 'book', subject: subjects[2]._id, batch: batch._id, url: 'https://gcert.gujarat.gov.in', description: 'Foundation reading for Year 1',
  });

  await M.Notice.create({
    title: t('Welcome to Arambh Batch', 'આરંભ બેચમાં આપનું સ્વાગત છે', 'आरंभ बैच में आपका स्वागत है'),
    body: t('Please collect your syllabus print and start with Day-1 action plan.', 'કૃપા કરીને સિલેબસ પ્રિન્ટ મેળવો અને ડે-૧ એક્શન પ્લાન શરૂ કરો.', 'कृपया सिलेबस प्रिंट लें और डे-1 एक्शन प्लान शुरू करें।'),
    priority: 'important', createdBy: admin._id,
  });

  const soon = new Date(Date.now() + 3 * 864e5);
  await M.Event.create({
    title: t('Guest Lecture by Deputy Collector', 'ડેપ્યુટી કલેક્ટર દ્વારા ગેસ્ટ લેક્ચર', 'डिप्टी कलेक्टर द्वारा अतिथि व्याख्यान'),
    type: 'guest_lecture', speaker: 'Deputy Collector (GPSC successful officer)', startAt: soon, venue: 'Gandhinagar Campus', batch: batch._id,
  });

  const names = [
    ['Mayursinh Dodiya', 'Gandhinagar'], ['Harshil Chauhan', 'Ahmedabad'], ['Kavya Solanki', 'Surat'],
    ['Dhruv Parmar', 'Rajkot'], ['Meera Vaghela', 'Vadodara'], ['Yuvraj Zala', 'Bhavnagar'],
    ['Nidhi Rathod', 'Mehsana'], ['Karan Gohil', 'Junagadh'], ['Pooja Dabhi', 'Anand'], ['Smit Rana', 'Kutch'],
  ];
  let i = 0;
  for (const [name, city] of names) {
    const student = await M.User.create({
      name, city, phone: `98000000${String(10 + i)}`, email: `${name.split(' ')[0].toLowerCase()}@example.com`,
      password: 'Student@123', role: 'student', batch: batch._id, college: 'Gujarat University', course: 'B.A.', language: ['gu', 'en', 'hi'][i % 3],
    });
    const total = 60000;
    const fee = new M.Fee({ student: student._id, batch: batch._id, totalAmount: total, discount: i % 3 === 0 ? 5000 : 0, dueDate: new Date(Date.now() + 30 * 864e5) });
    if (i % 4 !== 3) {
      fee.payments.push({ amount: i % 2 === 0 ? 20000 : 10000, date: new Date(Date.now() - (i % 5) * 20 * 864e5), mode: ['cash', 'upi', 'bank'][i % 3] });
    }
    await fee.save();
    i += 1;
  }

  console.log('\nSeed complete.');
  console.log('Admin login  : admin@rajbhavani.com / Admin@123');
  console.log('Mentor login : mentor@rajbhavani.com / Mentor@123');
  console.log('Student login: 9800000010 / Student@123 (phones 9800000010 - 9800000019)');
  await mongoose.disconnect();
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});


