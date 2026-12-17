import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { landingHtml, parseList, publish } from '../scripts/publish.mjs';

const execFileAsync = promisify(execFile);

async function fixture(t, entries = [{ id: 'wallet', repository: 'org/bb-wallet' }]) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'govstack-publish-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sources = path.join(root, 'sources');
  await mkdir(sources);
  for (const entry of entries) {
    const repository = path.join(sources, entry.repository.split('/')[1]);
    await mkdir(repository);
    await execFileAsync('git', ['-C', repository, 'init', '-q']);
    await execFileAsync('git', ['-C', repository, 'config', 'user.email', 'publisher@example.invalid']);
    await execFileAsync('git', ['-C', repository, 'config', 'user.name', 'Publisher test']);
    await writeFile(path.join(repository, 'README.md'), `${entry.id}\n`);
    await execFileAsync('git', ['-C', repository, 'add', 'README.md']);
    await execFileAsync('git', ['-C', repository, 'commit', '-qm', 'test fixture']);
  }
  const list = path.join(root, 'specifications.yml');
  const listed = (kind) => entries
    .filter((entry) => (entry.kind ?? 'building-block') === kind)
    .map((entry) => `  - id: ${entry.id}\n    title: ${entry.id}\n    repository: ${entry.repository}\n    ref: main`);
  await writeFile(list, [['core_specifications', 'core'], ['building_blocks', 'building-block']]
    .filter(([, kind]) => listed(kind).length)
    .map(([key, kind]) => `${key}:\n${listed(kind).join('\n')}\n`)
    .join(''));
  return { root, sources, list };
}

test('the published specification list is valid', async () => {
  const list = await readFile(path.resolve(import.meta.dirname, '../publish/specifications.yml'), 'utf8');
  const entries = parseList(list);
  assert.deepEqual(entries.find(({ id }) => id === 'specification-framework')?.folder, 'specification-framework/');
  assert.deepEqual(entries.find(({ id }) => id === 'wallet')?.folder, 'bb/wallet/');
});

test('the Building Block list rejects entries that would publish ambiguously or unsafely', () => {
  const entry = (fields) => `building_blocks:\n  - ${Object.entries({ id: 'wallet', title: 'Wallet', repository: 'org/bb-wallet', ref: 'main', ...fields }).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n    ')}\n`;
  assert.deepEqual(parseList(entry({})), [{ id: 'wallet', kind: 'building-block', folder: 'bb/wallet/', title: 'Wallet', repository: 'org/bb-wallet', ref: 'main', description: '' }]);
  assert.throws(() => parseList('building_blocks: []\n'), /at least one specification/);
  assert.throws(() => parseList('building_blocks: wallet\n'), /building_blocks must be a list/);
  assert.throws(() => parseList(entry({ id: 'Wallet' })), /kebab-case/);
  assert.throws(() => parseList(entry({ repository: 'https://github.com/org/bb-wallet' })), /owner\/name/);
  assert.throws(() => parseList(entry({ ref: '--upload-pack=x' })), /branch, tag or commit/);
  assert.throws(() => parseList(entry({ ref: 'a..b' })), /branch, tag or commit/);
  const twice = `${entry({})}  - id: wallet\n    title: Again\n    repository: org/other\n    ref: main\n`;
  assert.throws(() => parseList(twice), /listed twice/);

  const core = (id) => `core_specifications:\n  - id: ${id}\n    title: Framework\n    repository: org/specification-framework\n    ref: development\n`;
  assert.deepEqual(
    parseList(`${core('specification-framework')}${entry({})}`).map(({ id, kind, folder }) => [id, kind, folder]),
    [
      ['specification-framework', 'core', 'specification-framework/'],
      ['wallet', 'building-block', 'bb/wallet/'],
    ],
  );
  assert.throws(() => parseList(core('bb')), /id bb is the folder of the Building Blocks/);
  assert.throws(() => parseList(`${core('wallet')}${entry({})}`), /building_blocks\[0\]: id wallet is listed twice/);
});

