/**
 * Current affairs feed: pulls the latest videos (YouTube playlist / channel RSS) and headlines (news RSS)
 * every few hours, so students always see today's content without anyone uploading anything.
 * Only links are stored (title, thumbnail, short summary) - the app opens the original page.
 */
const M = require('../models');
const { ApiError } = require('../utils/helpers');

const REFRESH_EVERY_MS = 3 * 60 * 60 * 1000;
const KEEP_PER_SOURCE = 150;
const MAX_ITEMS_PER_FEED = 40;

/* ---------- source URL helpers ---------- */

const isPrivateHost = (host) =>
  /^(localhost|0\.0\.0\.0|\[?::1\]?)$/i.test(host) || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

const assertPublicUrl = (raw) => {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new ApiError(400, 'Enter a valid link starting with https://');
  }
  if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) throw new ApiError(400, 'This link is not allowed');
  return u;
};

const ytFeed = (param, id) => `https://www.youtube.com/feeds/videos.xml?${param}=${id}`;

/** Accepts a YouTube playlist / video-in-playlist / channel / @handle link (or a ready feed link) and returns the feed URL. */
const toYoutubeFeed = async (raw) => {
  const u = assertPublicUrl(raw);
  if (!/(^|\.)youtube\.com$|^youtu\.be$/.test(u.hostname)) throw new ApiError(400, 'This is not a YouTube link');
  if (u.pathname.startsWith('/feeds/videos.xml')) return u.toString();
  const list = u.searchParams.get('list');
  if (list) return ytFeed('playlist_id', list);
  const ch = /^\/channel\/(UC[\w-]{20,})/.exec(u.pathname);
  if (ch) return ytFeed('channel_id', ch[1]);
  if (/^\/@[\w.-]+/.test(u.pathname) || /^\/(c|user)\//.test(u.pathname)) {
    const html = await fetchText(`https://www.youtube.com${u.pathname}`);
    const m = /"channelId":"(UC[\w-]{20,})"/.exec(html) || /channel_id=(UC[\w-]{20,})/.exec(html);
    if (m) return ytFeed('channel_id', m[1]);
  }
  throw new ApiError(400, 'Paste a YouTube playlist link (…?list=…) or a channel link');
};

/* ---------- fetching & parsing ---------- */

const fetchText = async (url) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36', Accept: 'application/xml,text/xml,application/rss+xml,text/html;q=0.8,*/*;q=0.5' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > 6 * 1024 * 1024) throw new Error('Feed too large');
  return text;
};

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) =>
  String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) => ENT[n]);

const stripTags = (s) => decode(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const tag = (block, name) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim() : '';
};
const attr = (block, name, a) => {
  const m = new RegExp(`<${name}\\b[^>]*\\s${a}="([^"]*)"`, 'i').exec(block);
  return m ? decode(m[1]) : '';
};

/** RSS <item> and Atom <entry> -> [{ guid, title, link, summary, thumbnail, publishedAt, videoId }] */
const parseFeed = (xml) => {
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];
  return blocks.slice(0, MAX_ITEMS_PER_FEED).map((b) => {
    const title = stripTags(tag(b, 'title'));
    const linkHref = attr(b, 'link', 'href');
    const link = linkHref || stripTags(tag(b, 'link'));
    const videoId = tag(b, 'yt:videoId');
    const desc = tag(b, 'media:description') || tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded');
    const img = attr(b, 'media:thumbnail', 'url') || attr(b, 'media:content', 'url') || attr(b, 'enclosure', 'url') || (/<img[^>]+src=["']([^"']+)["']/i.exec(decode(desc)) || [])[1] || '';
    const when = tag(b, 'published') || tag(b, 'pubDate') || tag(b, 'updated') || tag(b, 'dc:date');
    const date = when ? new Date(when) : new Date();
    return {
      guid: stripTags(tag(b, 'id') || tag(b, 'guid')) || link,
      title,
      link,
      videoId: videoId || undefined,
      summary: stripTags(desc).slice(0, 280),
      thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : /^https?:/.test(img) ? img : undefined,
      publishedAt: Number.isNaN(date.getTime()) ? new Date() : date,
    };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link));
};

