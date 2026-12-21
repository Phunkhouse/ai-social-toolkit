#!/usr/bin/env node
// Generic checks for a social-package/1 file. See references/checks.md.
// Usage: node scripts/check-package.mjs [--config docs/social/config.json] [--history <dir>]
//        [--write] [--json] [--hash] [--drafts] [--now <ISO date-time>] <package.json>
// Exit codes: 0 no open blockers, 1 open blockers (with --drafts: a network to stop at), 2 usage or read error.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const toolkitDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_LIMITS = { instagram: 2200, facebook: 10000, threads: 500, bluesky: 300, x: 280, linkedin: 3000, mastodon: 500 };
const DEFAULT_HASHTAGS = {
  instagram: { min: 3, max: 5 }, facebook: { min: 0, max: 2 }, threads: { min: 0, max: 1 }, bluesky: { min: 0, max: 0 },
  x: { min: 0, max: 1 }, linkedin: { min: 0, max: 3 }, mastodon: { min: 0, max: 3 },
};
const LINK_AS_23 = new Set(['x', 'mastodon']);
const LINK_CARD_OR_NONE = new Set(['instagram', 'bluesky']); // no clickable caption link, or a link card instead
const URL_RE = /https?:\/\/[^\s<>()"“”„]+[^\s<>()"“”„.,;:!?]/gu;
const HASHTAG_RE = /(?<![\p{L}\p{N}_])#[\p{L}\p{N}_]+/gu;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;

function usage(message) {
  if (message) console.error(message);
  console.error('Usage: check-package.mjs [--config <config.json>] [--history <dir>] [--write] [--json] [--hash] [--drafts] [--now <ISO>] <package.json>');
  process.exit(2);
}

function parseArgs(argv) {
  const args = { write: false, json: false, hash: false, drafts: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write') args.write = true;
    else if (a === '--json') args.json = true;
    else if (a === '--hash') args.hash = true;
    else if (a === '--drafts') args.drafts = true;
    else if (a === '--config' || a === '--history' || a === '--now') {
      if (!argv[i + 1]) usage(`${a} needs a value`);
      args[a.slice(2)] = argv[++i];
      if (a === '--now' && Number.isNaN(Date.parse(args.now))) usage(`--now is not a date-time: ${args.now}`);
    } else if (a === '--help' || a === '-h') usage();
    else if (a.startsWith('--')) usage(`Unknown option ${a}`);
    else if (args.package) usage('Only one package at a time');
    else args.package = a;
  }
  if (!args.package) usage('Missing package path');
  return args;
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    console.error(`Cannot read ${label} ${path}: ${error.message}`);
    process.exit(2);
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDate = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v); // refuses 31 February
};
const isDateTime = (v) => typeof v === 'string' && isDate(v.slice(0, 10)) && !Number.isNaN(Date.parse(v));
const asArray = (v) => (Array.isArray(v) ? v : []);
const dayOf = (v) => (typeof v === 'string' ? v.slice(0, 10) : null);
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// C1: the package against templates/package.schema.json. Supports only the keywords that file uses; the
// self-test fails when the schema gains another one. Two deliberate differences: null counts as absent for an
// optional field, and required text may not be blank.
export const packageSchema = readJson(join(toolkitDir, 'templates', 'package.schema.json'), 'package schema');
const typeName = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
// Not reported as missing: the checker creates `checks` itself, and M2 and F6 report alt text and rights.
const NOT_C1 = /(^|\.)checks$|(^|\.)media\[\d+\]\.(altText|rights|rights\.basis)$/;