test('the landing page links each specification under the base and names the built commit', () => {
  const html = landingHtml(
    [
      { id: 'specification-framework', kind: 'core', folder: 'specification-framework/', title: 'Specification Framework', repository: 'org/specification-framework', ref: 'development', description: '' },
      { id: 'wallet', kind: 'building-block', folder: 'bb/wallet/', title: 'Wallet <2.0>', repository: 'org/bb-wallet', ref: 'feat/v2.0', description: 'Draft.', commit: 'ef465f8442070207e5f3bff4b594641f4fe9a92e' },
    ],
    { base: '/govstack-specification-site/', unofficial: true },
  );
  assert.match(html, /<h2>Core specifications<\/h2>\n<ul>\n<li>\n {2}<a class="title" href="\/govstack-specification-site\/specification-framework\/">Specification Framework<\/a>/);
  assert.match(html, /<h2>Building Blocks<\/h2>\n<ul>\n<li>\n {2}<a class="title" href="\/govstack-specification-site\/bb\/wallet\/">Wallet &lt;2\.0&gt;<\/a>/);
  assert.match(html, /href="https:\/\/github\.com\/org\/bb-wallet\/tree\/ef465f8442070207e5f3bff4b594641f4fe9a92e"/);
  assert.match(html, /<code>feat\/v2\.0 @ ef465f8<\/code>/);
  assert.match(html, /Unofficial preview/);
  assert.match(html, /content="noindex, nofollow"/);
  assert.doesNotMatch(html, /data-beta-banner/);
  const plain = landingHtml([], { base: '/', unofficial: false });
  assert.doesNotMatch(plain, /Unofficial preview/);
  assert.doesNotMatch(plain, /Beta preview/);
  const beta = landingHtml([], { base: '/', unofficial: false, beta: true });
  assert.match(beta, /<p class="banner beta" data-beta-banner><strong>Beta preview\.<\/strong>/);
  assert.doesNotMatch(beta, /Unofficial preview/);
  assert.match(beta, /content="noindex, follow"/);
  assert.doesNotMatch(plain, /<h2>/);
});

test('the landing page identifies dirty local checkouts without presenting them as clean commits', () => {
  const html = landingHtml(
    [{
      id: 'wallet',
      kind: 'building-block',
      folder: 'bb/wallet/',
      title: 'Wallet',
      repository: 'org/bb-wallet',
      ref: 'main',
      description: '',
      commit: 'ef465f8442070207e5f3bff4b594641f4fe9a92e',
      local: true,
      dirty: true,
    }],
    { base: '/', unofficial: true },
  );
  assert.match(html, /local checkout/);
  assert.match(html, /ef465f8 \+ uncommitted changes/);
  assert.doesNotMatch(html, /main @ ef465f8/);
});

test('publishing rejects a non-empty output without modifying it', async (t) => {
  const { root, sources, list } = await fixture(t);
  const output = path.join(root, 'site');
  await mkdir(output);
  await writeFile(path.join(output, 'keep.txt'), 'keep\n');
  let built = false;

  await assert.rejects(
    publish({ list, output, sources, buildEntry: async () => { built = true; } }),
    /must be new or empty/,
  );
  assert.equal(built, false);
  assert.equal(await readFile(path.join(output, 'keep.txt'), 'utf8'), 'keep\n');
  assert.deepEqual(await readdir(output), ['keep.txt']);
});

test('publishing exposes the full site only after every build and check succeeds', async (t) => {
  const entries = [
    { id: 'wallet', repository: 'org/bb-wallet' },
    { id: 'document-management', repository: 'org/bb-document-management' },
  ];
  const { root, sources, list } = await fixture(t, entries);
  const output = path.join(root, 'site');
  const staged = [];
  await writeFile(path.join(sources, 'bb-wallet', 'local-note.md'), 'not committed\n');

  await assert.rejects(
    publish({
      list,
      output,
      sources,
      buildEntry: async ({ entry, output: stagedOutput }) => {
        await assert.rejects(stat(output), { code: 'ENOENT' });
        staged.push(stagedOutput);
        await mkdir(path.join(stagedOutput, entry.folder), { recursive: true });
        await writeFile(path.join(stagedOutput, entry.folder, 'index.html'), entry.id);
        if (entry.id === 'document-management') throw new Error('HTTP check failed');
      },
    }),
    /HTTP check failed/,
  );
  await assert.rejects(stat(output), { code: 'ENOENT' });
  assert.equal(new Set(staged).size, 1);

  await mkdir(output);
  await publish({
    list,
    output,
    sources,
    buildEntry: async ({ entry, output: stagedOutput }) => {
      assert.deepEqual(await readdir(output), []);
      await mkdir(path.join(stagedOutput, entry.folder), { recursive: true });
      await writeFile(path.join(stagedOutput, entry.folder, 'index.html'), entry.id);
    },
  });
  const landing = await readFile(path.join(output, 'index.html'), 'utf8');
  assert.match(landing, /GovStack specifications/);
  assert.match(landing, /local checkout/);
  assert.match(landing, /\+ uncommitted changes/);
  assert.equal(await readFile(path.join(output, 'bb/wallet/index.html'), 'utf8'), 'wallet');
  assert.equal(await readFile(path.join(output, 'bb/document-management/index.html'), 'utf8'), 'document-management');
});

