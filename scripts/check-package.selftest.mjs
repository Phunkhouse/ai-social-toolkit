#!/usr/bin/env node
// Self-test for check-package.mjs: the example passes, the bad fixture raises the expected IDs,
// the language lint catches and spares the phrases it should, and the command itself keeps, replaces and
// reports findings correctly across repeated runs.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPackage, contentHash, draftPlan, LANGUAGE_SETTINGS, packageSchema, publishedText, shapeErrors } from './check-package.mjs';

// Starting the command is slow, so the independent groups that do it run side by side, each in its own process
// and temporary folder. Without an argument this file starts them all; `node <this file> records` runs one.
const GROUPS = ['findings', 'malformed 1', 'malformed 2', 'input', 'acknowledgements', 'drafts', 'records'];
const group = process.argv[2];
if (group && !GROUPS.includes(group)) throw new Error(`Unknown group ${group}; use one of: ${GROUPS.join(', ')}`);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const config = read('templates/examples/config.example.json');
const now = '2026-11-21T10:00:00+01:00';
const ids = (findings, kind) => new Set([...findings.values()].flatMap((f) => f[kind].map((x) => x.id)));
const rules = (findings) => new Set([...findings.values()].flatMap((f) => f.warnings.map((x) => x.rule).filter(Boolean)));

// 1. The example is clean.
{
  const { packageFindings, postFindings } = checkPackage(read('templates/examples/package.example.json'), config, { now });
  const all = [...packageFindings.blockers, ...packageFindings.warnings, ...[...postFindings.values()].flatMap((f) => [...f.blockers, ...f.warnings])];
  assert.deepEqual(all, [], `example should have no findings, got ${JSON.stringify(all, null, 2)}`);
}

// 2. The bad fixture raises every blocker it was built for.
{
  const { packageFindings, postFindings } = checkPackage(read('scripts/fixtures/bad.package.json'), config, { now, history: new Map([['2026-W48-bad-cs', '2026-W47']]) });
  const blockers = ids(postFindings, 'blockers');
  for (const id of ['S1', 'S2', 'S3', 'F1', 'F3', 'F6', 'M2', 'L1', 'P1', 'D1', 'D2']) assert.ok(blockers.has(id), `expected blocker ${id}`);
  assert.ok(packageFindings.blockers.some((x) => x.id === 'F3'), 'expected package-level F3');
  const warnings = ids(postFindings, 'warnings');
  for (const id of ['W1', 'W2', 'W4', 'W5', 'W7', 'W11']) assert.ok(warnings.has(id), `expected warning ${id}`);
  const hit = rules(postFindings);
  for (const r of ['cs.gender-slash', 'cs.robotic-intro', 'cs.engagement-bait', 'cs.empty-praise', 'cs.ampm', 'cs.address-vy',
    'en.empty-praise', 'en.not-just', 'en.robotic-intro', 'en.engagement-bait', 'en.em-dash']) assert.ok(hit.has(r), `expected lint rule ${r}`);
}

// 3. Lint spares natural copy and respects project settings.
function lintRules(text, lang, cfg = config) {
  const pkg = read('templates/examples/package.example.json');
  const post = pkg.posts.find((p) => p.language === lang);
  post.copy.networks = { facebook: { text, link: 'https://example.org/' } };
  const { postFindings } = checkPackage(pkg, cfg, { now });
  return [...postFindings.values()].flatMap((f) => f.warnings.filter((x) => x.rule).map((x) => x.rule));
}
assert.deepEqual(lintRules('Hned tenhle víkend je z čeho vybírat. Který film bys chtěl vidět v kině? https://example.org/', 'cs'), []);
assert.deepEqual(lintRules('You can now save a filter and get back to it next time. https://example.org/', 'en'), []);
assert.deepEqual(lintRules('Najdete to na webu. https://example.org/', 'cs'), ['cs.address-vy']);
assert.deepEqual(lintRules('Najdete to na webu. https://example.org/', 'cs', { ...config, languages: { ...config.languages, cs: { address: 'vy' } } }), []);
assert.deepEqual(lintRules('Our favourite colour. https://example.org/', 'en', { ...config, languages: { ...config.languages, en: { variant: 'en-US' } } }), ['en.variant-uk']);
assert.deepEqual(lintRules('Byl/a jsi tam? https://example.org/', 'cs', { ...config, lint: { disable: ['cs.gender-slash'] } }), []);

