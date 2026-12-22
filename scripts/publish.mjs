// Builds every specification in publish/specifications.yml into one static site:
//
//   <output>/index.html          landing page listing the specifications
//   <output>/<id>/               one site per core specification, such as the Specification Framework
//   <output>/bb/<id>/            one site per Building Block
//
// Each specification is built and checked by scripts/site.mjs with the base of its
// own folder, so its pages and assets resolve only inside it.
// The same command runs locally and in .github/workflows/pages.yml.

import { execFile, spawn } from 'node:child_process';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

import YAML from 'yaml';

import { profiles } from './publication.mjs';

const execFileAsync = promisify(execFile);
const rendererRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_LIST = path.join(rendererRoot, 'publish/specifications.yml');
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const REF = /^[A-Za-z0-9._/-]+$/;

// The two lists of specifications.yml, in the order they are published and listed.
// Core specifications are served at <id>/, Building Blocks under bb/<id>/.
const KINDS = [
  { key: 'core_specifications', kind: 'core', folder: (id) => `${id}/` },
  { key: 'building_blocks', kind: 'building-block', folder: (id) => `bb/${id}/` },
];

export function parseList(text, name = 'specifications.yml') {
  const data = YAML.parse(text) ?? {};
  const seen = new Set();
  const all = [];
  for (const { key, kind, folder } of KINDS) {
    const entries = data[key] ?? [];
    if (!Array.isArray(entries)) throw new Error(`${name}: ${key} must be a list`);
    entries.forEach((entry, index) => {
      const where = `${name}: ${key}[${index}]`;
      if (!entry || typeof entry !== 'object') throw new Error(`${where} must be a mapping`);
      const { id, title, repository, ref, description = '', profile } = entry;
      if (typeof id !== 'string' || !ID.test(id)) throw new Error(`${where}: id must be lowercase kebab-case`);
      if (kind === 'core' && id === 'bb') throw new Error(`${where}: id bb is the folder of the Building Blocks`);
      if (seen.has(id)) throw new Error(`${where}: id ${id} is listed twice`);
      seen.add(id);
      if (typeof title !== 'string' || !title.trim()) throw new Error(`${where}: title is required`);
      if (typeof repository !== 'string' || !REPOSITORY.test(repository)) throw new Error(`${where}: repository must be owner/name`);
      if (typeof ref !== 'string' || !REF.test(ref) || ref.startsWith('-') || ref.includes('..')) {
        throw new Error(`${where}: ref must be a branch, tag or commit`);
      }
      if (typeof description !== 'string') throw new Error(`${where}: description must be text`);
      if (profile !== undefined && (typeof profile !== 'string' || !Object.hasOwn(profiles, profile))) {
        throw new Error(`${where}: profile must be one of ${Object.keys(profiles).join(', ')}`);
      }
      all.push({
        id,
        kind,
        folder: folder(id),
        title: title.trim(),
        repository,
        ref,
        description: description.trim(),
        ...(profile === undefined ? {} : { profile }),
      });
    });
  }
  if (!all.length) throw new Error(`${name}: list at least one specification under ${KINDS.map(({ key }) => key).join(' or ')}`);
  return all;
}

function normalizeBase(base) {
  if (typeof base !== 'string' || !base.startsWith('/')) throw new Error(`--base must start with /, received ${JSON.stringify(base)}`);
  return `${base.replace(/\/+$/, '')}/`;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} ${args[0] ?? ''} exited with ${signal || code}`));
    });
  });
}

// Fetches one commit of the source without credentials, hooks or history.
async function checkout(entry, checkouts) {
  const directory = path.join(checkouts, entry.id);
  await mkdir(directory);
  const git = (...args) => execFileAsync('git', ['-C', directory, ...args]);
  await git('init', '-q');
  await git('remote', 'add', 'origin', `https://github.com/${entry.repository}.git`);
  await git('-c', 'protocol.version=2', 'fetch', '-q', '--depth', '1', '--no-tags', 'origin', entry.ref);
  await git('-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD');
  return directory;
}