export function shapeErrors(value, schema = packageSchema, path = '', out = []) {
  if (schema.$ref) return shapeErrors(value, packageSchema.$defs[schema.$ref.split('/').pop()], path, out);
  const fail = (message) => out.push({ path, message: `${path || 'package'} ${message}` });
  const types = schema.type && [schema.type].flat();
  if (types && !types.includes(typeName(value))) fail(`must be ${types.join(' or ')}, found ${typeName(value)}`);
  else if ('const' in schema && value !== schema.const) fail(`must be ${JSON.stringify(schema.const)}, found ${JSON.stringify(value)}`);
  else if (schema.enum && !schema.enum.includes(value)) fail(`must be one of ${schema.enum.join(', ')}, found ${JSON.stringify(value)}`);
  else if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) fail(`must match ${schema.pattern}, found "${value}"`);
    if (schema.format === 'date' && !isDate(value)) fail(`must be a real date (YYYY-MM-DD), found "${value}"`);
    if (schema.format === 'date-time' && !isDateTime(value)) fail(`must be a date-time, found "${value}"`);
  } else if (Array.isArray(value)) {
    if (schema.items) value.forEach((v, i) => shapeErrors(v, schema.items, `${path}[${i}]`, out));
  } else if (isObject(value)) {
    const at = (key) => (path ? `${path}.${key}` : key);
    for (const key of schema.required || []) {
      if (NOT_C1.test(at(key)) && (value[key] == null || value[key] === '')) continue;
      if (value[key] === undefined) out.push({ path: at(key), message: `${at(key)} is missing` });
      else if (typeof value[key] === 'string' && !value[key].trim()) out.push({ path: at(key), message: `${at(key)} is empty` });
    }
    for (const [key, v] of Object.entries(value)) {
      const required = schema.required?.includes(key);
      const named = Object.hasOwn(schema.properties || {}, key);
      if (v === undefined || (v === null && named && (!required || NOT_C1.test(at(key))))) continue;
      if (required && typeof v === 'string' && !v.trim()) continue; // already reported
      if (schema.propertyNames && !schema.propertyNames.enum.includes(key)) fail(`has an unknown key "${key}"`);
      const child = named ? schema.properties[key] : schema.additionalProperties;
      if (child) shapeErrors(v, child, at(key), out);
    }
  }
  return out;
}