// 4. Weekdays: right dates pass, wrong ones block.
function s3(text, lang) {
  const pkg = read('templates/examples/package.example.json');
  const post = pkg.posts.find((p) => p.language === lang);
  post.copy.networks = { facebook: { text: `${text} https://example.org/`, link: 'https://example.org/' } };
  return [...checkPackage(pkg, config, { now }).postFindings.values()].flatMap((f) => f.blockers).filter((x) => x.id === 'S3').length;
}
assert.equal(s3('V úterý 24. 11. a v pátek 27. listopadu.', 'cs'), 0);
assert.equal(s3('Ve středu 24. 11.', 'cs'), 1);
assert.equal(s3('Tuesday 24 November and Fri, Nov 27.', 'en'), 0);
assert.equal(s3('Wednesday 24 November.', 'en'), 1);

// 5. Content hash is stable and changes with the text.
{
  const post = read('templates/examples/package.example.json').posts[0];
  const h = contentHash(post);
  assert.match(h, /^sha256:[0-9a-f]{64}$/);
  assert.equal(contentHash(structuredClone(post)), h);
  post.copy.networks.facebook.text += ' ';
  assert.notEqual(contentHash(post), h);
}

// 6. C1 supports every keyword the package schema uses, so a schema change cannot go unchecked.
{
  const supported = new Set(['$ref', 'type', 'const', 'enum', 'pattern', 'format', 'items', 'required', 'properties', 'propertyNames', 'additionalProperties']);
  const notes = new Set(['$schema', '$id', '$defs', 'title', 'description', 'examples']);
  const walk = (schema, path) => {
    for (const key of Object.keys(schema)) assert.ok(supported.has(key) || notes.has(key), `shapeErrors does not support "${key}" (${path})`);
    if (schema.format) assert.ok(['date', 'date-time'].includes(schema.format), `shapeErrors does not support format ${schema.format}`);
    for (const [k, v] of Object.entries({ ...schema.properties, ...schema.$defs })) walk(v, `${path}.${k}`);
    for (const k of ['items', 'additionalProperties']) if (schema[k]) walk(schema[k], `${path}.${k}`);
  };
  walk(packageSchema, 'package');
  assert.deepEqual(shapeErrors(read('templates/examples/package.example.json')), []);
}

// Tags in the separate hashtags list count like tags in the text, once each.
{
  const tagged = (network, text, hashtags, cfg = {}) => {
    const pkg = read('templates/examples/package.example.json');
    pkg.posts[0].copy.networks = { [network]: { text, hashtags, link: 'https://example.org/' } };
    const f = checkPackage(pkg, cfg, { now }).postFindings.get(0);
    return [...f.blockers, ...f.warnings].filter((x) => ['P1', 'W5'].includes(x.id)).map((x) => `${x.id} ${x.message}`);
  };
  const six = ['#a', '#b', '#c', '#d', '#e', '#f'];
  assert.deepEqual(tagged('instagram', 'Hotovo.', six), ['P1 6 hashtags; Instagram accepts 5 through TryPost']);
  assert.deepEqual(tagged('instagram', 'Hotovo. #A #b', ['#a', '#b', 'c']), []);
  assert.deepEqual(tagged('instagram', 'Hotovo.', ['#a', '#b', '#other'], { hashtags: { allowed: ['#a', '#b'] } }), ['W5 hashtags not on the project list: #other']);
  // 290 characters, a blank line and an eight-character tag are exactly Bluesky's 300.
  assert.deepEqual(tagged('bluesky', 'x'.repeat(290), ['#filmovy']), ['W5 1 hashtags, preferred 0–0']);
  assert.ok(tagged('bluesky', 'x'.repeat(291), ['#filmovy']).includes('P1 301 characters, limit 300'));
  // #filmy in the text is not #film from the list.
  assert.equal(publishedText({ text: 'Dnes #filmy', hashtags: ['#film', 'film', ' '] }), 'Dnes #filmy\n\n#film');
  for (const hashtags of [undefined, null, [], ['#Filmy']]) assert.equal(publishedText({ text: 'Dnes #filmy', hashtags }), 'Dnes #filmy');
}

// Freshness: a post the project found changed is blocked however recent the check; W11 covers the rest.
{
  const fresh = (state) => {
    const pkg = read('templates/examples/package.example.json');
    pkg.posts[0].freshness.state = state;
    const f = checkPackage(pkg, config, { now }).postFindings.get(0);
    return [...f.blockers, ...f.warnings].map((x) => x.id);
  };
  assert.deepEqual(fresh('invalid'), ['S4']);
  assert.deepEqual(fresh('needs-revalidation'), ['W11']);
  assert.deepEqual(fresh('valid'), []);
  assert.deepEqual(fresh('unchecked'), []);
}

