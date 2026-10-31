/** Fixed checklist items from the Arambh Batch brochure (Day-1 action plan + 3-year milestone tracker). */
const t = (en, gu, hi) => ({ en, gu, hi });

module.exports = [
  { key: 'day1_syllabus', group: 'day1', order: 1,
    title: t('GPSC syllabus print', 'GPSC સિલેબસ પ્રિન્ટ', 'GPSC सिलेबस प्रिंट'),
    detail: t('Print the full Prelims (200 M) and Mains (5 GS + 2 language papers) syllabus and put it on the study table.', 'પ્રિલિમ્સ (૨૦૦ M) અને મેઈન્સ (૫ GS + ૨ ભાષા)ના સંપૂર્ણ સિલેબસની પ્રિન્ટ કરાવી સ્ટડી ટેબલ પર લગાવવી.', 'प्रारंभिक (200 M) और मुख्य (5 GS + 2 भाषा) का पूरा सिलेबस प्रिंट करके स्टडी टेबल पर लगाएं।') },
  { key: 'day1_books', group: 'day1', order: 2,
    title: t('GCERT / NCERT collection', 'GCERT/NCERT કલેક્શન', 'GCERT/NCERT संग्रह'),
    detail: t('Collect Std 6-12 social science, history and geography books.', 'ધોરણ ૬ થી ૧૨ ની સામાજિક વિજ્ઞાન, ઇતિહાસ, ભૂગોળ બુક્સ સેટ કરવી.', 'कक्षा 6 से 12 की सामाजिक विज्ञान, इतिहास, भूगोल की किताबें जुटाएं।') },
  { key: 'day1_newspaper', group: 'day1', order: 3,
    title: t('Newspaper selection', 'અખબારની પસંદગી', 'अखबार का चयन'),
    detail: t('Pick one leading Gujarati or English newspaper and start reading every morning.', 'રોજ સવારે એક અગ્રણી ગુજરાતી અથવા અંગ્રેજી અખબાર વાંચવાની શરૂઆત કરવી.', 'रोज़ सुबह एक प्रमुख गुजराती या अंग्रेज़ी अखबार पढ़ना शुरू करें।') },
  { key: 'day1_notebooks', group: 'day1', order: 4,
    title: t('Separate notebooks', 'સેપરેટ નોટબુક્સ', 'अलग नोटबुक'),
    detail: t('One 200-page unruled A4 notebook per subject.', 'દરેક વિષય માટે ૨૦૦ પેજની A4 સાઈઝની અનરૂલ્ડ નોટબુક્સ બનાવવી.', 'हर विषय के लिए 200 पेज की A4 अनरूल्ड नोटबुक बनाएं।') },
  { key: 'day1_mentor', group: 'day1', order: 5,
    title: t('Mentor connect', 'મેન્ટર કનેક્ટ', 'मेंटर कनेक्ट'),
    detail: t('Set the first weekly study plan with the institute foundation mentor.', 'સંસ્થાના ફાઉન્ડેશન મેન્ટર સાથે પ્રથમ અઠવાડિયાનો સ્ટડી પ્લાન સેટ કરવો.', 'संस्था के फाउंडेशन मेंटर के साथ पहले सप्ताह का स्टडी प्लान तय करें।') },

  { key: 'year1', group: 'milestone', order: 1,
    title: t('Year 1 - NCERT basics 100% complete', 'વર્ષ ૧ - NCERT બેઝિક્સ ૧૦૦% પૂર્ણ', 'वर्ष 1 - NCERT बेसिक्स 100% पूर्ण'),
    detail: t('Benchmark: 55%+ on the Year-1 assessment test.', 'બેન્ચમાર્ક: પ્રથમ વર્ષ મૂલ્યાંકન ટેસ્ટમાં ૫૫%+', 'बेंचमार्क: प्रथम वर्ष मूल्यांकन टेस्ट में 55%+') },
  { key: 'year2', group: 'milestone', order: 2,
    title: t('Year 2 - GS 1 to 4 self-notes ready', 'વર્ષ ૨ - GS ૧ થી ૪ સેલ્ફ નોટ્સ રેડી', 'वर्ष 2 - GS 1 से 4 सेल्फ नोट्स तैयार'),
    detail: t('Mains evaluation of GS 1-4, Essay and both language papers completed.', 'GS ૧ થી ૪, નિબંધ અને બંને ભાષા પેપર્સનું મેઈન્સ મૂલ્યાંકન પૂર્ણ.', 'GS 1 से 4, निबंध और दोनों भाषा पेपर का मुख्य मूल्यांकन पूर्ण।') },
  { key: 'year3', group: 'milestone', order: 3,
    title: t('Year 3 - 50+ mocks & DAF training', 'વર્ષ ૩ - ૫૦+ મોક્સ અને DAF તાલીમ', 'वर्ष 3 - 50+ मॉक और DAF प्रशिक्षण'),
    detail: t('PYQ analysis, Prelims & Mains mocks, current affairs and 150-mark interview mocks.', 'PYQs, પ્રિલિમ્સ અને મેઈન્સ મોક્સ, કરંટ અફેર્સ અને ૧૫૦ ગુણ મોક ઇન્ટરવ્યૂ.', 'PYQs, प्रारंभिक व मुख्य मॉक, करंट अफेयर्स और 150 अंक के मॉक इंटरव्यू।') },
  { key: 'result', group: 'milestone', order: 4,
    title: t('Final result - success in first attempt', 'અંતિમ પરિણામ - પ્રથમ પ્રયાસે સફળતા', 'अंतिम परिणाम - प्रथम प्रयास में सफलता'),
    detail: t('Selection as GPSC Class 1/2 officer.', 'GPSC વર્ગ ૧/૨ અધિકારી તરીકે પસંદગી.', 'GPSC वर्ग 1/2 अधिकारी के रूप में चयन।') },
];