// What the network gets: the text, then the tags of the separate hashtags list that the text does not have yet.
export function publishedText(variant) {
  const text = typeof variant?.text === 'string' ? variant.text : '';
  const present = new Set((text.match(HASHTAG_RE) || []).map((t) => t.toLowerCase()));
  const added = [];
  for (const tag of asArray(variant?.hashtags)) {
    const name = typeof tag === 'string' ? tag.trim().replace(/^#+/, '') : '';
    if (!name || present.has(`#${name}`.toLowerCase())) continue;
    present.add(`#${name}`.toLowerCase());
    added.push(`#${name}`);
  }
  return added.length ? `${text}\n\n${added.join(' ')}` : text;
}

export function contentHash(post) {
  const networks = isObject(post?.copy?.networks) ? post.copy.networks : {};
  const payload = Object.keys(networks).sort().map((n) => [n, networks[n]?.text ?? '', networks[n]?.link ?? null]);
  return `sha256:${createHash('sha256').update(JSON.stringify(payload)).digest('hex')}`;
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const bareHash = (v) => (isText(v) ? v.trim().toLowerCase().replace(/^sha256:/, '') : null);

// The hash of each media file: the file itself when hashFile can read it, else the recorded sha256.
function mediaHashes(post, hashFile) {
  const hashes = [];
  for (const m of asArray(post.media)) {
    const recorded = bareHash(m?.sha256);
    const actual = isText(m?.path) ? hashFile(m.path) : null;
    if (recorded && actual && recorded !== actual) return { problem: `${m.path} is not the file its sha256 records: repeat the media review and record the new hash` };
    if (!recorded && !actual) return { problem: `${m?.path || 'a media item'} cannot be read and has no sha256` };
    hashes.push(actual || recorded);
  }
  return { hashes };
}

// Everything one network's draft is made of. contentHash covers only text and links, and keeps that meaning.
function draftHash(pkg, post, network, hashes) {
  const { link } = post.copy.networks[network];
  const text = publishedText(post.copy.networks[network]);
  const media = asArray(post.media).map((m, i) => [hashes[i], m?.altText ?? '']);
  const payload = ['draft/1', network, text, link ?? null, post.intendedDate ?? null, post.intendedTime ?? null, pkg.period?.timeZone ?? null, media];
  return `sha256:${sha256(JSON.stringify(payload))}`;
}

// D2: records that would let a new push create a second draft, or change the wrong one.
function draftRecordErrors(post, idOwners) {
  const errors = [];
  const add = (message, network) => errors.push({ message, network: isText(network) ? network : undefined });
  const entries = asArray(post.trypost?.posts);
  if (post.trypost?.contentHash && entries.length === 0) add('trypost.contentHash is set but trypost.posts is empty: a new push would create duplicate drafts');
  const networks = new Set();
  entries.forEach((entry, i) => {
    if (!isObject(entry)) return add(`trypost.posts[${i}] is not a draft record`);
    if (!isText(entry.network)) add(`trypost.posts[${i}] names no network`);
    else if (networks.has(entry.network)) add('more than one draft is recorded for this network', entry.network);
    else networks.add(entry.network);
    if (!isText(entry.postId)) return add('a draft was started but its ID is not known: find it in TryPost before anything is created', entry.network);
    if ((idOwners.get(entry.postId) || 0) > 1) add(`draft ${entry.postId} is recorded more than once`, entry.network);
  });
  return errors;
}

function countDraftIds(posts) {
  const owners = new Map();
  for (const p of posts) for (const e of asArray(p?.trypost?.posts)) if (isText(e?.postId)) owners.set(e.postId, (owners.get(e.postId) || 0) + 1);
  return owners;
}

// What the package alone says about each network's draft. It never looks at TryPost: whether a draft still
// exists, is still a draft and is unedited must be read there before every write (references/trypost.md).
export function draftPlan(pkg, post, config = {}, hashFile = () => null, idOwners = countDraftIds(asArray(pkg.posts))) {
  const plan = {};
  const networks = isObject(post.copy?.networks) ? post.copy.networks : {};
  const entries = asArray(post.trypost?.posts).filter(isObject);
  const errors = draftRecordErrors(post, idOwners);
  const { hashes, problem } = mediaHashes(post, hashFile);
  const dropped = post.review?.status === 'dropped';
  for (const network of new Set([...Object.keys(networks), ...entries.map((e) => e.network).filter(isText)])) {
    const entry = entries.find((e) => e.network === network);
    const set = (action, reason, extra = {}) => { plan[network] = { action, reason, ...(isText(entry?.postId) ? { postId: entry.postId } : {}), ...extra }; };
    // An error that names no network could belong to any of them.
    const error = errors.find((e) => e.network === network || !e.network);
    const account = config.networks?.[network]?.accountId;
    if (error) set('stop', error.message);
    else if (dropped || !networks[network]) {
      if (entry) set('leave', `${dropped ? 'the post was dropped' : 'the network is no longer in the copy'}, but its draft exists: tell the owner`);
    } else if (entry && account && entry.accountId && String(account) !== String(entry.accountId)) {
      set('stop', `the draft belongs to account ${entry.accountId}, the config names ${account}`);
    } else if (problem) set('stop', problem);
    else {
      const hash = draftHash(pkg, post, network, hashes);
      const text = publishedText(networks[network]);
      const due = { draftHash: hash, ...(text === (networks[network].text ?? '') ? {} : { text }) };
      if (!entry) set('create', 'no draft is recorded', due);
      else if (!isText(entry.draftHash)) set('finish', 'the draft is not recorded as complete', due);
      else if (entry.draftHash !== hash) set('update', 'the copy, media, alt text or date changed since the draft was completed', due);
      else set('unchanged', 'the package has not changed since the draft was completed', due);
    }
  }
  return plan;
}

function textLength(text, network) {
  const t = LINK_AS_23.has(network) ? text.replace(URL_RE, 'x'.repeat(23)) : text;
  return [...t].length;
}

function loadLint(lang) {
  const path = join(toolkitDir, 'references', 'language', `${lang}.lint.json`);
  if (!existsSync(path)) return [];
  return readJson(path, 'lint rules').rules.map((r) => ({ ...r, re: new RegExp(r.pattern, `${(r.flags || '').replace('g', '')}g`) }));
}

function tokens(text) {
  return new Set(text.toLowerCase().replace(URL_RE, ' ').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
}

function similarity(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size < 5 || tb.size < 5) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

// Weekday names next to dates. Returns findings for mismatches.
const CS_DAYS = { po: 1, pondělí: 1, út: 2, úterý: 2, st: 3, středa: 3, středu: 3, čt: 4, čtvrtek: 4, pá: 5, pátek: 5, so: 6, sobota: 6, sobotu: 6, ne: 0, neděle: 0, neděli: 0 };
const CS_MONTHS = { ledna: 1, února: 2, března: 3, dubna: 4, května: 5, června: 6, července: 7, srpna: 8, září: 9, října: 10, listopadu: 11, prosince: 12 };
const CS_DATE_RE = new RegExp(
  `(?<!\\p{L})(${Object.keys(CS_DAYS).join('|')})\\s+(\\d{1,2})\\.\\s?(?:(\\d{1,2})\\.|(${Object.keys(CS_MONTHS).join('|')}))(?:\\s?(\\d{4}))?`,
  'giu',
);
const EN_DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const EN_DAY = '(Mon(?:day)?|Tue(?:s|sday)?|Wed(?:nesday)?|Thu(?:r|rs|rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)';
const EN_MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const EN_DATE_RE = new RegExp(
  `\\b${EN_DAY}\\.?,?\\s+(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+${EN_MONTH}|${EN_MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?)\\b(?:,?\\s+(\\d{4}))?`,
  'gi',
);

function resolveYear(month, day, period) {
  const years = [...new Set([Number(period.from.slice(0, 4)), Number(period.to.slice(0, 4))])];
  const anchor = Date.parse(`${period.from}T00:00:00Z`);
  return years.sort((a, b) => Math.abs(Date.UTC(a, month - 1, day) - anchor) - Math.abs(Date.UTC(b, month - 1, day) - anchor))[0];
}

function weekdayMismatches(text, lang, period) {
  const out = [];
  const check = (label, weekday, day, month, year) => {
    if (!month || !day || month > 12 || day > 31) return;
    const y = year || resolveYear(month, day, period);
    const actual = new Date(Date.UTC(y, month - 1, day));
    if (actual.getUTCMonth() !== month - 1) return out.push(`"${label}" is not a valid date`);
    if (actual.getUTCDay() !== weekday) out.push(`"${label}": ${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} is not that weekday`);
  };
  if (lang === 'cs') {
    for (const m of text.matchAll(CS_DATE_RE)) {
      check(m[0], CS_DAYS[m[1].toLowerCase()], Number(m[2]), m[3] ? Number(m[3]) : CS_MONTHS[m[4]?.toLowerCase()], m[5] && Number(m[5]));
    }
  } else if (lang === 'en') {
    for (const m of text.matchAll(EN_DATE_RE)) {
      const monthName = (m[3] || m[4]).slice(0, 3).toLowerCase();
      check(m[0], EN_DAYS[m[1].slice(0, 3).toLowerCase()], Number(m[2] || m[5]), EN_MONTHS[monthName], m[6] && Number(m[6]));
    }
  }
  return out;
}

function historyPostIds(dir, packageId) {
  const ids = new Map();
  if (!dir) return ids;
  if (!existsSync(dir)) {
    console.error(`History folder not found: ${dir}`);
    process.exit(2);
  }
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    let data;
    try {
      data = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    } catch (error) {
      console.error(`Skipped in history, so D1 does not cover it: ${name}: ${error.message}`);
      continue;
    }
    if (data?.contract !== 'social-package/1' || data.packageId === packageId) continue;
    for (const p of asArray(data.posts)) if (p?.id) ids.set(p.id, data.packageId);
  }
  return ids;
}

export function checkPackage(pkg, config = {}, options = {}) {
  const now = options.now ? Date.parse(options.now) : Date.now();
  const history = options.history || new Map();
  const packageFindings = { blockers: [], warnings: [] };
  const postFindings = new Map();
  const b = (target, id, message, extra = {}) => target.blockers.push({ id, message, ...extra, source: 'toolkit' });
  const w = (target, id, message, extra = {}) => target.warnings.push({ id, message, ...extra, source: 'toolkit' });

  // C1: shape. Errors inside a post go on that post; the rest, including a post that is not an object, on the package.
  const items = asArray(pkg.sources?.items);
  const research = asArray(pkg.research);
  const posts = asArray(pkg.posts);
  const shapeOfPost = new Map();
  for (const { path, message } of shapeErrors(pkg)) {
    const [, index, rest] = path.match(/^posts\[(\d+)\]\.?(.*)$/) || [];
    if (index === undefined || !isObject(posts[index])) {
      b(packageFindings, 'C1', message);
      continue;
    }
    const network = rest.match(/^copy\.networks\.(\w+)/)?.[1];
    if (!shapeOfPost.has(Number(index))) shapeOfPost.set(Number(index), []);
    shapeOfPost.get(Number(index)).push([message.replace(/^posts\[\d+\]\.?/, ''), network ? { network } : {}]);
  }
  for (const i of items) {
    if (typeof i?.validUntil === 'string' && !isDate(dayOf(i.validUntil))) b(packageFindings, 'C1', `validUntil of ${i.ref} must start with a real date (YYYY-MM-DD), found "${i.validUntil}"`);
  }
  const period = isObject(pkg.period) ? pkg.period : {};
  const periodOk = isDate(period.from) && isDate(period.to);

  const itemsByRef = new Map(items.map((i) => [i?.ref, i]));
  const claimsById = new Map(research.map((c) => [c?.id, c]));
  const excluded = (config.sources?.excludedDomains || []).map((d) => d.toLowerCase().replace(/^\./, ''));
  const isExcluded = (url) => {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return excluded.some((d) => host === d || host.endsWith(`.${d}`));
    } catch {
      return false;
    }
  };

  // Claims: F3 on the package for every excluded source.
  for (const c of research) {
    if (!Array.isArray(c?.sources)) continue; // C1
    if (c.status !== 'owner' && c.sources.length === 0) b(packageFindings, 'F1', `claim ${c.id} has no sources`);
    for (const s of c.sources) if (isExcluded(s?.url)) b(packageFindings, 'F3', `claim ${c.id} cites an excluded source: ${s.url}`);
  }

  const lintCache = {};
  const lintFor = (lang) => (lintCache[lang] ??= loadLint(lang));
  const disabled = new Set(config.lint?.disable || []);
  const allowedTags = new Set((config.hashtags?.allowed || []).map((t) => t.toLowerCase()));
  const prefixes = config.links?.allowedPrefixes || [];
  const maxAgeHours = config.freshness?.maxAgeHours ?? 24;
  const seenIds = new Map();
  const subjectDates = new Map();
  const idOwners = countDraftIds(posts);

  for (const [index, post] of posts.entries()) {
    const f = { blockers: [], warnings: [] };
    postFindings.set(index, f);
    if (!isObject(post)) continue; // C1 on the package

    for (const [message, extra] of shapeOfPost.get(index) || []) b(f, 'C1', message, extra);
    if (typeof post.language === 'string' && config.languages && !config.languages[post.language]) b(f, 'C1', `language ${post.language} is not enabled in config.languages`);
    const networks = isObject(post.copy?.networks) ? post.copy.networks : {};
    if (Object.keys(networks).length === 0) b(f, 'C1', 'copy.networks needs at least one network');

    // D1: duplicate IDs
    if (post.id) {
      if (seenIds.has(post.id)) b(f, 'D1', `post id ${post.id} is used twice in this package`);
      seenIds.set(post.id, true);
      if (history.has(post.id)) b(f, 'D1', `post id ${post.id} already exists in package ${history.get(post.id)}`);
    }

    // S1, S2: subjects and dates
    for (const ref of asArray(post.subjectRefs)) {
      const item = itemsByRef.get(ref);
      if (!item) {
        b(f, 'S1', `subjectRef ${ref} is not in sources.items`);
        continue;
      }
      if (isDate(post.intendedDate) && item.validUntil && post.intendedDate > dayOf(item.validUntil)) {
        b(f, 'S2', `intendedDate ${post.intendedDate} is after ${ref}'s validUntil ${item.validUntil}`);
      }
      if (isDate(post.intendedDate)) {
        if (!subjectDates.has(ref)) subjectDates.set(ref, []);
        subjectDates.get(ref).push(post.intendedDate);
      }
    }
    if (periodOk && isDate(post.intendedDate) && (post.intendedDate < period.from || post.intendedDate > period.to)) {
      b(f, 'S2', `intendedDate ${post.intendedDate} is outside the period ${period.from}–${period.to}`);
    }

    // F1, F3, W3, W4: claims
    for (const id of asArray(post.claimIds)) {
      const c = claimsById.get(id);
      if (!c) {
        b(f, 'F1', `claimId ${id} is not in research`);
        continue;
      }
      if (c.lang && post.language && c.lang !== post.language) w(f, 'W8', `claim ${id} is in ${c.lang}, the post is in ${post.language}: write the claim in the post's language`);
      if (c.status === 'single-source') w(f, 'W3', `claim ${id} rests on a single source`);
      if (c.status === 'conflicting') w(f, 'W4', `claim ${id} is conflicting: it must be left out or told as told (F2)`);
      for (const s of asArray(c.sources)) if (isExcluded(s?.url)) b(f, 'F3', `claim ${id} cites an excluded source: ${s.url}`);
    }

    // Media: F6, M2
    for (const [mi, m] of asArray(post.media).entries()) {
      const label = m?.path || `media #${mi}`;
      if (!m?.altText || !String(m.altText).trim()) b(f, 'M2', `${label} has no alt text`);
      const r = m?.rights;
      if (!r?.basis) b(f, 'F6', `${label} has no rights basis`);
      else if (r.basis !== 'own' && (!r.holder || !r.recordedAt)) b(f, 'F6', `${label} (${r.basis}) needs rights.holder and rights.recordedAt`);
    }

    // Per network
    const texts = [];
    for (const [network, variant] of Object.entries(networks)) {
      const text = variant?.text;
      if (typeof text !== 'string' || !text.trim()) continue; // C1
      const link = typeof variant.link === 'string' ? variant.link : '';
      texts.push([network, text]);
      const netConfig = config.networks?.[network] || {};
      if (config.networks && !config.networks[network]) w(f, 'W5', `network ${network} is not in config.networks`, { network });

      // P1: length and Instagram hashtags
      const limit = netConfig.maxLength || DEFAULT_LIMITS[network];
      const published = publishedText(variant);
      const length = textLength(published, network);
      if (limit && length > limit) b(f, 'P1', `${length} characters, limit ${limit}`, { network });
      const tags = published.match(HASHTAG_RE) || [];
      if (network === 'instagram' && tags.length > 5) b(f, 'P1', `${tags.length} hashtags; Instagram accepts 5 through TryPost`, { network });

      // W5: hashtags
      const range = netConfig.hashtags || DEFAULT_HASHTAGS[network];
      if (range && (tags.length < range.min || tags.length > range.max) && !(network === 'instagram' && tags.length > 5)) {
        w(f, 'W5', `${tags.length} hashtags, preferred ${range.min}–${range.max}`, { network });
      }
      if (allowedTags.size) {
        const unknown = tags.filter((t) => !allowedTags.has(t.toLowerCase()));
        if (unknown.length) w(f, 'W5', `hashtags not on the project list: ${unknown.join(' ')}`, { network });
      }

      // L1, M1: links
      const urls = [...(text.match(URL_RE) || []), ...(link ? [link] : [])];
      if (prefixes.length) for (const u of new Set(urls)) if (!prefixes.some((p) => u.startsWith(p))) b(f, 'L1', `link not allowed: ${u}`, { network });
      if (netConfig.requireLink && urls.length === 0) b(f, 'M1', 'this network requires a link', { network });
      if (link && !LINK_CARD_OR_NONE.has(network) && !text.includes(link)) w(f, 'W5', 'link is set but does not appear in the text', { network });

      // S3: weekday names
      if (periodOk) for (const msg of weekdayMismatches(text, post.language, period)) b(f, 'S3', msg, { network });

      // W2: emoji and exclamation marks
      const emoji = (text.match(EMOJI_RE) || []).length;
      if (emoji > 1) w(f, 'W2', `${emoji} emoji`, { network });
      const bangs = (text.replace(URL_RE, '').match(/!/g) || []).length;
      if (bangs > 1) w(f, 'W2', `${bangs} exclamation marks`, { network });

      // W1: language lint
      const plain = text.replace(URL_RE, ' ');
      const langConfig = config.languages?.[post.language] || {};
      for (const rule of lintFor(post.language)) {
        if (rule.enabled === false || disabled.has(rule.id)) continue;
        if (rule.when && Object.entries(rule.when).some(([k, v]) => langConfig[k] !== v)) continue;
        const matches = [...plain.matchAll(rule.re)].map((m) => m[0]);
        if (matches.length > (rule.max ?? 0)) {
          // Every match is named and repeats are counted: an acknowledgement covers exactly this message.
          const distinct = [...new Set(matches.map((s) => s.trim()))];
          const sample = distinct.map((s) => `"${s}"`).join(', ') + (matches.length > distinct.length ? `; ${matches.length} matches` : '');
          w(f, 'W1', `${rule.message} (${sample})`, { network, rule: rule.id, lang: post.language });
        }
      }

      // W7: project avoid list
      for (const word of config.lint?.avoid?.[post.language] || []) {
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu');
        if (re.test(plain)) w(f, 'W7', `"${word}" is on the project's avoid list`, { network });
      }
    }

    // W6: near-identical variants
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const s = similarity(texts[i][1], texts[j][1]);
        if (s >= 0.85) w(f, 'W6', `${texts[i][0]} and ${texts[j][0]} are nearly identical (${Math.round(s * 100)} % shared words)`);
      }
    }

    // S4, W11: freshness
    const state = post.freshness?.state;
    if (state === 'invalid') b(f, 'S4', 'the project data behind this post changed (freshness.state is invalid): fix or drop the post, then revalidate it');
    const validated = Date.parse(post.freshness?.validatedAt || pkg.sources?.exportedAt || '');
    if (state === 'needs-revalidation') w(f, 'W11', 'freshness.state is needs-revalidation: revalidate project data before drafting');
    else if (Number.isNaN(validated)) w(f, 'W11', 'no freshness time: revalidate project data before drafting');
    else if ((now - validated) / 3600000 > maxAgeHours) {
      w(f, 'W11', `project data last validated ${Math.round((now - validated) / 3600000)} h ago (window ${maxAgeHours} h)`);
    }

    // D2: TryPost state
    const recordErrors = draftRecordErrors(post, idOwners);
    for (const { message, network } of recordErrors) b(f, 'D2', message, network ? { network } : {});

    // W12: a draft that is behind the package. The hash in the message ends an acknowledgement at the next change.
    if (recordErrors.length === 0 && asArray(post.trypost?.posts).length > 0) {
      const behind = Object.entries(draftPlan(pkg, post, config, options.hashFile, idOwners)).filter(([, d]) => d.postId && d.action !== 'unchanged');
      for (const [network, d] of behind) w(f, 'W12', `${d.reason}${d.draftHash ? ` (now ${d.draftHash.slice(7, 15)})` : ''}`, { network });
      const current = contentHash(post);
      if (behind.length === 0 && post.trypost.contentHash && post.trypost.contentHash !== current) {
        w(f, 'W12', `the copy differs from trypost.contentHash (now ${current.slice(7, 15)})`);
      }
    }
  }

  // W10: repetition
  const maxPerSubject = config.repetition?.maxPostsPerSubject ?? 2;
  for (const [ref, dates] of subjectDates) {
    if (dates.length > maxPerSubject) w(packageFindings, 'W10', `${ref} is in ${dates.length} posts (limit ${maxPerSubject})`);
    const unique = [...new Set(dates)].sort();
    for (let i = 1; i < unique.length; i++) {
      if (addDays(unique[i - 1], 1) === unique[i]) w(packageFindings, 'W10', `${ref} is posted on consecutive days (${unique[i - 1]}, ${unique[i]})`);
    }
  }

  return { packageFindings, postFindings };
}