// The rest runs the command as a person would: a file on disk, --write, exit codes.
const dir = mkdtempSync(join(tmpdir(), 'check-package-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const script = join(root, 'scripts/check-package.mjs');
const pkgFile = join(dir, 'package.json');
const save = (pkg, file = pkgFile) => writeFileSync(file, typeof pkg === 'string' ? pkg : JSON.stringify(pkg));
const saved = () => JSON.parse(readFileSync(pkgFile, 'utf8'));
const cli = (args = ['--write'], cfg = join(root, 'templates/examples/config.example.json'), bin = script) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [bin, '--config', cfg, '--now', now, ...args, pkgFile], { encoding: 'utf8' });
  return { status, stdout, stderr };
};
const example = (change = () => {}) => {
  const pkg = read('templates/examples/package.example.json');
  change(pkg, pkg.posts[0]);
  return pkg;
};
const c1 = (list) => list.filter((x) => x?.id === 'C1').length;

// Every config value a lint rule waits for is one the config check accepts.
for (const lang of ['cs', 'en']) {
  for (const { id, when } of read(`references/language/${lang}.lint.json`).rules) {
    for (const [key, value] of Object.entries(when ?? {})) assert.ok(LANGUAGE_SETTINGS[lang][key]?.includes(value), `${id}: ${key} ${value}`);
  }
}

// 7. COR-001: findings from people and projects survive every run; the toolkit's own are replaced.
if (group === 'findings') {
  const others = [
    { id: 'F4', message: 'close paraphrase' },
    { id: 'F5', message: 'no attribution', source: 'manual' },
    { id: 'X1', message: 'project rule', source: 'project' },
  ];
  save(example((pkg, post) => {
    post.checks.blockers = [{ id: 'P1', message: 'left from an earlier run', source: 'toolkit' }, ...others];
    post.checks.warnings = [{ id: 'W8', message: 'stiff phrase' }];
    pkg.checks.blockers = [{ id: 'F7', message: 'names a user' }];
  }));
  for (const run of [1, 2]) {
    const { status, stdout } = cli();
    assert.equal(status, 1, `run ${run}`);
    assert.match(stdout, /BLOCKER F4: close paraphrase \(no source, treated as manual\)/);
    assert.match(stdout, /4 blocker\(s\), 1 warning\(s\)/);
    assert.deepEqual(saved().posts[0].checks.blockers, others, `run ${run}`);
    assert.deepEqual(saved().posts[0].checks.warnings, [{ id: 'W8', message: 'stiff phrase' }]);
    assert.deepEqual(saved().checks.blockers, [{ id: 'F7', message: 'names a user' }]);
  }
  // The manual recheck removes only what it resolved; the project's finding still blocks.
  let pkg = saved();
  pkg.checks.blockers = [];
  pkg.posts[0].checks.blockers = pkg.posts[0].checks.blockers.filter((x) => x.source === 'project');
  save(pkg);
  assert.equal(cli().status, 1);
  assert.deepEqual(saved().posts[0].checks.blockers, [others[2]]);
  pkg = saved();
  pkg.posts[0].checks.blockers = [];
  save(pkg);
  assert.equal(cli().status, 0);
  assert.deepEqual(saved().posts[0].checks.blockers, []);

  // A toolkit finding goes away once its cause is fixed, without piling up in between.
  save(example((_, post) => { post.media[0].altText = ''; }));
  for (let i = 0; i < 2; i++) {
    assert.equal(cli().status, 1);
    assert.deepEqual(saved().posts[0].checks.blockers.map((x) => x.id), ['M2']);
  }
  pkg = saved();
  pkg.posts[0].media[0].altText = 'A screenshot';
  save(pkg);
  assert.equal(cli().status, 0);
}

