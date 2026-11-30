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
  const list = path.join(root, 'building-blocks.yml');
  await writeFile(list, `building_blocks:\n${entries.map((entry) => `  - id: ${entry.id}\n    title: ${entry.id}\n    repository: ${entry.repository}\n    ref: main`).join('\n')}\n`);
  return { root, sources, list };
}

test('the published Building Block list is valid', async () => {
  const list = await readFile(path.resolve(import.meta.dirname, '../publish/building-blocks.yml'), 'utf8');
  const entries = parseList(list);
  assert.ok(entries.length > 0);
  assert.ok(entries.some(({ id }) => id === 'wallet'));
});

test('the Building Block list rejects entries that would publish ambiguously or unsafely', () => {
  const entry = (fields) => `building_blocks:\n  - ${Object.entries({ id: 'wallet', title: 'Wallet', repository: 'org/bb-wallet', ref: 'main', ...fields }).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n    ')}\n`;
  assert.deepEqual(parseList(entry({})), [{ id: 'wallet', title: 'Wallet', repository: 'org/bb-wallet', ref: 'main', description: '' }]);
  assert.throws(() => parseList('building_blocks: []\n'), /non-empty list/);
  assert.throws(() => parseList(entry({ id: 'Wallet' })), /kebab-case/);
  assert.throws(() => parseList(entry({ repository: 'https://github.com/org/bb-wallet' })), /owner\/name/);
  assert.throws(() => parseList(entry({ ref: '--upload-pack=x' })), /branch, tag or commit/);
  assert.throws(() => parseList(entry({ ref: 'a..b' })), /branch, tag or commit/);
  const twice = `${entry({})}  - id: wallet\n    title: Again\n    repository: org/other\n    ref: main\n`;
  assert.throws(() => parseList(twice), /listed twice/);
});

test('the landing page links each Building Block under the base and names the built commit', () => {
  const html = landingHtml(
    [{ id: 'wallet', title: 'Wallet <2.0>', repository: 'org/bb-wallet', ref: 'feat/v2.0', description: 'Draft.', commit: 'ef465f8442070207e5f3bff4b594641f4fe9a92e' }],
    { base: '/govstack-specification-site/', unofficial: true },
  );
  assert.match(html, /href="\/govstack-specification-site\/bb\/wallet\/">Wallet &lt;2\.0&gt;<\/a>/);
  assert.match(html, /href="https:\/\/github\.com\/org\/bb-wallet\/tree\/ef465f8442070207e5f3bff4b594641f4fe9a92e"/);
  assert.match(html, /<code>feat\/v2\.0 @ ef465f8<\/code>/);
  assert.match(html, /Unofficial preview/);
  assert.match(html, /content="noindex, nofollow"/);
  assert.doesNotMatch(landingHtml([], { base: '/', unofficial: false }), /Unofficial preview/);
});

test('the landing page identifies dirty local checkouts without presenting them as clean commits', () => {
  const html = landingHtml(
    [{
      id: 'wallet',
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
        await mkdir(path.join(stagedOutput, 'bb', entry.id), { recursive: true });
        await writeFile(path.join(stagedOutput, 'bb', entry.id, 'index.html'), entry.id);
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
      await mkdir(path.join(stagedOutput, 'bb', entry.id), { recursive: true });
      await writeFile(path.join(stagedOutput, 'bb', entry.id, 'index.html'), entry.id);
    },
  });
  const landing = await readFile(path.join(output, 'index.html'), 'utf8');
  assert.match(landing, /GovStack specifications/);
  assert.match(landing, /local checkout/);
  assert.match(landing, /\+ uncommitted changes/);
  assert.equal(await readFile(path.join(output, 'bb/wallet/index.html'), 'utf8'), 'wallet');
  assert.equal(await readFile(path.join(output, 'bb/document-management/index.html'), 'utf8'), 'document-management');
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
      await mkdir(path.join(stagedOutput, 'bb', entry.id), { recursive: true });
      await writeFile(path.join(stagedOutput, 'bb', entry.id, 'index.html'), entry.id);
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