// A list that is not an array is kept as one entry: C1 reports it, and nothing a person wrote is lost.
const asList = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

// Only the toolkit's own findings are replaced. Project and manual findings stay, and so does one without a
// source: the toolkit always sets its own, so somebody else wrote it.
function merge(existing, fresh, ranAt) {
  const keep = (list) => asList(list).filter((x) => x?.source !== 'toolkit');
  return {
    ...(isObject(existing) ? existing : {}),
    ranAt,
    blockers: [...keep(existing?.blockers), ...fresh.blockers],
    warnings: [...keep(existing?.warnings), ...fresh.warnings],
    acknowledged: asList(existing?.acknowledged),
  };
}

// An acknowledgement covers one finding: same check, network, rule and message. Older ones that name only the
// check ID stay in the package as history and cover nothing.
export function isAcknowledged(finding, acknowledged) {
  return asList(acknowledged).some((a) => a?.id === finding.id && typeof a.message === 'string' && a.message === finding.message
    && (a.network ?? null) === (finding.network ?? null) && (a.rule ?? null) === (finding.rule ?? null));
}

function formatFinding(x) {
  if (!isObject(x)) return `(unreadable finding): ${JSON.stringify(x)}`;
  const where = [x.network, x.rule].filter(Boolean).join(', ');
  return `${x.id}${where ? ` [${where}]` : ''}: ${x.message}${x.source === 'toolkit' ? '' : ` (${x.source || 'no source, treated as manual'})`}`;
}

