#!/usr/bin/env node
// Self-test for check-package.mjs: the example passes, the bad fixture raises the expected IDs,
// the language lint catches and spares the phrases it should, and the command itself keeps, replaces and
// reports findings correctly across repeated runs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPackage, contentHash, packageSchema, shapeErrors } from './check-package.mjs';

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

// 7. COR-001: findings from people and projects survive every run; the toolkit's own are replaced.
{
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
for (const [name, change] of Object.entries(malformed)) {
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

// 9. Unusable input is exit 2 with a message, never a crash or a pass, and the package is not rewritten.
{
  for (const bad of ['null', '[]', '{']) {
    save(bad);
    const { status, stderr } = cli();
    assert.equal(status, 2, bad);
    assert.doesNotMatch(stderr, /TypeError/);
    assert.equal(readFileSync(pkgFile, 'utf8'), bad);
  }
  save(example());
  const cfg = join(dir, 'config.json');
  for (const bad of [null, { links: { allowedPrefixes: 'https://example.org/' } }, { freshness: { maxAgeHours: 'a day' } }, { sources: { excludedDomains: [5] } }]) {
    save(bad, cfg);
    assert.equal(cli(['--write'], cfg).status, 2, JSON.stringify(bad));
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
{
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

console.log('check-package selftest: ok');