// 8. COR-002: a malformed package fails with C1 in the text, the JSON output and the saved file, on every run.
const malformed = {
  'no review': (_, post) => { delete post.review; },
  'review status': (_, post) => { post.review.status = 'done'; },
  'empty source': (pkg) => { Object.assign(pkg.research[0], { status: 'confirmed', sources: [{}] }); },
  'claim without language': (pkg) => { delete pkg.research[0].lang; },
  'claim is null': (pkg) => { pkg.research.push(null); },
  'item without title': (pkg) => { delete pkg.sources.items[0].title; },
  'unreadable validUntil': (pkg) => { pkg.sources.items[0].validUntil = 'next week'; },
  'no producer': (pkg) => { delete pkg.sources.producer; },
  'null post': (pkg) => { pkg.posts.push(null); },
  'posts is text': (pkg) => { pkg.posts = 'none'; },
  'subjectRefs is a number': (_, post) => { post.subjectRefs = 5; },
  'claimIds holds a number': (_, post) => { post.claimIds.push(5); },
  'link is a number': (_, post) => { post.copy.networks.facebook.link = 5; },
  'text is a number': (_, post) => { post.copy.networks.facebook.text = 5; },
  'variant is null': (_, post) => { post.copy.networks.facebook = null; },
  'unknown network': (_, post) => { post.copy.networks.fax = { text: 'Ahoj' }; },
  'no networks': (_, post) => { post.copy = {}; },
  'media is an object': (_, post) => { post.media = { path: 'a.png' }; },
  'impossible date': (_, post) => { post.intendedDate = '2026-11-31'; },
  'null finding': (_, post) => { post.checks.blockers = [null]; },
  'finding without message': (_, post) => { post.checks.warnings = [{ id: 'W8' }]; },
  'post checks is text': (_, post) => { post.checks = 'ok'; },
  'package checks is a list': (pkg) => { pkg.checks = []; },
};
for (const [i, [name, change]] of Object.entries(malformed).entries()) {
  if (group !== `malformed ${1 + (i % 2)}`) continue;
  save(example(change));
  const json = cli(['--json', '--write']);
  assert.equal(json.status, 1, `${name}: ${json.stderr}`);
  const out = JSON.parse(json.stdout);
  assert.ok(c1([out.package, ...Object.values(out.posts)].flatMap((c) => c.blockers)) > 0, `${name}: C1 in --json`);
  const again = cli();
  assert.equal(again.status, 1, `${name}: second run`);
  assert.match(again.stdout, /BLOCKER C1/, `${name}: C1 in the text output`);
  if (!name.includes('checks is')) {
    const pkg = saved();
    assert.ok(c1([pkg.checks, ...(Array.isArray(pkg.posts) ? pkg.posts : []).map((p) => p?.checks)].flatMap((c) => c?.blockers ?? [])) > 0, `${name}: C1 saved`);
  }
}
if (group === 'findings') {
  // What cannot hold findings is reported and left alone, and a misplaced finding is kept.
  save(example(malformed['post checks is text']));
  cli();
  assert.equal(saved().posts[0].checks, 'ok');
  save(example((_, post) => { post.checks.blockers = { id: 'F4', message: 'close paraphrase' }; }));
  assert.match(cli().stdout, /BLOCKER C1: checks\.blockers must be array/);
  assert.equal(cli().status, 1);
  assert.deepEqual(saved().posts[0].checks.blockers, [{ id: 'F4', message: 'close paraphrase' }]);
  // Older packages stay valid: null in an optional field, and no `checks` yet.
  save(example((pkg, post) => { delete pkg.checks; delete post.checks; post.siblingOf = null; post.media[0].rights.holder = null; post.trypost = null; post.review.notes = null; }));
  assert.equal(cli().status, 0);
  assert.deepEqual(saved().posts[0].checks.blockers, []);
  // Two posts with one ID both show up in --json.
  save(example((pkg, post) => { pkg.posts[1].id = post.id; post.media[0].altText = ''; }));
  {
    const out = JSON.parse(cli(['--json']).stdout);
    assert.equal(Object.values(out.posts).flatMap((c) => c.blockers).length, out.blockers);
  }
}

// 9. Unusable input is exit 2 with a message, never a crash or a pass, and the package is not rewritten.
if (group === 'input') {
  for (const bad of ['null', '[]', '{']) {
    save(bad);
    const { status, stderr } = cli();
    assert.equal(status, 2, bad);
    assert.doesNotMatch(stderr, /TypeError/);
    assert.equal(readFileSync(pkgFile, 'utf8'), bad);
  }
  save(example());
  // Another contract is refused in every mode; a missing one is still C1.
  const foreign = JSON.stringify(example((pkg) => { pkg.contract = 'other-social/1'; }));
  for (const mode of ['--write', '--drafts', '--hash', '--json']) {
    save(foreign);
    const { status, stdout, stderr } = cli([mode]);
    assert.equal(status, 2, mode);
    assert.match(stderr, /other-social\/1/);
    assert.equal(stdout, '', mode);
    assert.equal(readFileSync(pkgFile, 'utf8'), foreign, mode);
  }
  save(example((pkg) => { delete pkg.contract; }));
  assert.equal(cli([]).status, 1);
  save(example());
  const cfg = join(dir, 'config.json');
  for (const bad of [null, { links: { allowedPrefixes: 'https://example.org/' } }, { freshness: { maxAgeHours: 'a day' } }, { sources: { excludedDomains: [5] } },
    { languages: { cs: 'ty' } }, { languages: { cs: { address: 'tykani' } } }, { languages: { en: { variant: 'British' } } }]) {
    save(bad, cfg);
    assert.equal(cli(['--write'], cfg).status, 2, JSON.stringify(bad));
  }
  // Left out or null is a choice, not a mistake.
  for (const languages of [{ cs: { address: 'vy' }, en: { variant: 'en-US' } }, { cs: {}, en: { variant: null } }]) {
    save({ ...config, languages }, cfg);
    assert.notEqual(cli([], cfg).status, 2, JSON.stringify(languages));
  }
  assert.equal(cli(['--now', 'soon']).status, 2);
  assert.equal(cli(['--hash']).status, 0);
  save(example((pkg) => { pkg.posts.push(null); }));
  assert.equal(cli(['--hash']).status, 2);
  const history = join(dir, 'history');
  mkdirSync(history);
  save('{', join(history, 'broken.json'));
  save(example());
  assert.match(cli(['--history', history]).stderr, /broken\.json/);
  // Through a symlink the command must still run.
  save(example((_, post) => { delete post.review; }));
  symlinkSync(root, join(dir, 'toolkit'));
  assert.equal(cli([], undefined, join(dir, 'toolkit/scripts/check-package.mjs')).status, 1);
}