function formatWarning(x, acknowledged) {
  if (isAcknowledged(x ?? {}, acknowledged)) return `${formatFinding(x)} (acknowledged)`;
  const earlier = asList(acknowledged).findLast((a) => a?.id && a.id === x?.id);
  return `${formatFinding(x)}${earlier ? ` (open; an earlier ${x.id} was kept because: ${earlier.reason})` : ''}`;
}

// What languages.<lang> may set; the lint rules' "when" reads it.
export const LANGUAGE_SETTINGS = { cs: { address: ['ty', 'vy'] }, en: { variant: ['en-US', 'en-GB'] } };

// A wrong type or an unknown value in the config would switch a check off without a word, so it is a read error.
function configErrors(config) {
  if (!isObject(config)) return ['the config must be an object'];
  const errors = [];
  const test = (path, value, ok, what) => { if (value != null && !ok(value)) errors.push(`${path} must be ${what}`); };
  const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  const number = (v) => typeof v === 'number' && Number.isFinite(v);
  for (const key of ['languages', 'networks', 'hashtags', 'links', 'sources', 'freshness', 'repetition', 'lint']) test(key, config[key], isObject, 'an object');
  for (const [lang, settings] of Object.entries(LANGUAGE_SETTINGS)) {
    const chosen = config.languages?.[lang];
    test(`languages.${lang}`, chosen, isObject, 'an object');
    for (const [key, values] of Object.entries(settings)) test(`languages.${lang}.${key}`, chosen?.[key], (v) => values.includes(v), values.join(' or '));
  }
  test('hashtags.allowed', config.hashtags?.allowed, strings, 'a list of strings');
  test('links.allowedPrefixes', config.links?.allowedPrefixes, strings, 'a list of strings');
  test('sources.excludedDomains', config.sources?.excludedDomains, strings, 'a list of strings');
  test('lint.disable', config.lint?.disable, strings, 'a list of strings');
  test('lint.avoid', config.lint?.avoid, isObject, 'an object');
  for (const lang of ['cs', 'en']) test(`lint.avoid.${lang}`, config.lint?.avoid?.[lang], strings, 'a list of strings');
  test('freshness.maxAgeHours', config.freshness?.maxAgeHours, number, 'a number');
  test('repetition.maxPostsPerSubject', config.repetition?.maxPostsPerSubject, number, 'a number');
  for (const [name, n] of Object.entries(isObject(config.networks) ? config.networks : {})) {
    test(`networks.${name}`, n, isObject, 'an object');
    test(`networks.${name}.maxLength`, n?.maxLength, number, 'a number');
    test(`networks.${name}.hashtags`, n?.hashtags, (h) => number(h?.min) && number(h?.max), 'an object with min and max');
  }
  return errors;
}