test('a core specification is published at its own folder, next to the Building Blocks', async (t) => {
  const { root, sources, list } = await fixture(t, [
    { id: 'specification-framework', repository: 'org/specification-framework', kind: 'core' },
    { id: 'wallet', repository: 'org/bb-wallet' },
  ]);
  const output = path.join(root, 'site');
  const builds = [];
  await publish({
    list,
    output,
    sources,
    buildEntry: async ({ entry, output: stagedOutput, base }) => {
      builds.push([entry.id, entry.folder, base]);
      await mkdir(path.join(stagedOutput, entry.folder), { recursive: true });
      await writeFile(path.join(stagedOutput, entry.folder, 'index.html'), entry.id);
    },
  });
  assert.deepEqual(builds, [
    ['specification-framework', 'specification-framework/', '/'],
    ['wallet', 'bb/wallet/', '/'],
  ]);
  assert.equal(await readFile(path.join(output, 'specification-framework/index.html'), 'utf8'), 'specification-framework');
  assert.equal(await readFile(path.join(output, 'bb/wallet/index.html'), 'utf8'), 'wallet');
  const landing = await readFile(path.join(output, 'index.html'), 'utf8');
  assert.match(landing, /<h2>Core specifications<\/h2>[\s\S]*href="\/specification-framework\/"[\s\S]*<h2>Building Blocks<\/h2>[\s\S]*href="\/bb\/wallet\/"/);
});

test('a beta publication builds every specification as beta and blocks crawlers at the root', async (t) => {
  const { root, sources, list } = await fixture(t);
  const output = path.join(root, 'site');
  const modes = [];
  await publish({
    list,
    output,
    sources,
    beta: true,
    buildEntry: async ({ entry, output: stagedOutput, unofficial, beta }) => {
      modes.push([entry.id, unofficial, beta]);
      await mkdir(path.join(stagedOutput, entry.folder), { recursive: true });
      await writeFile(path.join(stagedOutput, entry.folder, 'index.html'), entry.id);
    },
  });
  assert.deepEqual(modes, [['wallet', false, true]]);
  assert.equal(await readFile(path.join(output, 'robots.txt'), 'utf8'), 'User-agent: *\nDisallow: /\n');
  assert.match(await readFile(path.join(output, 'index.html'), 'utf8'), /data-beta-banner/);
  await assert.rejects(publish({ list, output: path.join(root, 'other'), sources, beta: true, unofficial: true }), /cannot be combined/);
});

test('remote publishing uses private checkout scratch and preserves existing caller checkouts', async (t) => {
  const { root, sources, list } = await fixture(t);
  const output = path.join(root, 'site');
  const checkouts = path.join(root, 'checkouts');
  const existing = path.join(checkouts, 'wallet');
  await mkdir(existing, { recursive: true });
  await writeFile(path.join(existing, 'keep.txt'), 'keep\n');
  let runCheckoutRoot;

  await publish({
    list,
    output,
    checkouts,
    checkoutEntry: async (_entry, checkoutRoot) => {
      runCheckoutRoot = checkoutRoot;
      return path.join(sources, 'bb-wallet');
    },
    buildEntry: async ({ entry, output: stagedOutput }) => {
      await mkdir(path.join(stagedOutput, entry.folder), { recursive: true });
      await writeFile(path.join(stagedOutput, entry.folder, 'index.html'), entry.id);
    },
  });

  assert.equal(path.dirname(runCheckoutRoot), checkouts);
  assert.match(path.basename(runCheckoutRoot), /^\.publish-checkouts-/);
  await assert.rejects(stat(runCheckoutRoot), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(existing, 'keep.txt'), 'utf8'), 'keep\n');
});

test('the Pages workflow builds pull requests and uploads only opted-in main runs', async () => {
  const workflow = await readFile(path.resolve(import.meta.dirname, '../.github/workflows/pages.yml'), 'utf8');
  assert.match(workflow, /^  pull_request:\s*$/m);
  assert.match(workflow, /name: Upload Pages artifact\n\s+if: github\.ref == 'refs\/heads\/main' && vars\.PUBLISH_PAGES == 'true'/);
  assert.match(workflow, /deploy:\n\s+if: github\.ref == 'refs\/heads\/main' && vars\.PUBLISH_PAGES == 'true'/);
});

test('the Pages workflow serves a custom domain from the root and builds the beta when asked', async () => {
  const workflow = await readFile(path.resolve(import.meta.dirname, '../.github/workflows/pages.yml'), 'utf8');
  assert.match(workflow, /PAGES_DOMAIN: \$\{\{ vars\.PAGES_DOMAIN \}\}/);
  assert.match(workflow, /PAGES_BETA: \$\{\{ vars\.PAGES_BETA \}\}/);
  assert.match(workflow, /if \[\[ -n "\$PAGES_DOMAIN" \|\| .*\]\]; then base=\/;/);
  assert.match(workflow, /if \[\[ "\$PAGES_BETA" == "true" \]\]; then mode=--beta; else mode=--unofficial; fi/);
});
