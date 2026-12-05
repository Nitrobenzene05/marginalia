import assert from 'node:assert/strict';
import test from 'node:test';
import { ANALYSIS_VERSION, analysisMessages, blockIndex, buildDigest, locateQuote, parseAnalysis } from '../public/core/analysis.js';
import { reflowRecords, withReflowAssist } from '../public/core/reflow-assist.js';

const section = (id, title, text, level = 1) => ({ id, title, level, blocks: [{ type: 'p', text }] });
const paper = {
  title: 'Measurements', authors: 'Researcher', abstract: 'We measured the effect.', keywords: ['measurement'],
  sections: [
    section('s1', 'Introduction', 'The same sample was collected.'),
    section('s2', 'Methods', 'We used the   sample of 20 units.'),
    section('s3', 'Results', 'The inter\u00advention improved accuracy by 21%.'),
    section('s4', 'Conclusions', 'The method was reproducible in the same sample.'),
    section('s5', 'Discussion', 'A second study is needed.'),
    section('s6', 'Funding', 'discard funding'),
    section('s7', 'Errata', 'discard subsection', 2),
    section('s8', 'Appendix', 'appendix material'),
    section('s9', 'Results', 'appendix results', 2),
    section('s10', 'References', 'discard references'),
    section('s11', 'Acknowledgements', 'discard acknowledgements'),
    section('s12', 'Ethics approval', 'discard ethics'),
    section('s13', 'Conflict of interest', 'discard conflict'),
    section('s14', 'Author contributions', 'discard contributions'),
    section('s15', 'Data availability', 'Other information can stay.'),
  ],
};
const [abstract, intro, method, result, conclusion] = [...blockIndex(paper).keys()];

test('builds a bounded analysis digest in section priority order with stable reflow IDs', () => {
  assert.equal(ANALYSIS_VERSION, 1);
  const digest = buildDigest(paper);
  const expected = [
    /## Abstract/u, /## Introduction/u, /## Results/u, /## Conclusions/u, /## Methods/u,
    /## Discussion/u, /## Data availability/u, /## Appendix/u, /appendix results/u,
  ];
  let end = 0;
  for (const pattern of expected) {
    const match = pattern.exec(digest.slice(end));
    assert.ok(match, String(pattern));
    end += match.index + match[0].length;
  }
  assert.equal(blockIndex(paper).get(abstract).sectionTitle, 'Abstract');
  assert.deepEqual(blockIndex(paper).get(result), {
    text: 'The inter\u00advention improved accuracy by 21%.', sectionId: 's3', sectionTitle: 'Results',
  });
  assert.equal(reflowRecords(paper).find(record => record.id === result).text, blockIndex(paper).get(result).text);
  assert.match(digest, new RegExp(method + ': We used the sample of 20 units\\.'));
  assert.doesNotMatch(digest, /discard|Researcher/u);
  assert.equal(buildDigest(paper, { maxChars: 125 }), digest.slice(0, 125));
  assert.equal(buildDigest(paper, { maxChars: 0 }), '');
  const amended = withReflowAssist(paper, { frontVersion: 2, ops: { title: [intro], drop: [result] } });
  const refreshed = { ...amended, disciplinesLLM: [{ en: 'Updated classification' }], updatedAt: 400 };
  assert.equal(buildDigest(refreshed), digest);
  assert.deepEqual(analysisMessages(refreshed), analysisMessages(paper));
  assert.deepEqual(analysisMessages(paper).map(message => message.role), ['system', 'user', 'user']);
  assert.equal(analysisMessages(paper)[1].content, digest);
});

test('locates exact hits first and maps normalized quotes back to UTF-16 offsets', () => {
  const text = '🧪 the   sample. Later: the sample. inter\u00advention\n accuracy';
  const exact = text.lastIndexOf('the sample');
  assert.deepEqual(locateQuote(text, 'the sample'), { start: exact, end: exact + 'the sample'.length });
  for (const [quote, original] of [['the    sample', 'the   sample'], ['intervention accuracy', 'inter\u00advention\n accuracy']]) {
    const match = locateQuote(text, quote);
    assert.equal(text.slice(match.start, match.end), original);
  }
  assert.deepEqual(locateQuote('inter\u00ad\nvention', 'intervention'), { start: 0, end: 14 });
  assert.equal(locateQuote(text, '21% increase'), null);
  assert.equal(locateQuote(text, ' \u00ad '), null);
  assert.equal(locateQuote(text, 'The Sample'), null);
});

test('grounds compact and object entries, dropping hallucinated quotes and single-block source groups', () => {
  const output = parseAnalysis(JSON.stringify({
    metrics: [
      [result, 'improved accuracy by 21%', '准确率提升'],
      { blockId: method, quote: 'the sample of 20 units', title: '样本量' },
      [result, 'improved accuracy by 32%', '幻觉'],
      ['b999', 'The', '无段落'],
    ],
    claims: [[result, 'The intervention improved accuracy', '干预有效']],
    sources: [
      ['A sample', 'The same sample is collected and reused.', [
        [intro, 'same sample was collected', '采集'],
        [method, 'the sample of 20 units', '实验'],
        [conclusion, 'absent quote', '幻觉'],
      ]],
      { name: 'Single paragraph', why: 'Invalid', refs: [
        { blockId: intro, quote: 'same sample', role: '样本' }, [intro, 'was collected', '采集'],
      ] },
    ],
  }), paper);
  assert.deepEqual(output.metrics, [
    { id: 'M1', blockId: result, quote: 'improved accuracy by 21%', title: '准确率提升' },
    { id: 'M2', blockId: method, quote: 'the   sample of 20 units', title: '样本量' },
  ]);
  assert.deepEqual(output.claims, [
    { id: 'C1', blockId: result, quote: 'The inter\u00advention improved accuracy', title: '干预有效' },
  ]);
  assert.deepEqual(output.sources, [{
    id: 'S1', name: 'A sample', why: 'The same sample is collected and reused.',
    refs: [{ blockId: intro, quote: 'same sample was collected', role: '采集' },
      { blockId: method, quote: 'the   sample of 20 units', role: '实验' }],
  }]);
  assert.equal(output.dropped, 4);
});

test('bounds label lengths, the number of highlights and the size of each source group', () => {
  const refs = [...blockIndex(paper)].slice(0, 8).map(([id, { text }]) => [id, text, 'あ'.repeat(25)]);
  const highlights = Array.from({ length: 13 }, () => [result, '21%', '🧪'.repeat(18)]);
  const sources = Array.from({ length: 7 }, () => ['Source', '共'.repeat(162), refs]);
  const output = parseAnalysis({ metrics: highlights, claims: highlights, sources }, paper);
  assert.equal(output.metrics.length, 12);
  assert.equal(output.claims.length, 8);
  assert.equal(output.sources.length, 6);
  assert.equal(output.sources.at(-1).id, 'S6');
  assert.equal(output.sources[0].refs.length, 6);
  assert.equal(output.sources[0].why.length, 160);
  assert.equal(output.sources[0].refs[0].role.length, 24);
  assert.equal(Array.from(output.metrics[0].title).length, 16);
  assert.equal(output.dropped, 19);
});