/* ---------- refresh ---------- */

const refreshSource = async (src) => {
  try {
    const feedUrl = src.kind === 'youtube' ? await toYoutubeFeed(src.url) : assertPublicUrl(src.url).toString();
    const items = parseFeed(await fetchText(feedUrl));
    if (!items.length) throw new Error('No items found in this feed');
    const ops = items.map((i) => ({
      updateOne: {
        filter: { source: src._id, guid: i.guid },
        // isHidden is deliberately not touched, so an item the admin hid stays hidden
        update: { $set: { ...i, category: src.category, language: src.language, sourceName: src.title }, $setOnInsert: { isHidden: false } },
        upsert: true,
      },
    }));
    await M.CurrentAffairsItem.bulkWrite(ops, { ordered: false });
    const stale = await M.CurrentAffairsItem.find({ source: src._id }).sort('-publishedAt').skip(KEEP_PER_SOURCE).select('_id');
    if (stale.length) await M.CurrentAffairsItem.deleteMany({ _id: { $in: stale.map((s) => s._id) } });
    src.lastError = undefined;
    src.itemCount = await M.CurrentAffairsItem.countDocuments({ source: src._id });
  } catch (err) {
    src.lastError = String(err.message || err).slice(0, 200);
  }
  src.lastFetchedAt = new Date();
  await src.save();
  return src;
};

let running = false;
const refreshAll = async () => {
  if (running) return;
  running = true;
  try {
    const sources = await M.CurrentAffairsSource.find({ isActive: true });
    for (const s of sources) await refreshSource(s); // one by one: gentle on the sites
  } finally {
    running = false;
  }
};

/* ---------- defaults (only when the admin has configured nothing yet) ---------- */

const DEFAULT_SOURCES = [
  { title: 'Daily Current Affairs (Dhyey Live)', kind: 'youtube', category: 'video', language: 'gu', url: 'https://www.youtube.com/playlist?list=PL_P_S4CZRc5LDSa0CQ5nB1PLDKPwUe4Xu' },
  { title: 'PIB - Press Releases', kind: 'rss', category: 'news', language: 'en', url: 'https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3' },
  { title: 'The Hindu - National', kind: 'rss', category: 'news', language: 'en', url: 'https://www.thehindu.com/news/national/feeder/default.rss' },
  { title: 'The Hindu - Education', kind: 'rss', category: 'news', language: 'en', url: 'https://www.thehindu.com/education/feeder/default.rss' },
  { title: 'The Indian Express - India', kind: 'rss', category: 'news', language: 'en', url: 'https://indianexpress.com/section/india/feed/' },
  { title: 'Dainik Bhaskar - Hindi news', kind: 'rss', category: 'news', language: 'hi', url: 'https://www.bhaskar.com/rss-v1--category-1061.xml' },
  { title: 'Gujarat news (Google News)', kind: 'rss', category: 'news', language: 'gu', url: 'https://news.google.com/rss/search?q=%E0%AA%97%E0%AB%81%E0%AA%9C%E0%AA%B0%E0%AA%BE%E0%AA%A4&hl=gu&gl=IN&ceid=IN:gu' },
  { title: 'India news in Hindi (Google News)', kind: 'rss', category: 'news', language: 'hi', url: 'https://news.google.com/rss/search?q=%E0%A4%AD%E0%A4%BE%E0%A4%B0%E0%A4%A4+%E0%A4%B8%E0%A4%AE%E0%A4%BE%E0%A4%9A%E0%A4%BE%E0%A4%B0&hl=hi&gl=IN&ceid=IN:hi' },
];

