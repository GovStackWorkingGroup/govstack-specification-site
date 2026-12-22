import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import YAML from 'yaml';

import { generateSite } from '../adapters/purpose.mjs';
import { GROUPS } from '../adapters/purpose-model.mjs';
import { checkBuilt } from '../scripts/check-built.mjs';
import { normalizePublication, resolveBuild } from '../scripts/publication.mjs';
import { parseList, siteArguments } from '../scripts/publish.mjs';

const execFileAsync = promisify(execFile);
const example = fileURLToPath(new URL('../examples/purpose/', import.meta.url));
const OFFER = 'chapters/what_we_offer.md';
const STORY = 'introduction/story.md';
const REGISTER = 'resources/value_propositions.yml';

// The example source in its own repository, with some files changed or added.
async function build(changes = {}, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'purpose-'));
  const sourceRoot = path.join(root, 'source');
  const siteRoot = path.join(root, 'site');
  await cp(example, sourceRoot, { recursive: true });
  for (const [name, change] of Object.entries(changes)) {
    const file = path.join(sourceRoot, name);
    const before = await readFile(file, 'utf8').catch(() => '');
    const after = typeof change === 'function' ? change(before) : change;
    assert.notEqual(after, before, `the change to ${name} must apply`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, after);
  }
  const git = (...args) => execFileAsync('git', ['-C', sourceRoot, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args]);
  await git('init', '-q');
  await git('add', '.');
  await git('commit', '-qm', 'source');
  const manifest = await generateSite({ sourceRoot, siteRoot, base: '/purpose/', ...options });
  const page = async (route) => {
    const file = await readFile(path.join(siteRoot, 'src/content/docs', `${route || 'index'}.md`), 'utf8');
    return file.replace(/^---\n[\s\S]*?\n---\n/, '');
  };
  return { sourceRoot, siteRoot, manifest, page };
}
const swap = (from, to) => (text) => text.replace(from, to);
const append = (text) => (before) => `${before}\n${text}\n`;
const count = (text, pattern) => [...text.matchAll(pattern)].length;

test('publishes the pages of toc.yml without the README', async () => {
  const { manifest, siteRoot } = await build();
  const routes = manifest.pages.map(({ route }) => route);
  for (const route of ['introduction/story', 'chapters/why_govstack_exists', 'chapters/who_we_serve', 'chapters/what_we_offer', 'chapters/get_involved', 'resources/value_propositions']) {
    assert.ok(routes.includes(route), route);
  }
  assert.ok(!manifest.pages.some(({ source }) => source === 'README.md'));
  assert.deepEqual(manifest.warnings, []);
  assert.equal(manifest.sourceDirty, false);
  const files = (await readdir(path.join(siteRoot, 'src/content/docs'), { recursive: true })).filter((name) => name.endsWith('.md'));
  assert.equal(files.length, manifest.pages.length);
});

test('the index counts towards the source digest', async () => {
  const [before, after] = await Promise.all([build(), build({ 'resources/mock_index.yml': append('# A comment.') })]);
  assert.notEqual(before.manifest.sourceDigest, after.manifest.sourceDigest);
});