// 10. COR-005: an acknowledgement covers the finding it names and nothing else, and is never removed.
if (group === 'acknowledgements') {
  const slash = (post, network, word) => { post.copy.networks[network].text += ` ${word} jsi tam?`; };
  const line = (stdout, network) => stdout.split('\n').find((l) => l.includes('warning W1') && l.includes(`[${network},`));
  save(example((_, post) => slash(post, 'bluesky', 'Byl/a')));
  cli();
  const pkg = saved();
  const [finding] = pkg.posts[0].checks.warnings;
  const kept = { id: 'W1', network: finding.network, rule: finding.rule, message: finding.message, reason: 'quoted from a sign', by: 'owner', at: '2026-11-21' };
  const old = { id: 'W1', reason: 'fine last time', by: 'owner', at: '2026-11-01' };
  pkg.posts[0].checks.acknowledged = [old, kept];
  save(pkg);
  assert.match(line(cli().stdout, 'bluesky'), /\(acknowledged\)$/);

  // The same rule on another network is new; so is another match in the acknowledged text, or a repeat of it.
  slash(pkg.posts[0], 'facebook', 'Byl/a');
  save(pkg);
  let { stdout, status } = cli();
  assert.equal(status, 0);
  assert.match(line(stdout, 'bluesky'), /\(acknowledged\)$/);
  assert.match(line(stdout, 'facebook'), /open; an earlier W1 was kept because: quoted from a sign/);
  for (const word of ['Viděl/a', 'Byl/a']) {
    const next = structuredClone(pkg);
    slash(next.posts[0], 'bluesky', word);
    save(next);
    ({ stdout } = cli());
    assert.match(line(stdout, 'bluesky'), /open; an earlier W1/, word);
    assert.deepEqual(saved().posts[0].checks.acknowledged, [old, kept]);
  }

  // An older reason that names only the ID is history, and an acknowledgement never applies to a blocker.
  save(example((_, post) => { slash(post, 'bluesky', 'Byl/a'); post.checks.acknowledged = [old]; }));
  assert.match(line(cli().stdout, 'bluesky'), /open; an earlier W1 was kept because: fine last time/);
  save(example((_, post) => { post.media[0].altText = ''; post.checks.acknowledged = [{ ...old, id: 'M2' }]; }));
  ({ stdout, status } = cli());
  assert.equal(status, 1);
  assert.doesNotMatch(stdout, /acknowledged|kept because/);
}

