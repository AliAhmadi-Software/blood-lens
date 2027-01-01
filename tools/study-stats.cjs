const assert = require('node:assert/strict')
const fs = require('node:fs')
const conditions = ['baseline', 'candidate'].flatMap(build =>
  ['installed', 'workspace'].flatMap(root => ['batch', 'fresh'].map(mode => [build, root, mode].join('/'))))

function random(seed) {
  return n => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return Math.floor((seed >>> 0) * n / 4294967296)
  }
}
function schedule() {
  const pick = random(71827)
  function shuffle(a) {
    const v = [...a]
    for (let i = v.length - 1; i > 0; --i) {
      const j = pick(i + 1)
      ;[v[i], v[j]] = [v[j], v[i]]
    }
    return v
  }
  const blocks = [shuffle(conditions), shuffle(conditions)]
  for (let cycle = 0; cycle < 4; cycle++) {
    const row = shuffle(conditions)
    for (const i of shuffle([...row.keys()])) blocks.push(row.slice(i).concat(row.slice(0,i)))
  }
  return blocks
}
const sort = a => [...a].sort((a,b) => a-b)
const med = a => (a[a.length/2 - 1] + a[a.length/2]) / 2
const rank = (a, p) => a[Math.ceil(a.length * p) - 1]
const ms = ns => +(ns / 1e6).toFixed(3)

function summarize(samples) {
  const blocks = schedule()
  assert.equal(samples.length, blocks.length * 8)
  const series = Object.fromEntries(conditions.map(k => [k, []]))
  for (const [i, sample] of samples.entries()) {
    const block = Math.floor(i/8)
    assert.equal(sample.block, block)
    assert.equal(sample.condition, blocks[block][i%8])
    assert.equal(sample.warmup, block < 2)
    assert(sample.ns > 0)
    if (block >= 2) series[sample.condition].push(sample.ns)
  }
  // Reuse the same resampled block indices across conditions, preserving pairing.
  const pick = random(41731)
  const resamples = Array.from({length:10000}, () => {
    const ids = []
    for (let i = 0; i < 8; i++) {
      const start = pick(32)
      for (let j = 0; j < 4; j++) ids.push((start + j) % 32)
    }
    return ids
  })
  function estimate(a) {
    assert.equal(a.length, 32)
    const reps = sort(resamples.map(ids => med(sort(ids.map(i => a[i])))))
    return {median: ms(med(sort(a))), ci95: [ms(rank(reps,0.025)), ms(rank(reps,0.975))]}
  }
  const times = {}, differences = {}
  for (const [k, a] of Object.entries(series)) {
    const t = sort(a)
    times[k] = {...estimate(a), p95:ms(rank(t,0.95)), min:ms(t[0]), max:ms(t.at(-1)),
      under100:t.filter(x => x < 100000000).length, n:t.length, passed:rank(t,0.95) < 100000000}
  }
  function compare(a,b) {
    differences[a+' minus '+b] = estimate(series[a].map((x,i) => x-series[b][i]))
  }
  const passed = {}
  for (const mode of ['batch','fresh']) {
    const installed = 'candidate/installed/'+mode
    const workspace = 'candidate/workspace/'+mode
    compare(installed, workspace)
    for (const key of [installed,workspace]) compare(key, key.replace('candidate','baseline'))
    passed[mode] = times[installed].passed && times[workspace].passed
  }
  return {units:'ms', passed, times, differences}
}

module.exports = {conditions, schedule, summarize}
if (require.main === module) {
  const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  console.log(JSON.stringify(summarize(data.samples), null, 2))
}
