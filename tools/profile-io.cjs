const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const [installed, workspace, out, width = '24'] = process.argv.slice(2)
if (!out || !['1', '24'].includes(width)) throw Error('Usage: node tools/profile-io.cjs INSTALLED WORKSPACE OUTPUT [1|24]')
const ref = require('../benchmarks/lib.json')
const exe = path.resolve(__dirname, '../bin/blood-lens.exe')
const report = path.resolve(out, 'profile.tsv')
fs.mkdirSync(out, {recursive: true})
const samples = []
for (let pair = 0; pair < 8; pair++) {
  const order = Object.entries({installed, workspace})
  if (pair % 2) order.reverse()
  for (const [location, root] of order) {
    const status = execFileSync(exe, [path.resolve(root), report, 'py', 'profile'], {
      windowsHide: true, encoding: 'utf8', timeout: 60000, env: {...process.env, BLOOD_THREADS: width}
    }).trim().split('\t')
    assert.equal(status[0], 'scan')
    assert.equal(+status[10], +width)
    for (const i of [4, 5, 11]) assert.equal(+status[i], 0)
    const evidence = fs.readFileSync(report, 'utf8').split('\n').filter(Boolean).sort()
    assert.equal(createHash('sha256').update(evidence.join('\n')).digest('hex'), ref.sha256)
    const items = fs.readFileSync(report + '.profile', 'utf8').split('\n').filter(Boolean)
      .map(row => row.split('\t').slice(1).map(Number))
    assert.equal(items.length, +status[1])
    const sample = {pair, location, files: items.length, internalMs: +status[9] / 1e6}
    const phases = ['source', 'parse', 'resolve', null, 'open', 'read', 'close']
    for (const [i, phase] of phases.entries()) {
      if (!phase) continue
      const values = items.map(row => row[i]).sort((a,b) => a-b)
      assert(values.every(Number.isFinite))
      sample[phase] = {
        sumMs: values.reduce((a,b) => a+b, 0) / 1e6,
        medianUs: values[Math.floor(values.length / 2)] / 1000,
        p95Us: values[Math.ceil(values.length * 0.95) - 1] / 1000
      }
    }
    sample.timedOpens = items.filter(row => row[4] > 0).length
    samples.push(sample)
    console.log(pair, location, sample.internalMs, sample.open.medianUs, sample.read.medianUs, sample.timedOpens)
  }
}
fs.writeFileSync(path.join(out, 'profile.json'), JSON.stringify({workers: +width, samples}, null, 2) + '\n')