// 11. COR-003, COR-004: draft records, through the command and with real media files.
const image = join(dir, 'media/2026-W48-saved-filters.png');
mkdirSync(dirname(image));
const drafts = () => {
  const { status, stdout, stderr } = cli(['--drafts']);
  assert.notEqual(status, 2, stderr);
  const plan = JSON.parse(stdout)['2026-W48-whats-new-saved-filters-cs'];
  return { status, plan, actions: Object.fromEntries(Object.entries(plan).map(([n, d]) => [n, d.action])) };
};
const both = (action) => ({ facebook: action, bluesky: action });
const firstPost = (id) => saved().posts[0].checks[id === 'D2' ? 'blockers' : 'warnings'].filter((x) => x.id === id);
if (group === 'drafts' || group === 'records') {
  writeFileSync(image, 'first render');
  const done = example();
  save(done);
  assert.deepEqual(drafts().actions, both('create'));
  const { plan } = drafts();
  const complete = (pkg, post) => {
    post.trypost = { contentHash: contentHash(post), posts: ['facebook', 'bluesky'].map((network, i) => ({ network, postId: `d${i}`, accountId: 'a', draftHash: plan[network].draftHash })) };
  };
  complete(done, done.posts[0]);
  const attempt = (change, before = () => {}) => {
    writeFileSync(image, 'first render');
    before();
    const pkg = structuredClone(done);
    change(pkg.posts[0], pkg);
    save(pkg);
    return drafts();
  };

  if (group === 'drafts') {
    // Nothing changed: nothing to write, nothing to warn about.
    assert.deepEqual(attempt(() => {}).actions, both('unchanged'));
    assert.equal(cli().status, 0);
    assert.deepEqual(firstPost('W12'), []);

    // Each change that contentHash does not see is an update, with a W12 and the same hash as before.
    const unseen = {
      'alt text': [(post) => { post.media[0].altText = 'Jiný popis'; }],
      date: [(post) => { post.intendedDate = '2026-11-26'; }],
      time: [(post) => { post.intendedTime = '11:00'; }],
      'time zone': [(post, pkg) => { pkg.period.timeZone = 'Europe/London'; }],
      'image file': [() => {}, () => writeFileSync(image, 'second render')],
      'image removed': [(post) => { post.media = []; }],
    };
    for (const [name, [change, before]] of Object.entries(unseen)) {
      assert.deepEqual(attempt(change, before).actions, both('update'), name);
      assert.equal(contentHash(saved().posts[0]), done.posts[0].trypost.contentHash, name);
      assert.equal(cli().status, 0, name);
      assert.equal(firstPost('W12').length, 2, name);
    }
    // A changed text concerns only its own network, and a later change reopens an acknowledged W12.
    assert.deepEqual(attempt((post) => { post.copy.networks.bluesky.text += ' Hotovo.'; }).actions, { facebook: 'unchanged', bluesky: 'update' });
    cli();
    const [first] = firstPost('W12');
    assert.equal(first.network, 'bluesky');
    const next = saved();
    next.posts[0].checks.acknowledged = [{ id: 'W12', network: 'bluesky', message: first.message, reason: 'later', by: 'owner', at: '2026-11-21' }];
    next.posts[0].copy.networks.bluesky.text += ' Opravdu.';
    save(next);
    assert.match(cli().stdout, /W12 \[bluesky\].*open; an earlier W12/);

    // A tag added to the separate list changes its own network's draft, and the plan gives the text to send.
    const tagged = attempt((post) => { post.copy.networks.facebook.hashtags = ['#exampleapp']; });
    assert.deepEqual(tagged.actions, { facebook: 'update', bluesky: 'unchanged' });
    assert.equal(tagged.plan.facebook.text, `${done.posts[0].copy.networks.facebook.text}\n\n#exampleapp`);
    assert.equal('text' in tagged.plan.bluesky, false);

    // Unfinished and older records are finished, not skipped or created again.
    assert.deepEqual(attempt((post) => { delete post.trypost.posts[1].draftHash; }).actions, { facebook: 'unchanged', bluesky: 'finish' });
    // One connected network and one manual export: valid, and the missing one is never an error.
    assert.deepEqual(attempt((post) => { post.trypost.posts.pop(); }).actions, { facebook: 'unchanged', bluesky: 'create' });
    assert.equal(cli().status, 0);
    // A dropped post or a removed network keeps its draft and is reported.
    assert.deepEqual(attempt((post) => { post.review.status = 'dropped'; }).actions, both('leave'));
    assert.deepEqual(attempt((post) => { delete post.copy.networks.bluesky; }).actions, { facebook: 'unchanged', bluesky: 'leave' });
  }

  if (group === 'records') {
    // D2: every record that could lead to a duplicate blocks, on repeated runs too.
    const unsafe = {
      'no records': (tp) => { tp.posts = []; },
      'empty record': (tp) => { tp.posts = [{}]; },
      'missing ID': (tp) => { delete tp.posts[1].postId; },
      'blank ID': (tp) => { tp.posts[1].postId = ' '; },
      'null ID': (tp) => { tp.posts[1].postId = null; },
      'started before any hash': (tp) => { tp.contentHash = null; tp.posts = [{ network: 'facebook', accountId: 'a', attemptedAt: now }]; },
      'no network': (tp) => { delete tp.posts[1].network; },
      'one network twice': (tp) => { tp.posts[1].network = 'facebook'; },
      'one ID twice': (tp) => { tp.posts[1].postId = 'd0'; },
    };
    for (const [name, change] of Object.entries(unsafe)) {
      const pkg = structuredClone(done);
      change(pkg.posts[0].trypost);
      save(pkg);
      for (const run of [1, 2]) {
        const { status, stdout } = cli();
        assert.equal(status, 1, `${name}, run ${run}`);
        assert.match(stdout, /BLOCKER D2/, name);
        assert.ok(firstPost('D2').length > 0, name);
      }
      if (name !== 'no records') assert.equal(drafts().status, 1, name);
    }
    // The same draft recorded by two posts.
    attempt((post, pkg) => { pkg.posts[1].trypost.posts = [{ network: 'facebook', postId: 'd0' }]; });
    assert.match(cli().stdout, /D2 \[facebook\]: draft d0 is recorded more than once/);

    // Media that cannot be identified, or is not the reviewed file, stops the network.
    assert.deepEqual(attempt((post) => { post.media[0].sha256 = '0'.repeat(64); }).actions, both('stop'));
    assert.deepEqual(attempt((post) => { post.media[0].path = 'media/none.png'; }).actions, both('stop'));
    assert.equal(attempt((post) => { Object.assign(post.media[0], { path: 'media/none.png', sha256: '0'.repeat(64) }); }).actions.facebook, 'update');
    // Another account is never written to.
    const cfg = structuredClone(config);
    cfg.networks.facebook.accountId = 'b';
    assert.equal(draftPlan(done, done.posts[0], cfg, () => '0').facebook.action, 'stop');
  }
}