function fail(message) {
  console.error(message);
  process.exit(2);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkgPath = resolve(args.package);
  const pkg = readJson(pkgPath, 'package');
  if (!isObject(pkg)) fail(`Not a package: ${args.package} holds ${typeName(pkg)}, expected an object`);
  // Another contract has other fields: checks would miss them, --write would add findings its own checker keeps.
  const { const: contract } = packageSchema.properties.contract;
  if (isText(pkg.contract) && pkg.contract !== contract) fail(`Not a ${contract} package: ${args.package} is ${pkg.contract}. Use its own project's checker`);
  const config = args.config ? readJson(resolve(args.config), 'config') : {};
  const badConfig = configErrors(config);
  if (badConfig.length) fail(`Cannot use config ${args.config}: ${badConfig.join('; ')}`);
  const posts = asArray(pkg.posts);

  // Media paths are relative to the package file.
  const hashFile = (path) => {
    try {
      return sha256(readFileSync(resolve(dirname(pkgPath), path)));
    } catch {
      return null;
    }
  };

  if (args.hash || args.drafts) {
    const ids = new Set(posts.map((p) => p?.id));
    if (!Array.isArray(pkg.posts) || ids.size !== posts.length || !posts.every((p) => typeof p?.id === 'string' && isObject(p.copy?.networks))) fail('Cannot continue: every post needs its own id and copy.networks; run the checks first');
  }
  if (args.drafts) {
    const plans = Object.fromEntries(posts.map((p) => [p.id, draftPlan(pkg, p, config, hashFile)]));
    console.log(JSON.stringify(plans, null, 2));
    process.exitCode = Object.values(plans).some((plan) => Object.values(plan).some((d) => d.action === 'stop')) ? 1 : 0;
    return;
  }
  if (args.hash) {
    console.log(JSON.stringify(Object.fromEntries(posts.map((p) => [p.id, contentHash(p)])), null, 2));
    return;
  }

  const history = historyPostIds(args.history && resolve(args.history), pkg.packageId);
  const { packageFindings, postFindings } = checkPackage(pkg, config, { now: args.now, history, hashFile });
  const ranAt = new Date(args.now ? Date.parse(args.now) : Date.now()).toISOString();

  // Findings are counted from here, not from the package, so none is lost where it cannot be stored:
  // a `checks` that is not an object is reported and left as it is.
  const sections = [];
  const record = (name, owner, fresh) => {
    const checks = merge(owner.checks, fresh, ranAt);
    if (owner.checks == null || isObject(owner.checks)) owner.checks = checks;
    sections.push([name, checks]);
  };
  record('package', pkg, packageFindings);
  const names = new Set();
  posts.forEach((post, index) => {
    if (!isObject(post)) return;
    const name = typeof post.id === 'string' && post.id && !names.has(post.id) ? post.id : `${post.id ?? ''}#${index}`;
    names.add(name);
    record(name, post, postFindings.get(index));
  });

  const [blockerCount, warningCount] = ['blockers', 'warnings'].map((kind) => sections.reduce((n, [, checks]) => n + checks[kind].length, 0));
  if (args.write) writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  if (args.json) {
    const [[, packageChecks], ...postSections] = sections;
    console.log(JSON.stringify({ blockers: blockerCount, warnings: warningCount, package: packageChecks, posts: Object.fromEntries(postSections) }, null, 2));
  } else {
    for (const [name, checks] of sections) {
      if (checks.blockers.length === 0 && checks.warnings.length === 0) continue;
      console.log(name);
      for (const x of checks.blockers) console.log(`  BLOCKER ${formatFinding(x)}`);
      for (const x of checks.warnings) console.log(`  warning ${formatWarning(x, checks.acknowledged)}`);
    }
    console.log(`${blockerCount} blocker(s), ${warningCount} warning(s)${args.write ? `; written to ${args.package}` : ''}`);
  }
  process.exitCode = blockerCount > 0 ? 1 : 0;
}

// Real paths on both sides: through a symlink the plain comparison fails, and the script would do nothing and exit 0.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch (error) {
    fail(`Could not finish the checks: ${error.stack || error.message}`);
  }
}
