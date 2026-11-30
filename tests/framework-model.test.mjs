import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkOptions,
  verificationOf,
  yamlPage,
} from '../adapters/framework-model.mjs';

test('references pages render grouped citation lists and retain flat reference lists', () => {
  const grouped = yamlPage('introduction/references.yml', `references:
  records_management:
    - ISO 15489-1:2016, Information and documentation
    - MoReq2010, Modular Requirements for Records Systems
  interfaces:
    - IETF RFC 4918, HTTP Extensions for WebDAV
`);
  assert.equal(grouped.title, 'References');
  assert.equal(grouped.markdown, `## Records management

- ISO 15489-1:2016, Information and documentation
- MoReq2010, Modular Requirements for Records Systems

## Interfaces

- IETF RFC 4918, HTTP Extensions for WebDAV
`);

  const flat = yamlPage('introduction/references.yml', `references:
  - title: Example Standard
    url: https://example.invalid/standard
    date: 2026
    abstract: An example reference.
`);
  assert.equal(flat.markdown, `- [Example Standard](<https://example.invalid/standard>) (2026)

  An example reference.
`);
});

test('option checks warn when select.max exceeds the declared option count', () => {
  const warnings = [];
  checkOptions({
    sourceName: 'functionalities/example.md',
    frontmatter: {
      requirements: [{
        id: '1',
        select: { min: 1, max: 3 },
        options: [
          { id: '1.1', key: 'first', level: 'OPTION' },
          { id: '1.2', key: 'second', level: 'OPTION' },
        ],
      }],
    },
  }, undefined, warnings);

  assert.ok(warnings.some((warning) => /select\.max.*number of options/.test(warning)));
});

test('option checks warn when extension-backed options also declare local verification', () => {
  const warnings = [];
  checkOptions({
    sourceName: 'functionalities/example.md',
    frontmatter: {
      requirements: [{
        id: '1',
        select: { min: 1 },
        options: [
          {
            id: '1.1',
            level: 'OPTION',
            extension: 'audit-extension',
            interaction: 'SERVICE_API',
            api_operation_id: 'auditRecord',
            test: 'tests/audit.feature',
          },
          { id: '1.2', key: 'local', level: 'OPTION' },
        ],
      }],
    },
  }, undefined, warnings);

  for (const field of ['interaction', 'api_operation_id', 'test']) {
    assert.ok(
      warnings.some((warning) => warning.includes('extension-backed option') && warning.includes(field)),
      `expected a warning for ${field}: ${warnings.join('\n')}`,
    );
  }
});

test('legacy observability is opt-in for the whole specification', () => {
  const requirement = { observability: 'AUDITABLE' };

  assert.deepEqual(
    verificationOf(requirement, { isVariationPoint: false, isExtensionOption: false }),
    { method: 'unclassified', label: 'Unclassified' },
  );
  assert.deepEqual(
    verificationOf(requirement, {
      isVariationPoint: false,
      isExtensionOption: false,
      legacyObservability: true,
    }),
    { method: 'legacy', label: undefined },
  );
  assert.deepEqual(
    verificationOf(requirement, {
      isVariationPoint: true,
      isExtensionOption: false,
      legacyObservability: true,
    }),
    { method: 'counted', label: 'Counts the options that pass' },
  );
  assert.deepEqual(
    verificationOf(requirement, {
      isVariationPoint: false,
      isExtensionOption: true,
      legacyObservability: true,
    }),
    { method: 'extension', label: "By the extension's tests" },
  );
});
