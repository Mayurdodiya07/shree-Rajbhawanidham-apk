const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { runLogged, AIError } = require('./aiTutor');

/**
 * AI check of an admission certificate (leaving / caste / birth certificate): does the caste written on the document
 * belong to the caste / samaj the candidate picked on the form? It is only a helper for the office - the admin still
 * verifies every admission by hand. Nothing here ever blocks a submission.
 *
 * Result statuses:
 *   verified   - the document's caste matches the chosen samaj            (green "AI-verified" badge)
 *   partial    - the document says Rajput but not which samaj               (office checks the samaj)
 *   mismatch   - the document names a different caste / samaj
 *   not_found  - no caste is written on this document (common on birth certificates)
 *   unreadable - not a certificate, or too blurred to read
 *   error      - the AI could not be reached; the office checks by hand
 */

/** The samaj list of the admission form (same text as the app's dropdown) */
const CASTES = [
  'શ્રી કારડીયા રાજપૂત સમાજ',
  'શ્રી નાડોદા રાજપૂત સમાજ',
  'શ્રી ગુર્જર રાજપૂત સમાજ',
  'શ્રી જિકારા રાજપૂત સમાજ',
  'શ્રી રાપર-પ્રાથર રાજપૂત સમાજ',
  'શ્રી વાવ-થરાદ-સુઇગામ રાજપૂત સમાજ',
  'શ્રી બાવનવાંટા રાજપૂત સમાજ',
  'શ્રી હિંદવાણી રાજપૂત સમાજ',
];

/** Document titles (as the app sends them) that can carry the caste */
const CHECKABLE = ['caste certificate', 'leaving certificate', 'birth certificate'];

const MIME = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const mimeOf = (name) => MIME[path.extname(String(name || '')).toLowerCase()] || null;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const SYSTEM =
  'You check Indian (Gujarat) school leaving certificates, caste certificates and birth certificates for an admission office. ' +
  'You only read what is written on the document. You never guess or invent text. Answer in strict JSON.';

const prompt = (caste, name) => `The candidate filled an admission form.
Chosen caste / samaj: "${caste}"
${name ? `Candidate name on the form: "${name}"\n` : ''}
The institute's samaj list (Gujarati), numbered:
${CASTES.map((c, i) => `${i + 1}. ${c}`).join('\n')}

Read the attached document. It may be in Gujarati, Hindi or English, printed or handwritten. The caste is usually in a field such as
"જ્ઞાતિ", "જાતિ", "Caste", "Cast", "Religion & Caste", "ધર્મ અને જ્ઞાતિ" or "જાતિ / પેટા જાતિ".
Spellings differ (Karadiya / Kardiya / કારડિયા / કરડીયા, Nadoda / Nadora / નાડોદા, Gurjar / Gujjar, Rajput / Rajpoot / રજપૂત).
A samaj may be named by its sub-caste (e.g. "Karadiya Rajput") or only as "Rajput" / "Hindu Rajput".
A regional samaj (Rapar-Prathar, Vav-Tharad-Suigam, Bavanvanta, Hindvani) usually appears only as "Rajput" on documents.

Reply with this JSON only:
{
  "isCertificate": true/false,          // is this a leaving / caste / birth certificate (or similar official record)?
  "documentType": "leaving_certificate" | "caste_certificate" | "birth_certificate" | "other",
  "readable": true/false,               // could you read the caste field if there is one?
  "casteText": "exact caste text as written on the document, or empty",
  "listNumber": number or null,         // which samaj of the list (1-${CASTES.length}) this caste is; null if none or only "Rajput"
  "isRajput": true/false,               // does the document say Rajput (any spelling)?
  "matchesChosen": "yes" | "rajput_only" | "no" | "no_caste",
  "nameText": "student name as written on the document, or empty",
  "nameMatches": true/false/null,        // same person as the form name (allow surname / father's name order and spelling)?
  "confidence": 0.0-1.0,
  "reason": "one short English sentence for the office"
}`;

/**
 * Turns the model's JSON into one of the statuses above. For a samaj of the list the server decides the match itself
 * (the list number the AI read must be the samaj the candidate chose); the AI's own yes/no is used only for "Other" castes.
 */
