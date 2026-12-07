import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';

import { generateSite } from '../adapters/framework.mjs';
import { parseToc } from '../adapters/framework-model.mjs';

const execFileAsync = promisify(execFile);

const TOC = `toc:
  introduction:
    - purpose.md
    - terminology.yml
  modules:
    - core:
        - introduction.md
        - functionalities/functionality-a.md
    - extensions/extension-x:
        - introduction.md
        - functionalities/functionality-x.md
    - extensions/extension-y:
        - introduction.md
        - functionalities/functionality-y.md
`;

// The abstract Building Block of the Specification Framework's
// resources/abstract_example.md, in the layout of its chapter Structure of
// Specifications: modules/core/ and modules/extensions/<id>/.
async function fixture({ toc = TOC, files = {} } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modules-'));
  const sourceRoot = path.join(root, 'source');
  const siteRoot = path.join(root, 'site');
  const sources = {
    'toc.yml': toc,
    'metadata.yml': `name: Example Building Block
abstract: An abstract Building Block.
capabilities:
  - id: capability-a
    title: Capability A
    description: Does A.
  - id: capability-b
    title: Capability B
    description: Does B.
  - id: capability-c
    title: Capability C
    description: Nothing realises it.
versions:
  - version: 2.0.0-draft
    latest: true
`,
    'authors.yml': 'authors:\n  - name: Example Author\n    roles: [Author]\n',
    'README.md': '# Example\n\nAn example.\n',
    'introduction/purpose.md': '# Purpose\n\nWhy.\n',
    'introduction/terminology.yml': `terms:
  - term: core
    definition: what every conformant software solution meets
    urn:
    source: govstack:spec
`,
    'modules/core/introduction.md': `---
title: Core
description: What every conformant software solution does.
---

[Functionality A](functionalities/functionality-a.md)
`,
    'modules/core/functionalities/functionality-a.md': `---
title: Functionality A
description: Does A.
realises: [capability-a, capability-b]
conformance: CORE
requirements:
  - id: '1'
    status: PUBLISHED
    level: REQUIRED
    interaction: FILE
    applies_when: [extension-y]
    statement: The solution keeps a record when Extension Y is claimed.
---
`,
    'modules/extensions/extension-x/introduction.md': `---
id: extension-x
status: PUBLISHED
title: Extension X
description: Adds X.
requires: []
---

[Functionality X](functionalities/functionality-x.md)
`,
    'modules/extensions/extension-x/functionalities/functionality-x.md': `---
title: Functionality X
description: Does X.
realises: [capability-b]
conformance: EXTENSION
extension: extension-x
requirements:
  - id: '2'
    status: PUBLISHED
    level: REQUIRED
    interaction: PROTOCOL
    statement: The solution speaks protocol X.
---
`,
    'modules/extensions/extension-y/introduction.md': `---
id: extension-y
title: Extension Y
description: Adds Y.
requires: [extension-x]
role: Role B, towards Role Q
---

[Functionality Y](functionalities/functionality-y.md)
`,
    'modules/extensions/extension-y/functionalities/functionality-y.md': `---
title: Functionality Y
description: Does Y.
realises: [capability-b]
conformance: EXTENSION
extension: extension-y
requirements:
  - id: '3'
    status: DRAFT
    level: REQUIRED
    interaction: PROTOCOL
    statement: The solution does Y.
---
`,
    ...files,
  };
  for (const [relative, contents] of Object.entries(sources)) {
    if (contents === null) continue;
    const target = path.join(sourceRoot, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
  await execFileAsync('git', ['init', '-q', root]);
  await execFileAsync('git', ['-C', root, 'add', 'source']);
  await execFileAsync('git', ['-C', root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture']);
  return { sourceRoot, siteRoot };
}

const page = (siteRoot, route) => readFile(path.join(siteRoot, 'src/content/docs', `${route}.md`), 'utf8');

test('toc modules list the core first, then extensions/<id>', () => {
  const model = parseToc({
    modules: [{ core: ['introduction.md', 'functionalities/a.md'] }, { 'extensions/records-management': ['introduction.md'] }],
  });
  assert.equal(model.moduleSection, 'modules');
  assert.deepEqual(
    model.profiles.map(({ id, type, directory, introduction }) => [id, type, directory, introduction]),
    [
      ['core', 'CORE', 'modules/core', 'modules/core/introduction.md'],
      ['records-management', 'EXTENSION', 'modules/extensions/records-management', 'modules/extensions/records-management/introduction.md'],
    ],
  );
  assert.throws(() => parseToc({ modules: [{ 'extensions/x': ['introduction.md'] }, { core: ['introduction.md'] }] }), /lists the core first/);
  assert.throws(() => parseToc({ modules: [{ 'extensions/x': ['introduction.md'] }] }), /lists the core first/);
  assert.throws(() => parseToc({ modules: [{ extras: ['introduction.md'] }] }), /lists core and extensions\/<id>, not extras/);
  assert.throws(() => parseToc({ modules: [{ core: ['introduction.md'] }, { 'extensions/Records': ['introduction.md'] }] }), /kebab-case/);
  assert.throws(() => parseToc({ modules: ['loose.md'] }), /one subsection per module folder/);
  assert.throws(() => parseToc({ modules: [{ core: ['introduction.md'] }], 'conformance-profiles': [] }), /modules only/);
});

test('the core and extensions get their own pages, navigation, status and home table', async () => {
  const { sourceRoot, siteRoot } = await fixture();
  const manifest = await generateSite({ sourceRoot, siteRoot, base: '/docs/' });

  assert.deepEqual(
    manifest.profiles.map(({ id, type, status, route, requires }) => [id, type, status, route, requires]),
    [
      ['core', 'CORE', undefined, 'modules/core', []],
      ['extension-x', 'EXTENSION', 'PUBLISHED', 'modules/extensions/extension-x', []],
      ['extension-y', 'EXTENSION', 'DRAFT', 'modules/extensions/extension-y', ['extension-x']],
    ],
  );
  const section = manifest.sidebar.find(({ label }) => label === 'Modules');
  assert.deepEqual(section.items[0], {
    label: 'Core',
    badge: { text: 'Core', variant: 'note' },
    items: [
      { label: 'Introduction', slug: 'modules/core' },
      { label: 'Functionality A', slug: 'modules/core/functionalities/functionality-a' },
    ],
  });
  assert.deepEqual(section.items[1].badge, { text: 'Extension', variant: 'default' });
  assert.deepEqual(section.items[2].badge, { text: 'Extension · Draft', variant: 'default' });
  assert.deepEqual(section.items.at(-1), { label: 'Options and conditions', slug: 'modules/options-and-conditions' });

  const core = await page(siteRoot, 'modules/core');
  assert.doesNotMatch(core, /<dt>Id<\/dt>/);
  assert.doesNotMatch(core, /<dt>Status<\/dt>/);
  const extensionY = await page(siteRoot, 'modules/extensions/extension-y');
  assert.match(extensionY, /<dt>Id<\/dt><dd><code>extension-y<\/code><\/dd>/);
  assert.match(extensionY, /<dt>Status<\/dt><dd><code>DRAFT<\/code><\/dd>/);
  assert.match(extensionY, /<dt>Claims<\/dt><dd>Not yet: only a published extension can be claimed<\/dd>/);
  assert.match(extensionY, /<dt>Builds on<\/dt><dd><a href="\/docs\/modules\/core\/">Core<\/a>, <a href="\/docs\/modules\/extensions\/extension-x\/">Extension X<\/a><\/dd>/);
  assert.match(extensionY, /<dt>Role<\/dt><dd>Role B, towards Role Q<\/dd>/);

  const functionality = await page(siteRoot, 'modules/core/functionalities/functionality-a');
  assert.match(functionality, /<dt>Module<\/dt><dd><a href="\/docs\/modules\/core\/">Core<\/a> \(core\)<\/dd>/);
  assert.match(functionality, /<dt>Capabilities<\/dt><dd><a href="\/docs\/#capability-capability-a">Capability A<\/a>, <a href="\/docs\/#capability-capability-b">Capability B<\/a><\/dd>/);
  assert.match(functionality, /href="\/docs\/modules\/options-and-conditions\/#extension-y"/);

  const home = await page(siteRoot, 'index');
  assert.match(home, /## Modules/);
  assert.match(home, /\| \[Core\]\(\/docs\/modules\/core\/\) \| {2}\| Core \| {2}\| {2}\| What every conformant software solution does\. \|/);
  assert.match(home, /\| \[Extension Y\]\(\/docs\/modules\/extensions\/extension-y\/\) \| `extension-y` \| Extension \| Draft \| `extension-x` \| Adds Y\. \|/);
  assert.match(home, /<a id="capability-capability-b"><\/a>\n\n### Capability B/);
  assert.match(home, /Realised by <a href="\/docs\/modules\/core\/functionalities\/functionality-a\/">Functionality A<\/a> \(core\), <a href="\/docs\/modules\/extensions\/extension-x\/functionalities\/functionality-x\/">Functionality X<\/a> \(Extension X\)/);

  const terminology = await page(siteRoot, 'introduction/terminology');
  assert.match(terminology, /^## core$/m);

  assert.ok(manifest.warnings.includes('metadata.yml: capability capability-c is realised by no functionality'));
  assert.equal(manifest.warnings.some((warning) => /conformance|is replaced by|type is ignored|status must be/.test(warning)), false, manifest.warnings.join('\n'));
});

test('module declarations and functionality fields that disagree with the folders are reported', async () => {
  const { sourceRoot, siteRoot } = await fixture({
    files: {
      'modules/core/introduction.md': '---\ntitle: Core\ntype: CORE\nstatus: DRAFT\n---\n\n[A](functionalities/functionality-a.md)\n',
      'modules/extensions/extension-x/introduction.md': '---\nid: extension-z\nstatus: PUBLISHED\ntitle: X\ndescription: Adds X.\nrequires: [extension-y]\n---\n\n[X](functionalities/functionality-x.md)\n',
      'modules/extensions/extension-y/introduction.md': '---\nid: extension-y\nstatus: FINAL\ntitle: Y\n---\n\n[Y](functionalities/functionality-y.md)\n',
      'modules/core/functionalities/functionality-a.md': '---\ntitle: A\ndescription: Does A.\nconformance: EXTENSION\nextension: extension-x\nrequirements:\n  - id: \'1\'\n    level: REQUIRED\n    interaction: FILE\n    statement: A.\n---\n',
      'modules/extensions/extension-y/functionalities/functionality-y.md': '---\ntitle: Y\ndescription: Does Y.\nrealises: [capability-b]\nconformance: EXTENSION\nrequirements:\n  - id: \'3\'\n    level: REQUIRED\n    interaction: FILE\n    statement: Y.\n---\n',
    },
  });
  const manifest = await generateSite({ sourceRoot, siteRoot, base: '/' });
  for (const expected of [
    'modules/core/introduction.md: type is ignored; the folder of a module says whether it is the core or an extension',
    'modules/core/introduction.md: the core is not declared; status is ignored',
    "modules/extensions/extension-x/introduction.md: id extension-z must be the name of the extension's folder, extension-x; the folder name is used",
    'modules/extensions/extension-y/introduction.md: status must be one of DRAFT, WITHDRAWN, CANDIDATE, ACCEPTED, PUBLISHED, DEPRECATED, found FINAL',
    'modules/extensions/extension-x/introduction.md: a PUBLISHED extension requires only PUBLISHED extensions, but extension-y is FINAL',
    'modules/core/functionalities/functionality-a.md: conformance is EXTENSION, but the file sits in modules/core/; the two must agree',
    'modules/core/functionalities/functionality-a.md: realises no capability; every functionality realises at least one',
    'modules/extensions/extension-y/functionalities/functionality-y.md: extension must be extension-y, the folder the file sits in',
  ]) {
    assert.ok(manifest.warnings.includes(expected), `missing warning: ${expected}\n${manifest.warnings.join('\n')}`);
  }
});

test('module rules that navigation and links depend on fail generation', async () => {
  const cases = [
    [{ 'modules/extensions/extension-y/introduction.md': '---\nid: extension-y\ntitle: Y\nrequires: [missing]\n---\n' }, /requires missing, which is not an extension in toc\.yml/],
    [{ 'modules/extensions/extension-x/introduction.md': '---\nid: extension-x\ntitle: X\nrequires: [extension-y]\n---\n' }, /extensions require each other in a cycle: extension-x → extension-y → extension-x/],
    [{ 'modules/core/introduction.md': '---\ntitle: Core\nrequires: [extension-x]\n---\n' }, /the core never depends on an extension/],
  ];
  for (const [files, error] of cases) {
    const { sourceRoot, siteRoot } = await fixture({ files });
    await assert.rejects(generateSite({ sourceRoot, siteRoot, base: '/' }), error);
  }
});
