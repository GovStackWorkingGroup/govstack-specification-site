import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parser } from '../adapters/framework.mjs';
import {
  GROUPS,
  INVOLVED_CHAPTER,
  OFFER_CHAPTER,
  REGISTER,
  SERVE_CHAPTER,
  STORY,
  WHY_CHAPTER,
  checkOfferChapter,
  groupsModel,
  identifierElements,
  joinModel,
  kindOf,
  loadIndex,
  loadRegister,
  readTags,
  storySteps,
  visionAndMission,
} from '../adapters/purpose-model.mjs';

const example = fileURLToPath(new URL('../examples/purpose/', import.meta.url));
const INDEX = 'resources/mock_index.yml';

// Read the example, with some files changed by a function from old to new text.
const reader = (changes = {}) => async (name) => {
  const text = await readFile(path.join(example, name), 'utf8');
  if (!changes[name]) return Buffer.from(text);
  const changed = changes[name](text);
  assert.notEqual(changed, text, `the change to ${name} must apply`);
  return Buffer.from(changed);
};
const swap = (from, to) => (text) => text.replace(from, to);

async function model(changes) {
  const read = reader(changes);
  const index = await loadIndex(read);
  return { read, index, ...joinModel(await loadRegister(read), index) };
}

async function offerWarnings(changes) {
  const { read, index, values, offerings } = await model(changes);
  const source = (await read(OFFER_CHAPTER)).toString();
  return checkOfferChapter({ source, tree: parser.parse(source), tags: readTags(source, OFFER_CHAPTER), index, values, offerings });
}

test('joins value propositions with offerings, directly and through publications', async () => {
  const { values, offerings } = await model();
  assert.deepEqual(values.map(({ id, status, offering_ids }) => [id, status, offering_ids]), [
    ['shared-shelf-plan', 'active', ['plans', 'travelling-library']],
    ['shelves-that-fit', 'active', ['plans']],
    ['friendly-visits', 'draft', ['travelling-library']],
  ]);
  // In the order of the register, with the whole identifier, <name> and fragment included.
  assert.deepEqual(values[1].delivered_by, [
    { urn: 'govstack:spec:bb:<name>#measures', name: 'Shelf measures' },
    { urn: 'govstack:spec', name: 'Shelf Framework' },
  ]);
  assert.deepEqual(offerings.map(({ id, values: urns, publications }) => [id, urns, publications.map((item) => [item.name, item.values])]), [
    ['plans', ['govstack:value:shared-shelf-plan', 'govstack:value:shelves-that-fit'], [
      ['Shelf Framework', ['shared-shelf-plan', 'shelves-that-fit']],
      ['Shelf measures', ['shelves-that-fit']],
      ['Catalogue guide', []], // only a retired entry lists it
    ]],
    ['travelling-library', ['govstack:value:shared-shelf-plan', 'govstack:value:friendly-visits'], []],
  ]);
});

test('takes the kind of an entry from its identifier', () => {
  assert.deepEqual(
    ['govstack:offering:marketplace', 'govstack:guide:security', 'govstack:ra:architecture#terms', 'govstack:spec:bb:<name>#api', 'govstack:spec:cfr#rules', 'govstack:spec'].map(kindOf),
    ['Offering', 'Guide', 'Reference architecture', 'Building Block specifications', 'Specification', 'Specification'],
  );
  assert.throws(() => kindOf('govstack:team:x'), /govstack:team:x: no kind/);
});