const DEFAULT_LINKS = [
  // newspapers, read inside the app
  ['newspaper', 'Divya Bhaskar', 'https://www.divyabhaskar.co.in', 'gu', 'Gujarati daily news'],
  ['newspaper', 'Divya Bhaskar - E-paper', 'https://epaper.divyabhaskar.co.in', 'gu', "Today's e-paper (may ask for a free sign-in)"],
  ['newspaper', 'Gujarat Samachar', 'https://www.gujaratsamachar.com', 'gu', 'Gujarati daily news'],
  ['newspaper', 'Sandesh', 'https://www.sandesh.com', 'gu', 'Gujarati daily news'],
  ['newspaper', 'Dainik Bhaskar', 'https://www.bhaskar.com', 'hi', 'Hindi daily news'],
  ['newspaper', 'Amar Ujala', 'https://www.amarujala.com', 'hi', 'Hindi daily news'],
  ['newspaper', 'PIB - Press Information Bureau', 'https://www.pib.gov.in', 'en', 'Official government press releases (best for exams)'],
  ['newspaper', 'The Hindu', 'https://www.thehindu.com', 'en', 'English daily - editorials and national news'],
  ['newspaper', 'The Indian Express', 'https://indianexpress.com', 'en', 'English daily - explained and national news'],
  ['newspaper', 'DD News', 'https://ddnews.gov.in', 'en', 'Doordarshan official news'],
  // free books / official study material
  ['book', 'NCERT Textbooks', 'https://ncert.nic.in/textbook.php', 'all', 'Free official textbooks, class 1 to 12 (English, Hindi)'],
  ['book', 'GCERT - Gujarat textbooks', 'https://gcert.gujarat.gov.in', 'gu', 'Gujarat State textbooks'],
  ['book', 'SWAYAM', 'https://swayam.gov.in', 'en', 'Free government online courses'],
  ['book', 'DIKSHA', 'https://diksha.gov.in', 'all', 'National digital learning platform'],
  ['book', 'NIOS Study Material', 'https://www.nios.ac.in/online-course-material.aspx', 'all', 'Free open-school course material'],
  ['book', 'eGyanKosh (IGNOU)', 'https://egyankosh.ac.in', 'en', 'Free university study material'],
  ['book', 'National Digital Library of India', 'https://ndl.iitkgp.ac.in', 'en', 'Free books, papers and lectures'],
  ['book', 'Constitution of India', 'https://legislative.gov.in/constitution-of-india/', 'en', 'Official text of the Constitution'],
  ['book', 'Wikisource - Gujarati', 'https://gu.wikisource.org', 'gu', 'Free Gujarati books and texts'],
  ['book', 'Wikisource - Hindi', 'https://hi.wikisource.org', 'hi', 'Free Hindi books and texts'],
].map(([kind, title, url, language, description], i) => ({ kind, title, url, language, description, order: i }));

const seedDefaults = async () => {
  if ((await M.CurrentAffairsSource.estimatedDocumentCount()) === 0) await M.CurrentAffairsSource.insertMany(DEFAULT_SOURCES);
  if ((await M.ReadingLink.estimatedDocumentCount()) === 0) await M.ReadingLink.insertMany(DEFAULT_LINKS);
};

let timer;
const start = async () => {
  await seedDefaults();
  const stale = await M.CurrentAffairsSource.countDocuments({ isActive: true, $or: [{ lastFetchedAt: null }, { lastFetchedAt: { $lt: new Date(Date.now() - REFRESH_EVERY_MS) } }] });
  if (stale) setTimeout(() => refreshAll().catch((e) => console.error('Current affairs refresh failed:', e.message)), 15000);
  timer = setInterval(() => refreshAll().catch((e) => console.error('Current affairs refresh failed:', e.message)), REFRESH_EVERY_MS);
  timer.unref();
};

module.exports = { start, refreshAll, refreshSource, toYoutubeFeed, assertPublicUrl, parseFeed };