async function localSource(entry, sources) {
  const directory = path.join(sources, entry.repository.split('/')[1]);
  try {
    if ((await stat(directory)).isDirectory()) return directory;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  throw new Error(`${entry.id}: no local checkout at ${directory}`);
}

function htmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const SECTIONS = [
  { kind: 'core', heading: 'Core specifications' },
  { kind: 'building-block', heading: 'Building Blocks' },
];

export function landingHtml(entries, { base, unofficial, beta = false }) {
  const item = (entry) => {
    const source = `https://github.com/${entry.repository}/tree/${entry.commit ?? entry.ref}`;
    const built = entry.local
      ? `${entry.commit.slice(0, 7)}${entry.dirty ? ' + uncommitted changes' : ''}`
      : entry.commit ? `${entry.ref} @ ${entry.commit.slice(0, 7)}` : entry.ref;
    const sourceKind = entry.local ? 'Built from local checkout of' : 'Built from';
    return `<li>
  <a class="title" href="${htmlEscape(`${base}${entry.folder}`)}">${htmlEscape(entry.title)}</a>
  ${entry.description ? `<p>${htmlEscape(entry.description)}</p>` : ''}
  <p class="source">${sourceKind} <a href="${htmlEscape(source)}">${htmlEscape(entry.repository)}</a> <code>${htmlEscape(built)}</code></p>
</li>`;
  };
  const sections = SECTIONS
    .map(({ kind, heading }) => ({ heading, items: entries.filter((entry) => entry.kind === kind) }))
    .filter(({ items }) => items.length)
    .map(({ heading, items }) => `<h2>${htmlEscape(heading)}</h2>
<ul>
${items.map(item).join('\n')}
</ul>`)
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${unofficial ? 'noindex, nofollow' : 'noindex, follow'}">
<title>GovStack specifications</title>
<link rel="icon" href="${htmlEscape(`${base}favicon.svg`)}" type="image/svg+xml">
<style>
  :root { --navy: #0a0050; --blue: #0539e3; --gray: #e9e9e9; --text: #1c1d20; --muted: #5b5e66; --bg: #ffffff; --surface: #f6f6f7; --warn: #fff6d1; --warn-border: #fec800; }
  @media (prefers-color-scheme: dark) { :root { --navy: #c9c4ff; --blue: #9bb7ff; --gray: #33343a; --text: #e8e8ea; --muted: #a4a6ad; --bg: #16171a; --surface: #1f2024; --warn: #3a3000; --warn-border: #fec800; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 46rem; margin: 0 auto; padding: 2.5rem 1rem 4rem; }
  h1 { margin: 0 0 0.5rem; color: var(--navy); font-size: 2.25rem; line-height: 1.2; }
  h2 { margin: 2rem 0 0.75rem; color: var(--navy); font-size: 1.25rem; line-height: 1.3; }
  .lead { margin: 0 0 2rem; color: var(--muted); }
  .banner { margin: 0 0 2rem; padding: 0.75rem 1rem; border: 1px solid var(--warn-border); border-radius: 0.45rem; background: var(--warn); font-size: 0.875rem; }
  .banner.beta { border-color: var(--blue); border-inline-start-width: 4px; background: var(--surface); }
  ul { display: grid; gap: 1rem; margin: 0; padding: 0; list-style: none; }
  li { padding: 1rem 1.1rem; border: 1px solid var(--gray); border-inline-start: 3px solid var(--blue); border-radius: 0.45rem; background: var(--surface); }
  li p { margin: 0.3rem 0 0; }
  a { color: var(--blue); text-underline-offset: 0.16em; }
  .title { font-size: 1.25rem; font-weight: 650; }
  .source { color: var(--muted); font-size: 0.8125rem; overflow-wrap: anywhere; }
  code { font: 0.8125rem/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
</style>
</head>
<body>
<main>
${unofficial ? '<p class="banner"><strong>Unofficial preview.</strong> These pages are built outside the GovStack publication process. The official specifications are at <a href="https://specs.govstack.global/">specs.govstack.global</a>.</p>' : ''}
${beta ? '<p class="banner beta" data-beta-banner><strong>Beta preview.</strong> This is the GovStack beta of the new specification site. Pages are built from the specification repositories and may change before release. The published specifications are at <a href="https://specs.govstack.global/">specs.govstack.global</a>.</p>' : ''}
<h1>GovStack specifications</h1>
<p class="lead">GovStack specifications rendered from their source repositories.</p>
${sections}
</main>
</body>
</html>
`;
}

async function outputState(outputRoot) {
  try {
    const details = await lstat(outputRoot);
    if (!details.isDirectory()) throw new Error(`${outputRoot} must be a directory`);
    if ((await readdir(outputRoot)).length) throw new Error(`${outputRoot} must be new or empty`);
    return 'empty';
  } catch (error) {
    if (error.code === 'ENOENT') return 'missing';
    throw error;
  }
}

/** The arguments of scripts/site.mjs for one entry of the list. */
export function siteArguments({ entry, source, output, base, unofficial, beta }) {
  return [
    '--profile', entry.profile ?? 'framework',
    '--source', source,
    '--base', `${base}${entry.folder}`,
    '--output', path.join(output, entry.folder),
    ...(unofficial ? ['--unofficial'] : []),
    ...(beta ? ['--beta'] : []),
  ];
}

async function buildSpecification({ source, ...settings }) {
  const site = path.join(rendererRoot, 'scripts/site.mjs');
  const options = siteArguments({ ...settings, source: await realpath(source) });
  await run(process.execPath, [site, 'build', ...options], { cwd: rendererRoot });
  await run(process.execPath, [site, 'test-served', ...options], { cwd: rendererRoot });
}

export async function publish({
  list = DEFAULT_LIST,
  output,
  base = '/',
  unofficial = false,
  beta = false,
  sources,
  checkouts,
  buildEntry = buildSpecification,
  checkoutEntry = checkout,
}) {
  if (!output) throw new Error('--output is required');
  if (unofficial && beta) throw new Error('--unofficial and --beta cannot be combined');
  const siteBase = normalizeBase(base);
  const entries = parseList(await readFile(list, 'utf8'), path.relative(rendererRoot, list) || list);
  const outputRoot = path.resolve(output);
  const initialOutputState = await outputState(outputRoot);
  const outputParent = path.dirname(outputRoot);
  await mkdir(outputParent, { recursive: true });
  const staging = await mkdtemp(path.join(outputParent, `.${path.basename(outputRoot)}.publish-`));
  let checkoutRun;
  let published = false;
  try {
    if (!sources) {
      const checkoutRoot = path.resolve(checkouts ?? path.join(rendererRoot, '.generated/publish-sources'));
      await mkdir(checkoutRoot, { recursive: true });
      checkoutRun = await mkdtemp(path.join(checkoutRoot, '.publish-checkouts-'));
    }
    for (const entry of entries) {
      console.log(`\n== ${entry.title}: ${entry.repository} @ ${entry.ref}`);
      const source = sources
        ? await localSource(entry, path.resolve(sources))
        : await checkoutEntry(entry, checkoutRun);
      entry.commit = (await execFileAsync('git', ['-C', source, 'rev-parse', 'HEAD'])).stdout.trim();
      entry.local = Boolean(sources);
      if (entry.local) {
        entry.dirty = Boolean((await execFileAsync(
          'git',
          ['-C', source, 'status', '--porcelain=v1', '--untracked-files=normal'],
        )).stdout.trim());
      }
      await buildEntry({ entry, source, output: staging, base: siteBase, unofficial, beta });
    }
    await writeFile(path.join(staging, 'index.html'), landingHtml(entries, { base: siteBase, unofficial, beta }));
    await copyFile(path.join(rendererRoot, 'public/favicon.svg'), path.join(staging, 'favicon.svg'));
    if (unofficial || beta) await writeFile(path.join(staging, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

    const finalOutputState = await outputState(outputRoot);
    if (finalOutputState !== initialOutputState) {
      throw new Error(`${outputRoot} changed while the site was being built`);
    }
    if (finalOutputState === 'empty') await rmdir(outputRoot);
    await rename(staging, outputRoot);
    published = true;
  } finally {
    if (!published) await rm(staging, { recursive: true, force: true });
    if (checkoutRun) await rm(checkoutRun, { recursive: true, force: true });
  }
  console.log(`\nPublished ${entries.length} specifications to ${outputRoot}`);
  return entries;
}

export async function main(args = process.argv.slice(2)) {
  const { values } = parseArgs({
    args,
    options: {
      list: { type: 'string' },
      output: { type: 'string' },
      base: { type: 'string' },
      unofficial: { type: 'boolean' },
      beta: { type: 'boolean' },
      sources: { type: 'string' },
      checkouts: { type: 'string' },
    },
  });
  await publish({
    list: values.list ? path.resolve(values.list) : DEFAULT_LIST,
    output: values.output,
    base: values.base ?? '/',
    unofficial: values.unofficial ?? false,
    beta: values.beta ?? false,
    sources: values.sources,
    checkouts: values.checkouts,
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