for (const [name, file, change, message] of [
  ['a delivering identifier that the index lacks', REGISTER, swap('- govstack:spec\n', '- govstack:spec:cfr\n'), /value_propositions\.yml: govstack:value:shared-shelf-plan is delivered by govstack:spec:cfr, which the index does not list/],
  ['an identifier that differs only after #', REGISTER, swap('<name>#measures', '<name>#sizes'), /govstack:value:shelves-that-fit is delivered by govstack:spec:bb:<name>#sizes/],
  ['an identifier whose <name> is filled in', REGISTER, swap('<name>#measures', 'oak#measures'), /is delivered by govstack:spec:bb:oak#measures/],
  ['a repeated identifier in the index', INDEX, swap('govstack:guide:catalogue', 'govstack:spec'), /mock_index\.yml: govstack:spec is listed twice/],
  ['a repeated identifier in the register', REGISTER, swap('govstack:value:friendly-visits', 'govstack:value:shelves-that-fit'), /value_propositions\.yml: govstack:value:shelves-that-fit is listed twice/],
  ['a publication that belongs to a publication', INDEX, swap('offering: govstack:offering:plans', 'offering: govstack:guide:catalogue'), /mock_index\.yml: govstack:spec belongs to govstack:guide:catalogue, which is not an offering/],
  ['a publication that belongs to nothing', INDEX, swap('offering: govstack:offering:plans', 'offering: govstack:offering:shops'), /govstack:spec belongs to govstack:offering:shops/],
  ['an index entry without a web address', INDEX, swap('https://example.invalid/shelf-framework', 'javascript:alert(1)'), /govstack:spec must have a web address or #/],
  ['an unknown group', REGISTER, swap('[deciders, implementers]', '[deciders, users]'), /govstack:value:shared-shelf-plan names the unknown group users/],
  ['an unknown status', REGISTER, swap('status: draft', 'status: planned'), /govstack:value:friendly-visits has the unknown status planned/],
  ['an entry without urn', REGISTER, swap('- urn: govstack:value:shared-shelf-plan\n    label', '- label'), /value_propositions\.yml: value_propositions\[0\] has no urn/],
  ...['label', 'statement', 'beneficiaries', 'offerings', 'status'].map((field) => [
    `an entry without ${field}`, REGISTER, swap(`${field}:`, `x-${field}:`), new RegExp(`value_propositions\\.yml: govstack:value:shared-shelf-plan has no ${field}`),
  ]),
  ['an empty list of offerings', REGISTER, swap(/offerings:\n {6}- govstack:offering:travelling-library\n {4}status: draft/, 'offerings: []\n    status: draft'), /govstack:value:friendly-visits has no offerings/],
]) {
  test(`fails for ${name}`, async () => {
    await assert.rejects(model({ [file]: change }), message);
  });
}

test('the example chapter agrees with the register and the index', async () => {
  assert.deepEqual(await offerWarnings(), []);
});

for (const [name, change, expected] of [
  ['statement', swap('they all use one drawing.\n\n<a', 'they agree.\n\n<a'), [/statement of govstack:value:shared-shelf-plan is "[^"]*they agree\."/]],
  ['label', swap('#### Shelves that fit', '#### Fitting shelves'), [/govstack:value:shelves-that-fit is called "Fitting shelves"/]],
  ['promise', swap('towns learn from each other', 'towns meet'), [/promise of govstack:offering:travelling-library is "[^"]*towns meet\."/]],
  ['name of an identifier', swap('#measures">Shelf measures', '#measures">Sizes'), [/govstack:spec:bb:<name>#measures is called "Sizes", and "Shelf measures" in the index/]],
  ['publication the table lacks', swap(/, <span data-urn="govstack:spec:bb[^|]*\|/, ' |'), [/table does not link govstack:spec:bb:<name>#measures to govstack:value:shelves-that-fit/]],
  ['publication only the table has', swap('Shelf Framework</span> | [Shared shelf plan]', 'Shelf Framework</span>, <span data-urn="govstack:guide:catalogue">Catalogue guide</span> | [Shared shelf plan]'), [/table links govstack:guide:catalogue to govstack:value:shared-shelf-plan/]],
]) {
  test(`warns when the chapter differs in a ${name}`, async () => {
    const warnings = await offerWarnings({ [OFFER_CHAPTER]: change });
    assert.equal(warnings.length, expected.length, warnings.join('\n'));
    expected.forEach((pattern, at) => assert.match(warnings[at], pattern));
    for (const warning of warnings) assert.match(warning, /^chapters\/what_we_offer\.md: /);
  });
}

test('a chapter without the sections only warns', async () => {
  const warnings = await offerWarnings({ [OFFER_CHAPTER]: (text) => text.slice(0, text.indexOf('## Value proposition of plans')) });
  for (const urn of ['govstack:value:shared-shelf-plan', 'govstack:value:shelves-that-fit', 'govstack:value:friendly-visits', 'govstack:offering:plans', 'govstack:offering:travelling-library']) {
    assert.ok(warnings.some((warning) => warning.includes(`of ${urn} is missing`)), urn);
  }
});

test('fails for an identifier in a chapter that the index lacks, or that is not inline', async () => {
  const { index } = await model();
  const read = (source) => identifierElements(parser.parse(source), 'chapters/x.md', index);
  assert.deepEqual(read('A <span data-urn="govstack:spec">Shelf *Framework*</span>.').map(({ urn, name }) => [urn, name]), [['govstack:spec', 'Shelf Framework']]);
  assert.throws(() => read('\n\n<span data-urn="govstack:spec:cfr">CFR</span>'), /chapters\/x\.md:3: data-urn names govstack:spec:cfr/);
  assert.throws(() => read('<div data-urn="govstack:spec">\nx\n</div>'), /chapters\/x\.md:1: write a data-urn element inline/);
  assert.throws(() => read('A <span data-urn="govstack:spec">Open'), /inline/);
  assert.deepEqual(read('`<span data-urn="govstack:nothing">x</span>`'), []);
});

test('reads nested tags with their lines, attributes and bodies', () => {
  const source = `---\ntitle: X\n---\n\n{% stepper %}\n{% step %}\n### One\n\n{% hint style="info" label="Read %} this" %}\nText\n{% endhint %}\n\n{% status value="in-development" %}\n{% endstep %}\n\n{% step %}\n### Two\n{% endstep %}\n{% endstepper %}\n`;
  const outline = (tags) => tags.map(({ name, line, attributes, children }) => [name, line, attributes, outline(children)]);
  const tags = readTags(source, 'x.md');
  assert.deepEqual(outline(tags), [
    ['stepper', 5, {}, [
      ['step', 6, {}, [['hint', 9, { style: 'info', label: 'Read %} this' }, []], ['status', 13, { value: 'in-development' }, []]]],
      ['step', 16, {}, []],
    ]],
  ]);
  const hint = tags[0].children[0].children[0];
  assert.equal(source.slice(hint.bodyStart, hint.bodyEnd), '\nText\n');
  assert.equal(source.slice(hint.start, hint.end), '{% hint style="info" label="Read %} this" %}\nText\n{% endhint %}');
});

test('leaves tags in code and comments untouched', () => {
  assert.deepEqual(readTags('`{% nothing %}`\n\n```md\n{% stepper %}\n```\n\n    {% x %}\n\n<!-- {% y %} -->\n', 'x.md'), []);
});

for (const [name, source, message] of [
  ['an unknown tag', 'a\n\n{% tabs %}', /x\.md:3: unknown tag \{% tabs %\}/],
  ['an unknown closing tag', '{% endtabs %}', /x\.md:1: unknown tag \{% endtabs %\}/],
  ['an unclosed tag', '{% hint style="info" %}\ntext', /x\.md:1: \{% hint %\} is not closed/],
  ['the innermost unclosed tag', '{% stepper %}\n{% step %}\ntext\n{% endstepper %}', /x\.md:4: \{% endstepper %\} does not close \{% step %\} of line 2/],
  ['a closing tag alone', 'text\n\n{% endhint %}', /x\.md:3: \{% endhint %\} closes no open tag/],
  ['a malformed tag', '{% hint style=info %}\ntext\n{% endhint %}', /x\.md:1: malformed tag/],
  ['a tag that never ends', '{% hint', /x\.md:1: malformed tag/],
  ['text beside a tag', 'See {% status value="in-development" %}', /x\.md:1: .* must stand alone on its line/],
  ['a status with a closing tag', '{% status value="in-development" %}\n{% endstatus %}', /x\.md:2: \{% status %\} has no closing tag/],
  ['a status with another value', '{% status value="done" %}', /x\.md:1: .*value="done"; use in-development/],
  ['a status without a value', '{% status %}', /x\.md:1: .*needs the attribute value/],
  ['an unknown hint style', '{% hint style="loud" %}\nx\n{% endhint %}', /does not know style="loud"/],
  ['an unknown attribute', '{% hint style="info" title="x" %}\nx\n{% endhint %}', /has no attribute title/],
  ['an empty hint', '{% hint style="info" %}\n{% endhint %}', /x\.md:1: \{% hint %\} is empty/],
  ['a step outside a stepper', '{% step %}\nx\n{% endstep %}', /belongs directly inside \{% stepper %\}/],
  ['a stepper without steps', '{% stepper %}\n{% endstepper %}', /holds no \{% step %\}/],
  ['text between steps', '{% stepper %}\n{% step %}\nx\n{% endstep %}\nstray\n{% endstepper %}', /x\.md:5: \{% stepper %\} holds only \{% step %\} tags, not text/],
  ['another tag between myths', '{% myths %}\n{% status value="in-development" %}\n{% endmyths %}', /x\.md:2: \{% myths %\} holds only \{% myth %\} tags/],
  ['a myth without a claim', '{% myths %}\n{% myth %}\nx\n{% endmyth %}\n{% endmyths %}', /x\.md:2: .*needs the attribute claim/],
]) {
  test(`fails for ${name}`, () => assert.throws(() => readTags(source, 'x.md'), message));
}

test('reads the steps of the story, their groups and short labels', async () => {
  const source = (await reader()(STORY)).toString();
  assert.deepEqual(storySteps(parser.parse(source), readTags(source, STORY), STORY), [
    { heading: 'Deciders choose a place', id: 'deciders-choose-a-place', groups: ['deciders'], everyone: false, short: 'Choose a place' },
    { heading: 'All four groups visit another town', id: 'all-four-groups-visit-another-town', groups: ['deciders', 'funders', 'implementers', 'practitioners'], everyone: true, short: 'Visit another town' },
    { heading: 'Implementers and funders open the room, and the next one follows', id: 'implementers-and-funders-open-the-room-and-the-next-one-follows', groups: ['implementers', 'funders'], everyone: false, short: 'Open the room' },
  ]);
  const bare = '{% stepper %}\n{% step %}\nNo heading\n{% endstep %}\n{% endstepper %}';
  assert.throws(() => storySteps(parser.parse(bare), readTags(bare, 'x.md'), 'x.md'), /x\.md:2: \{% step %\} has no heading/);
});

test('reads the groups, the vision and the mission from the chapters', async () => {
  const { read, values } = await model();
  const tree = async (name) => parser.parse((await read(name)).toString());
  const warnings = [];
  const groups = groupsModel({ serveTree: await tree(SERVE_CHAPTER), involvedTree: await tree(INVOLVED_CHAPTER), values, warnings });
  assert.deepEqual(warnings, []);
  assert.deepEqual(groups.map(({ id }) => id), GROUPS.map(({ id }) => id));
  assert.deepEqual(groups[1], {
    id: 'funders', name: 'Funders', examples: 'Reading foundations', offer: 'Evidence that rooms are used',
    their_benefit: 'Money well spent', start: 'Count the readers', values: ['govstack:value:friendly-visits'],
  });
  groupsModel({ serveTree: await tree(SERVE_CHAPTER), involvedTree: parser.parse('No table.'), values, warnings });
  assert.equal(warnings.length, GROUPS.length);
  assert.match(warnings[0], /chapters\/get_involved\.md: no table has "Where to start" for Deciders/);
  assert.deepEqual(visionAndMission(await tree(WHY_CHAPTER)), { vision: 'Every town has a place to read.', mission: 'Together, we draw a plan that any town can build.' });
  assert.throws(() => visionAndMission(parser.parse('**Vision**: A.')), /no paragraph starts with \*\*Mission\*\*/);
});