test('renders the tags, and leaves tags in code untouched', async () => {
  const { page } = await build();
  const why = await page('chapters/why_govstack_exists');
  assert.equal(count(why, /class="purpose-myth"/g), 2);
  assert.match(why, /<span>Myth<\/span> <s>The library sells books\.<\/s>/);
  assert.match(why, /<p class="purpose-myth-label">Fact<\/p>\n\nIt lends plans, and \*\*never\*\* sells a book\.\n\n<\/div>/);
  assert.match(why, /`\{% status value="in-development" %\}`/);
  const story = await page('introduction/story');
  assert.match(story, /<ol class="purpose-steps">/);
  assert.match(story, /<li class="purpose-step">\n\n### Deciders choose a place\n/);
  assert.match(story, /<p class="purpose-status">In development<\/p>\n+The opening date is not set\./);
  assert.doesNotMatch(story, /\{%/);
  const offer = await page('chapters/what_we_offer');
  assert.match(offer, /<aside class="purpose-hint purpose-hint-success" aria-label="Our promise">\n<p class="purpose-hint-title">Our promise<\/p>/);
});

test('a hint without a label has the title of its style', async () => {
  const { page } = await build({ 'chapters/get_involved.md': append('{% hint style="warning" %}\nMind the *step*.\n{% endhint %}') });
  assert.match(await page('chapters/get_involved'), /<p class="purpose-hint-title">Caution<\/p>\n\nMind the \*step\*\.\n\n<\/aside>/);
});

test('shows the abstract once, as the lead', async () => {
  const { page } = await build();
  for (const [route, abstract] of [['introduction/story', 'An invented story of a town that opens a reading room.'], ['chapters/get_involved', 'How to take part.']]) {
    const body = await page(route);
    assert.ok(body.includes(`<p class="purpose-lead">${abstract}</p>`), route);
    assert.equal(body.split(abstract).length, 2, route);
  }
});

test('a link to a value proposition goes to its row', async () => {
  const { page } = await build({ 'chapters/get_involved.md': append('<a href="what_we_offer.md#friendly-visits">Visits</a> and [offers](what_we_offer.md)') });
  assert.match(await page('introduction/story'), /using the \[shelf plan\]\(\/purpose\/resources\/value_propositions\/#shared-shelf-plan\)/);
  const involved = await page('chapters/get_involved');
  assert.match(involved, /<a href="\/purpose\/resources\/value_propositions\/#friendly-visits">/);
  assert.match(involved, /\[offers\]\(\/purpose\/chapters\/what_we_offer\/\)/);
});

test('a data-urn element links to the address of its index entry', async () => {
  const { page } = await build();
  const offer = await page('chapters/what_we_offer');
  assert.match(offer, /\| <a class="purpose-reference" href="https:\/\/example\.invalid\/shelf-framework" title="govstack:spec">Shelf Framework<\/a> \|/);
  // A placeholder keeps the look of a link, and has no address to jump to; each link has its own line.
  assert.match(offer, /<\/a><br><a class="purpose-reference" role="link" aria-disabled="true" title="govstack:spec:bb:&lt;name&gt;#measures">Shelf measures<\/a>/);
  assert.doesNotMatch(offer, /data-urn|href="#"/);
});

test('the register page has a row per value proposition, delivered in the order of the register', async () => {
  const { page, manifest } = await build();
  const body = await page('resources/value_propositions');
  const rows = body.split('<article ').slice(1);
  assert.deepEqual(rows.map((row) => /id="([^"]+)"/.exec(row)[1]), ['shared-shelf-plan', 'shelves-that-fit', 'friendly-visits']);
  const entries = (row) => [...row.matchAll(/purpose-entry-name">([^<]+)<\/span> <span class="purpose-entry-kind">([^<]+)</g)].map((match) => [match[1], match[2]]);
  assert.deepEqual(rows.map(entries), [
    [['Travelling library', 'Offering'], ['Shelf Framework', 'Specification']],
    [['Shelf measures', 'Building Block specifications'], ['Shelf Framework', 'Specification']],
    [['Travelling library', 'Offering']],
  ]);
  assert.match(rows[0], /<h2 class="purpose-row-title">Shared shelf plan<\/h2>/);
  assert.match(rows[2], /<h2 class="purpose-row-title">Friendly visits <span class="purpose-badge">Draft<\/span><\/h2>/);
  assert.match(rows[0], /<a class="purpose-chip" href="\/purpose\/for\/deciders\/">Deciders<\/a>/);
  assert.match(rows[0], /<span>Identifier<\/span> <code>govstack:value:shared-shelf-plan<\/code>/);
  assert.doesNotMatch(body, /Card catalogue/); // retired
  const { anchors } = manifest.pages.find(({ source }) => source === REGISTER);
  assert.deepEqual(anchors.map(({ id }) => id), ['shared-shelf-plan', 'shelves-that-fit', 'friendly-visits']);
});

test('the filters are hidden until the script runs, and offer only what has value propositions', async () => {
  const body = await (await build()).page('resources/value_propositions');
  assert.match(body, /<div class="purpose-filters not-content" data-purpose-filters hidden>/);
  assert.deepEqual([...body.matchAll(/data-filter="(\w+)" data-value="([^"]*)"/g)].map((match) => `${match[1]}:${match[2]}`), [
    'offerings:', 'offerings:plans', 'offerings:travelling-library',
    'groups:', 'groups:deciders', 'groups:funders', 'groups:implementers', 'groups:practitioners',
  ]);
  assert.match(body, />3 value propositions<\/p>/);
});

test('the offerings page lists every offering and publication by kind', async () => {
  const { page, manifest } = await build();
  const body = await page('resources/offerings');
  assert.equal(manifest.pages.find(({ route }) => route === 'resources/offerings').generated, true);
  assert.deepEqual([...body.matchAll(/^#+ (.+)$/gm)].map((match) => match[1].replace(/<a[^>]*><\/a>/, '')), [
    'Plans', 'Specifications', 'Building Block specifications', 'Guides', 'Travelling library',
  ]);
  assert.match(body, /<a class="purpose-button purpose-button-line" role="link" aria-disabled="true" title="govstack:offering:plans">Go to the plans/);
  assert.match(body, /<a class="purpose-button purpose-button-line" href="https:\/\/example\.invalid\/travelling-library" title="govstack:offering:travelling-library">Go to the travelling library/);
  assert.equal(count(body, /class="purpose-publication"/g), 3);
  assert.match(body, /Shelf measures[^\n]*href="\/purpose\/resources\/value_propositions\/#shelves-that-fit"/);
  assert.match(body, /<p class="purpose-promise">With the travelling library, towns learn from each other\.<\/p>/);
});

test('What we offer shows each value proposition as its row, once', async () => {
  const { page, manifest } = await build();
  const body = await page('chapters/what_we_offer');
  assert.deepEqual([...body.matchAll(/<article class="purpose-row not-content" id="([^"]+)"/g)].map((match) => match[1]), ['shared-shelf-plan', 'shelves-that-fit', 'friendly-visits']);
  assert.match(body, /<h4 class="purpose-row-title">Shared shelf plan<\/h4>/);
  // The block that refers to it keeps its heading, with an id of its own.
  assert.match(body, /#### <a id="shared-shelf-plan-section" href="#shared-shelf-plan-section"><\/a>Shared shelf plan\n\n<p class="purpose-identifier"><span>Identifier<\/span> <code>govstack:value:shared-shelf-plan<\/code><\/p>\n\nThe travelling library also shows the \[shared shelf plan\]\(#shared-shelf-plan\)/);
  const ids = manifest.pages.find(({ source }) => source === OFFER).anchors.map(({ id }) => id);
  assert.ok(ids.includes('shared-shelf-plan') && ids.includes('shared-shelf-plan-section'));
});

test('a generated button follows each promise', async () => {
  const { page } = await build();
  const body = await page('chapters/what_we_offer');
  assert.match(body, /<p>With our plans, any town builds its own reading room\.<\/p>\n\n<\/aside>\n\n<p class="purpose-go-to"><a [^>]*title="govstack:offering:plans">Go to the plans/);
  assert.equal(count(body, /purpose-go-to/g), 2);
});

test('the register and the index apply where What we offer differs', async () => {
  const { page, manifest } = await build({
    [OFFER]: (text) => text.replace('any town builds its own', 'a town gets a').replace('every shelf has the same measures', 'shelves are alike').replace('#measures">Shelf measures', '#measures">Sizes'),
  });
  assert.equal(manifest.warnings.length, 3);
  const body = await page('chapters/what_we_offer');
  assert.match(body, /any town builds its own/);
  assert.match(body, /every shelf has the same measures/);
  assert.doesNotMatch(body, /a town gets a|shelves are alike|Sizes/);
});

test('no other page depends on the sections of What we offer', async () => {
  const [full, cut] = await Promise.all([build(), build({ [OFFER]: (text) => text.slice(0, text.indexOf('## Value proposition of plans')) })]);
  assert.ok(cut.manifest.warnings.length >= 5);
  assert.deepEqual(cut.manifest.sidebar, full.manifest.sidebar);
  for (const { route, source } of full.manifest.pages) {
    if (source !== OFFER) assert.equal(await cut.page(route), await full.page(route), route);
  }
});

test('the story shows value propositions as chips, followed by their offerings', async () => {
  const story = await (await build()).page('introduction/story');
  const lines = [...story.matchAll(/<div class="purpose-step-links not-content"><span>([^<]+)<\/span>(.*)<\/div>/g)]
    .map((match) => [match[1], [...match[2].matchAll(/href="([^"]+)">([^<]+)</g)].map((link) => `${link[2]} ${link[1]}`)]);
  assert.deepEqual(lines, [
    ['Value proposition:', ['Shared shelf plan /purpose/resources/value_propositions/#shared-shelf-plan']],
    ['Offerings:', ['Plans /purpose/resources/offerings/#plans', 'Travelling library /purpose/resources/offerings/#travelling-library']],
    ['Value propositions:', ['Shared shelf plan /purpose/resources/value_propositions/#shared-shelf-plan', 'Friendly visits /purpose/resources/value_propositions/#friendly-visits']],
    ['Offerings:', ['Plans /purpose/resources/offerings/#plans', 'Travelling library /purpose/resources/offerings/#travelling-library']],
  ]);
});

test('the sidebar and the generated pages', async () => {
  const { manifest } = await build();
  assert.deepEqual(manifest.sidebar.map(({ label, items }) => [label, items.map((item) => `${item.label} ${item.slug}`)]), [
    ['Start here', ['Front page ', 'Short version short-version']],
    ['Introduction', ['How a town opens a reading room introduction/story']],
    ['Chapters', ['Why the library exists chapters/why_govstack_exists', 'Who we serve chapters/who_we_serve', 'What we offer chapters/what_we_offer', 'Get involved chapters/get_involved']],
    ['Resources', ['Value propositions resources/value_propositions', 'Offerings resources/offerings']],
    ['Views by group', [
      'Deciders for/deciders', 'Funders for/funders', 'Implementers for/implementers', 'Practitioners for/practitioners', 'Software and service providers for/providers',
      'Standards and market-shaping organisations for/standards-organisations', 'Academia for/academia', 'Contributors for/contributors',
    ]],
  ]);
  assert.deepEqual(manifest.pages.filter((page) => page.generated).map(({ route }) => route), [
    '', 'short-version', 'resources/offerings', ...manifest.sidebar.at(-1).items.map(({ slug }) => slug),
  ]);
});

test('the front page draws one node per step and shows only active value propositions', async () => {
  const { siteRoot, page } = await build();
  const frontmatter = YAML.parse(/^---\n([\s\S]*?)\n---/.exec(await readFile(path.join(siteRoot, 'src/content/docs/index.md'), 'utf8'))[1]);
  assert.equal(frontmatter.template, 'splash');
  assert.equal(frontmatter.hero.title, 'Together, we draw a plan that any town can build.');
  assert.equal(frontmatter.hero.tagline, 'Why the example library exists, whom it serves and what it offers.');
  const picture = frontmatter.hero.image.html;
  assert.deepEqual([...picture.matchAll(/<a class="purpose-node purpose-node-(\w+)" href="([^"]+)"/g)].map((match) => [match[1], match[2]]), [
    ['deciders', '/purpose/introduction/story/#deciders-choose-a-place'],
    ['everyone', '/purpose/introduction/story/#all-four-groups-visit-another-town'],
    ['implementers', '/purpose/introduction/story/#implementers-and-funders-open-the-room-and-the-next-one-follows'],
  ]);
  assert.equal(count(picture, /<li>/g), 3);
  assert.equal(count(picture, /class="purpose-cycle-arrow/g), 3);
  assert.equal(count(picture, /purpose-cycle-again/g), 1);
  const body = await page('');
  assert.equal(count(body, /class="purpose-card"/g), 8);
  assert.match(body, /## Two offerings, one promise each/);
  assert.deepEqual([...body.matchAll(/<article [^>]*id="([^"]+)"/g)].map((match) => match[1]), ['shared-shelf-plan', 'shelves-that-fit']);
  assert.match(body, /<dt>Owner<\/dt><dd><code>example:authors<\/code>/);
});

test('an owner that is a placeholder is not shown as a name', async () => {
  const { page } = await build({ 'metadata.yml': swap('example:authors', 'example:<owner>') });
  assert.match(await page(''), /<dt>Owner<\/dt><dd>to be decided<\/dd>/);
});

test('the cycle has as many nodes as the story has steps', async () => {
  const step = (title) => `{% step %}\n### ${title}\n{% endstep %}\n`;
  const { siteRoot } = await build({ [STORY]: swap('{% endstepper %}', `${step('Providers deliver')}${step('Everyone reads')}{% endstepper %}`) });
  const front = await readFile(path.join(siteRoot, 'src/content/docs/index.md'), 'utf8');
  assert.equal(count(front, /purpose-node purpose-node-/g), 5);
  assert.match(front, /purpose-node-providers/);
  assert.match(front, /purpose-node-other/);
});

test('the short version has every chapter, offering and group', async () => {
  const body = await (await build()).page('short-version');
  assert.match(body, /<strong>Vision:<\/strong> Every town has a place to read\./);
  assert.equal(count(body, />Read the chapter</g), 4);
  assert.equal(count(body, />See the offering</g), 2);
  assert.equal(count(body, /href="\/purpose\/for\//g), 8);
});

test('a group page shows what names the group, what it is offered and where to start', async () => {
  const { page } = await build();
  const practitioners = await page('for/practitioners');
  assert.deepEqual([...practitioners.matchAll(/<article [^>]*id="([^"]+)"/g)].map((match) => match[1]), ['friendly-visits']);
  for (const fact of ['Librarians', 'Shelves within reach', 'Shorter walks', 'Tell us what is out of reach']) assert.ok(practitioners.includes(fact), fact);
  assert.doesNotMatch(practitioners, /you can cite/);
  assert.match(await page('for/academia'), /No value proposition names this group yet\./);
  const contributors = await page('for/contributors');
  assert.match(contributors, /## Value propositions you can cite/);
  assert.equal(count(contributors, /<tr><td><a href="\/purpose\/resources\/value_propositions\/#/g), 3);
  assert.match(await page('resources/value_propositions'), /href="\/purpose\/for\/contributors\/#value-propositions-you-can-cite"/);
});

test('search leaves out the pages that repeat others', async () => {
  const { siteRoot, manifest } = await build();
  const hidden = [];
  for (const { route } of manifest.pages) {
    const file = await readFile(path.join(siteRoot, 'src/content/docs', `${route || 'index'}.md`), 'utf8');
    if (YAML.parse(/^---\n([\s\S]*?)\n---/.exec(file)[1]).pagefind === false) hidden.push(route);
  }
  assert.deepEqual(hidden, ['short-version', ...GROUPS.map(({ id }) => `for/${id}`)]);
});

for (const [name, changes, message] of [
  ['an identifier the index lacks', { [STORY]: append('<span data-urn="govstack:guide:none">None</span>') }, /introduction\/story\.md:43: data-urn names govstack:guide:none/],
  ['an unknown tag', { [STORY]: append('{% tabs %}') }, /introduction\/story\.md:\d+: unknown tag/],
  ['an unclosed tag', { [STORY]: swap('{% endstepper %}', '') }, /introduction\/story\.md:15: \{% stepper %\} is not closed/],
  ['an unknown fragment', { [STORY]: append('[x](../chapters/what_we_offer.md#nothing)') }, /story\.md: unknown fragment #nothing on chapters\/what_we_offer\.md/],
  ['a link to a page outside toc.yml', { [STORY]: append('[x](../README.md)') }, /README\.md is not listed in toc\.yml/],
  ['a story step that names no value proposition', { [STORY]: swap('what_we_offer.md#friendly-visits)', 'what_we_offer.md#card-catalogue)') }, /story\.md: .*#card-catalogue is not a value proposition/],
  ['a missing chapter', { 'toc.yml': swap('    - get_involved.md\n', '') }, /requires chapters\/get_involved\.md/],
  ['a chapter without a title', { [STORY]: swap('title: How a town opens a reading room\n', '') }, /story\.md: title is required/],
]) {
  test(`fails for ${name}`, async () => {
    await assert.rejects(build(changes), message);
  });
}

test('the built-output check finds a raw tag outside code in this profile only', async () => {
  const distDir = await mkdtemp(path.join(os.tmpdir(), 'purpose-dist-'));
  const html = (body) => `<!doctype html><html lang="en"><head><meta name="robots" content="noindex"><title>X</title></head><body><main><h1>X</h1>${body}</main></body></html>`;
  await mkdir(path.join(distDir, 'pagefind'));
  await writeFile(path.join(distDir, 'pagefind/pagefind.js'), '');
  await writeFile(path.join(distDir, '404.html'), html(''));
  await writeFile(path.join(distDir, 'index.html'), html('<p>{% status %}</p>'));
  const errors = async (profile) => (await checkBuilt({ distDir, manifest: { profile, pages: [{ source: 'x.md', route: '' }] } })).errors;
  assert.deepEqual(await errors('purpose'), ['x.md: contains an unrendered {% … %} tag']);
  assert.deepEqual(await errors('framework'), []);
  await writeFile(path.join(distDir, 'index.html'), html('<p><code>{% status %}</code></p>'));
  assert.deepEqual(await errors('purpose'), []);
});

test('the profile resolves like the others', () => {
  const settings = resolveBuild({ profile: 'purpose', sourceRoot: '/private/tmp/source', base: '/purpose' });
  assert.equal(settings.adapter, 'purpose');
  assert.equal(settings.base, '/purpose/');
  const publication = normalizePublication({ title: 'T', version: '1', pages: [] }, settings);
  assert.equal(publication.stylesheets.at(-1), './src/styles/purpose.css');
  // Only this profile brings stylesheets; the manifest of the others stays as it was.
  for (const profile of ['framework', 'api-guide']) {
    const other = resolveBuild({ profile, sourceRoot: '/private/tmp/source' });
    assert.ok(!Object.hasOwn(normalizePublication({ title: 'T', version: '1', pages: [] }, other), 'stylesheets'), profile);
  }
  assert.deepEqual(publication.downloads.map(({ output }) => output), ['metadata.yml', 'authors.yml', 'toc.yml']);
});

test('an entry of the publishing list may name its profile', () => {
  const list = (profile) => `core_specifications:\n  - id: purpose\n    title: Purpose\n    repository: org/purpose\n    ref: main\n${profile === undefined ? '' : `    profile: ${profile}\n`}`;
  const settings = { source: '/source', output: '/output', base: '/site/', unofficial: false, beta: true };
  const passed = (profile) => siteArguments({ ...settings, entry: parseList(list(profile))[0] });
  assert.deepEqual(passed('purpose'), ['--profile', 'purpose', '--source', '/source', '--base', '/site/purpose/', '--output', '/output/purpose/', '--beta']);
  assert.deepEqual(passed().slice(0, 2), ['--profile', 'framework']);
  assert.ok(!Object.hasOwn(parseList(list())[0], 'profile'));
  for (const wrong of ['book', 'constructor', '[purpose]', 'null', '""']) {
    assert.throws(() => parseList(list(wrong)), /core_specifications\[0\]: profile must be one of api-guide, framework, purpose/, wrong);
  }
});
