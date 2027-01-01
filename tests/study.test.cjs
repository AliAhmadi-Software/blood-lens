const test = require('node:test')
const assert = require('node:assert/strict')
const {schedule, conditions, summarize} = require('../tools/study-stats.cjs')

test('each condition occupies every ordinal position once per eight measured blocks', () => {
  const blocks = schedule()
  assert.deepEqual(blocks,schedule())
  assert.equal(blocks.length,34)
  const check = row => assert.deepEqual([...row].sort(), [...conditions].sort())
  blocks.forEach(check)
  for (let start=2; start<34; start+=8) {
    for (let i=0; i<8; i++) check(blocks.slice(start,start+8).map(row => row[i]))
  }
})

test('ignore warmups, pair within block, use nearest rank and enforce strict thresholds', () => {
  const samples = schedule().flatMap((row,block) => row.map(condition => ({
    block,condition,warmup:block<2,
    ns: block<2 ? 1 : 1e6 * ((condition.startsWith('candidate') ? 70 : 80) + block-2)
  })))
  const {times, differences, passed} = summarize(samples)
  const one = times['candidate/installed/batch']
  assert.equal(one.median,85.5)
  assert.equal(one.p95,100)
  assert.equal(one.under100,30)
  assert(!passed.batch)
  assert.deepEqual(differences['candidate/installed/batch minus baseline/installed/batch'].ci95,[-10,-10])
  assert.throws(() => summarize(samples.slice(1)))
})

test('published summaries reproduce from all recorded blocks', () => {
  for (const prefix of ['', 'priority-']) {
    const root = '../benchmarks/directory-study/' + prefix
    const raw = require(root + 'raw.json')
    assert.equal(raw.reportSha256, require('../benchmarks/lib.json').sha256)
    assert.equal(raw.sourceSha256, require('../benchmarks/directory-study/raw.json').sourceSha256)
    assert.deepEqual(summarize(raw.samples), require(root + 'summary.json'))
  }
})