// 12. A model of the draft flow in references/trypost.md against a fake TryPost, interrupted before every step
// and then retried. It shows that the records are enough to recover; it does not prove that an agent follows them.
if (!group) {
  class Interrupted extends Error {}
  // The two ways to write media, as TryPost describes its tools: attaching appends, an update replaces the list.
  const upload = ([sha256, altText]) => ({ id: `m${sha256}`, sha256, altText });
  const attach = (d, item) => { d.media.push(upload(item)); };
  const update = (d, { media, ...fields }) => { Object.assign(d, fields, media ? { media: media.map(upload) } : {}); };
  const flow = (disk, remote, stopAt, blind = false) => {
    let step = 0;
    const tick = () => { if (step++ === stopAt) throw new Interrupted(); };
    const reports = [];
    const file = () => disk.file;
    const pkg = JSON.parse(disk.pkg);
    const post = pkg.posts[0];
    post.trypost ??= {};
    post.trypost.posts ??= [];
    const store = () => { tick(); disk.pkg = JSON.stringify(pkg); };
    const date = () => `${post.intendedDate}T${post.intendedTime}`;
    const text = (network) => post.copy.networks[network].text;
    const find = (network, record) => remote.filter((d) => !blind && d.network === network && (d.note ? d.note === post.id : [text(network), record?.sent?.text].includes(d.text)));
    const mine = (d) => d.media.map((m) => [m.sha256, m.altText]);
    const wanted = () => (post.media || []).map((m) => [file(), m.altText]);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    for (const r of post.trypost.posts.filter((x) => !x.postId)) { // recovery: only the search
      const found = find(r.network, r);
      if (found.length === 1) { r.postId = found[0].id; store(); } else reports.push(`${r.network}: unknown draft`);
    }
    for (const [network, due] of Object.entries(draftPlan(pkg, post, {}, file))) {
      if (due.action === 'stop' || due.action === 'leave') { reports.push(`${network}: ${due.action}`); continue; }
      if (due.action === 'unchanged') continue;
      let record = post.trypost.posts.find((x) => x.network === network);
      if (due.action === 'create') {
        const found = find(network);
        if (found.length > 1) { reports.push(`${network}: several`); continue; }
        record = { network, attemptedAt: now, sent: { text: text(network), scheduledAt: date(), media: [] } };
        post.trypost.posts.push(record);
        if (found.length) record.postId = found[0].id;
        store();
        if (!found.length) {
          tick();
          const id = `d${remote.length}`;
          remote.push({ id, network, status: 'draft', text: text(network), scheduledAt: date(), media: [], note: null });
          tick(); // created, but the response is lost
          record.postId = id;
          store();
        }
      }
      const d = remote.find((x) => x.id === record.postId);
      const sent = record.sent;
      const ours = d?.status === 'draft' && sent && [sent.text, text(network)].includes(d.text) && [sent.scheduledAt, date()].includes(d.scheduledAt)
        && (same(mine(d), sent.media.map((m) => [m.sha256, m.altText])) || same(mine(d), wanted()));
      if (!ours) { reports.push(`${network}: not ours to change`); continue; }
      if (!d.note) { tick(); d.note = post.id; }
      // One call with everything that changed; the first image of a new draft is attached instead.
      const changed = {};
      if (d.text !== text(network)) changed.text = text(network);
      if (d.scheduledAt !== date()) changed.scheduledAt = date();
      const empty = d.media.length === 0;
      if (!empty && !same(mine(d), wanted())) changed.media = wanted();
      if (Object.keys(changed).length) { tick(); update(d, changed); }
      if (empty) for (const item of wanted()) { tick(); attach(d, item); }
      sent.media = structuredClone(d.media);
      store();
      Object.assign(record, { sent: { text: d.text, scheduledAt: d.scheduledAt, media: structuredClone(d.media) }, draftHash: draftPlan(pkg, post, {}, file)[network].draftHash });
      store();
    }
    if (reports.length === 0) { post.trypost.contentHash = contentHash(post); store(); }
    return { reports, steps: step };
  };
  const start = () => ({ disk: { file: 'aa', pkg: JSON.stringify(example()) }, remote: [] });
  const edit = (disk, change) => { const pkg = JSON.parse(disk.pkg); change(pkg.posts[0]); disk.pkg = JSON.stringify(pkg); };
  const interrupted = (disk, remote, at) => { try { flow(disk, remote, at); } catch (error) { if (!(error instanceof Interrupted)) throw error; } };
  const settled = (disk, remote, name) => {
    assert.equal(new Set(remote.map((d) => d.network)).size, remote.length, `${name}: duplicate draft`);
    const { reports } = flow(disk, remote);
    const post = JSON.parse(disk.pkg).posts[0];
    assert.equal(new Set(remote.map((d) => d.network)).size, remote.length, `${name}: duplicate draft after the retry`);
    for (const d of remote) assert.ok(d.media.length <= 1, `${name}: image attached twice`);
    if (reports.length === 0) {
      assert.equal(remote.length, 2, name);
      for (const d of remote) assert.deepEqual([d.text, d.media.map((m) => [m.sha256, m.altText])], [post.copy.networks[d.network].text, [[disk.file, post.media[0].altText]]], name);
      const before = JSON.stringify(remote);
      assert.deepEqual(flow(disk, remote).reports, [], name);
      assert.equal(JSON.stringify(remote), before, `${name}: a run with nothing to do wrote something`);
    }
    return reports;
  };

  const { disk: clean, remote: finished } = start();
  const { steps } = flow(clean, finished);
  let recovered = 0;
  for (let at = 0; at < steps; at++) {
    const { disk, remote } = start();
    interrupted(disk, remote, at);
    // First a retry whose search cannot see the draft (it arrived late or lost its label): no second one.
    const unseen = { disk: structuredClone(disk), remote: structuredClone(remote) };
    flow(unseen.disk, unseen.remote, undefined, true);
    assert.equal(new Set(unseen.remote.map((d) => d.network)).size, unseen.remote.length, `create, step ${at}: duplicate of a draft the search missed`);
    if (settled(disk, remote, `create, step ${at}`).length === 0) recovered++;
  }
  assert.ok(recovered > steps / 2, `only ${recovered} of ${steps} interruptions recovered without the owner`);

  // The same for an update of everything at once.
  const change = (disk) => { disk.file = 'bb'; edit(disk, (post) => { post.intendedDate = '2026-11-26'; post.media[0].altText = 'Jiný popis'; for (const n of Object.values(post.copy.networks)) n.text += ' Hotovo.'; }); };
  const probe = { disk: structuredClone(clean), remote: structuredClone(finished) };
  change(probe.disk);
  const { steps: updateSteps } = flow(probe.disk, probe.remote);
  for (let at = 0; at < updateSteps; at++) {
    const disk = structuredClone(clean);
    const remote = structuredClone(finished);
    change(disk);
    interrupted(disk, remote, at);
    settled(disk, remote, `update, step ${at}`);
  }

  // An image taken out of the package leaves the draft too.
  {
    const disk = structuredClone(clean);
    const remote = structuredClone(finished);
    edit(disk, (post) => { post.media = []; });
    assert.deepEqual(flow(disk, remote).reports, []);
    for (const d of remote) assert.deepEqual(d.media, [], 'a removed image stayed on the draft');
  }

  // What the owner touched stays exactly as it is, and a deleted draft is not created again.
  const touched = {
    'text edit': (d) => { d.text = 'Vlastní text.'; },
    'moved date': (d) => { d.scheduledAt = '2026-11-28T09:00'; },
    'own image': (d) => { d.media = [{ id: 'own', sha256: 'cc', altText: 'Vlastní' }]; },
    approved: (d) => { d.status = 'pending_approval'; },
    scheduled: (d) => { d.status = 'scheduled'; },
    published: (d) => { d.status = 'published'; },
  };
  for (const [name, touch] of Object.entries(touched)) {
    const disk = structuredClone(clean);
    const remote = structuredClone(finished);
    touch(remote[0]);
    const before = JSON.stringify(remote[0]);
    change(disk);
    assert.equal(flow(disk, remote).reports.length, 1, name);
    assert.equal(JSON.stringify(remote[0]), before, name);
  }
  const disk = structuredClone(clean);
  const remote = structuredClone(finished).slice(1);
  change(disk);
  assert.equal(flow(disk, remote).reports.length, 1);
  assert.equal(remote.length, 1, 'a deleted draft was created again');
}

if (!group) {
  const failed = await Promise.all(GROUPS.map((name) => new Promise((done, stop) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit' }).on('error', stop).on('close', (code) => done(code === 0 ? null : name));
  })));
  if (failed.some(Boolean)) {
    console.error(`check-package selftest: failed in ${failed.filter(Boolean).join(', ')}`);
    process.exit(1);
  }
  console.log('check-package selftest: ok');
}