const decide = (d, caste) => {
  const conf = Math.max(0, Math.min(1, Number(d.confidence) || 0));
  if (d.isCertificate === false || d.readable === false) return { status: 'unreadable', conf };
  const m = String(d.matchesChosen || '').toLowerCase();
  if (m === 'no_caste' || !str(d.casteText)) return { status: 'not_found', conf };
  const chosen = CASTES.indexOf(str(caste)) + 1; // 0 = "Other" typed by the candidate
  const read = Number.isInteger(d.listNumber) ? d.listNumber : null;
  let match;
  if (chosen) {
    if (read === chosen) match = 'yes';
    else if (read) match = 'no';
    else match = d.isRajput === true ? 'rajput_only' : 'no';
  } else {
    match = m === 'yes' ? 'yes' : m === 'rajput_only' || d.isRajput === true ? 'rajput_only' : 'no';
  }
  if (match === 'yes') return { status: conf >= 0.6 ? 'verified' : 'partial', conf };
  if (match === 'rajput_only') return { status: 'partial', conf };
  return { status: 'mismatch', conf };
};

const parse = (text) => {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const s = t.indexOf('{');
    const e = t.lastIndexOf('}');
    if (s >= 0 && e > s) {
      try {
        return JSON.parse(t.slice(s, e + 1));
      } catch {
        /* fall through */
      }
    }
    return null;
  }
};

/**
 * Checks one document. Never throws: AI problems come back as status "error".
 * @param {{buffer: Buffer, mimeType: string, caste: string, name?: string, docTitle?: string}} input
 */
const checkDocument = async ({ buffer, mimeType, caste, name, docTitle }) => {
  const base = { caste: str(caste), docTitle: str(docTitle, 60), checkedAt: new Date() };
  try {
    const out = await runLogged(
      { kind: 'admission_check' },
      {
        system: SYSTEM,
        messages: [{ role: 'user', files: [{ mimeType, data: buffer.toString('base64') }], text: prompt(base.caste, str(name)) }],
        json: true,
        maxOutputTokens: 1024,
        temperature: 0,
        timeoutMs: 60000,
      }
    );
    const d = parse(out.text);
    if (!d) return { ...base, status: 'error', reason: 'The AI gave an unusable answer', model: out.model };
    const { status, conf } = decide(d, base.caste);
    const listNumber = Number.isInteger(d.listNumber) && d.listNumber >= 1 && d.listNumber <= CASTES.length ? d.listNumber : null;
    return {
      ...base,
      status,
      confidence: Math.round(conf * 100) / 100,
      documentType: str(d.documentType, 40),
      casteFound: str(d.casteText),
      matchedSamaj: listNumber ? CASTES[listNumber - 1] : '',
      nameFound: str(d.nameText),
      nameMatches: typeof d.nameMatches === 'boolean' ? d.nameMatches : null,
      reason: str(d.reason, 300),
      model: out.model,
    };
  } catch (e) {
    const code = e instanceof AIError ? e.code : 'unavailable';
    return { ...base, status: 'error', reason: `AI check not available (${code})` };
  }
};

/* ---------- proof that a result belongs to a file (so the app cannot send a made-up "verified") ---------- */
const TOKEN_TTL = '12h';
const signResult = (hash, result) => jwt.sign({ typ: 'caste-check', h: hash, r: result }, process.env.JWT_SECRET, { expiresIn: TOKEN_TTL });
/** the result inside `token` when it was issued for exactly this file hash and caste, else null */
const readToken = (token, hash, caste) => {
  try {
    const p = jwt.verify(String(token || ''), process.env.JWT_SECRET);
    if (p.typ !== 'caste-check' || p.h !== hash || !p.r || p.r.caste !== str(caste)) return null;
    return { ...p.r, checkedAt: new Date(p.r.checkedAt) };
  } catch {
    return null;
  }
};

const fileHash = (filePath) => sha256(fs.readFileSync(filePath));

module.exports = { CASTES, CHECKABLE, checkDocument, signResult, readToken, sha256, fileHash, mimeOf };
