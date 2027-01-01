const assert = require('node:assert/strict')
const {spawn, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createInterface} = require('node:readline')

const [output, key, root, count = '9', width = '32', ...rest] = process.argv.slice(2)
const flags = rest.filter(s => !s.startsWith('--'))
const baseline = rest.find(s => s.startsWith('--against='))?.slice('--against='.length)
const baselineRoot = rest.find(s => s.startsWith('--against-root='))?.slice('--against-root='.length)
const reference = rest.find(s => s.startsWith('--reference='))?.slice('--reference='.length)
if (baselineRoot && baseline) throw Error('Compare either executable versions or input directories')
const expected = reference ? JSON.parse(fs.readFileSync(reference, 'utf8')) : {}
for (const arg of rest.filter(s => s.startsWith('--'))) {
  if (arg !== '--against=' + baseline && arg !== '--reference=' + reference && arg !== '--against-root=' + baselineRoot) throw Error('Unknown argument ' + arg)
}
const rounds = Number(count)
const workers = Number(width)
if (!root || !/^[a-z0-9_-]+$/i.test(key) || !Number.isInteger(rounds) || rounds % 2 !== 1 ||
    !Number.isInteger(workers) || workers <= 0 || flags.some(s => s !== 'py' && s !== 'ustar')) {
  throw Error('Usage: node tools/benchmark.cjs OUTPUT_DIR KEY ROOT [odd rounds] [workers] [py] [ustar] [--against=EXE|--against-root=DIR] [--reference=JSON]')
}
const bin = path.resolve(__dirname, '../bin/blood-lens.exe')
const builds = baseline || baselineRoot ? {baseline: baseline ? path.resolve(baseline) : bin, current: bin} : {current: bin}
const env = {...process.env, BLOOD_THREADS: width}
const options = {env, windowsHide: true, timeout: 120000}
const result = {
  comparison: baselineRoot ? 'directories' : baseline ? 'executables' : 'single',
  key, cpu: os.cpus()[0].model.trim(), logical: os.cpus().length, platform: os.platform(),
  workers, rounds, flags, units: 'ms', appCache: false, osCacheCleared: false, runs: [], summary: {}
}
fs.mkdirSync(output, {recursive: true})
const file = (mode, build) => path.resolve(output, key + (build === 'baseline' ? '-baseline-' : '-') + mode + '.tsv')
const args = (mode, build) => [
  path.resolve(build === 'baseline' && baselineRoot ? baselineRoot : root),
  file(mode, build), ...flags, ...(mode === 'batch' ? ['batch'] : [])
]
const round = n => Math.round(n * 1000) / 1000

// Read, sort and check the report only after the external timer stops.
function record(mode, build, line, elapsed) {
  const [tag, ...fields] = line.trim().split('\t')
  const [files, bytes, skipped, hits, edits, walk, local, graph, write, threads, disk, touched] = fields.map(Number)
  assert.equal(tag, 'scan')
  assert.equal(hits + edits + disk, 0)
  assert.equal(touched, files)
  assert.equal(threads, workers)
  assert(files > 0)
  const rows = fs.readFileSync(file(mode, build), 'utf8').split('\n').filter(Boolean).sort()
  assert.equal(rows.filter(r => /^[FX]\t/.test(r)).length, files)
  const hash = createHash('sha256').update(rows.join('\n')).digest('hex')
  if (reference) {
    assert.equal(hash, expected.sha256, 'Report differs from saved reference')
    assert.equal(rows.length, expected.records)
    for (const [k, v] of Object.entries({files, bytes, skipped})) assert.equal(v, expected.runs[0][k], k)
  }
  result.sha256 ??= hash
  result.records ??= rows.length
  assert.equal(hash, result.sha256, 'The report changed between scans')
  assert.equal(rows.length, result.records)
  result.runs.push({
    mode, build, wall: round(elapsed), inventory: round(walk / 1e6), local: round((local - walk) / 1e6),
    graph: round((graph - local) / 1e6), write: round((write - graph) / 1e6), internal: round(write / 1e6),
    files, bytes, skipped, hits, disk, touched
  })
}

async function main() {
  const sessions = {}
  try {
    for (const [build, command] of Object.entries(builds)) {
      const child = spawn(command, args('batch', build), {...options, stdio: ['pipe', 'pipe', 'inherit']})
      const done = new Promise(resolve => child.once('close', resolve))
      const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
      sessions[build] = {child, done, lines}
      assert.equal((await lines.next()).value, 'ready')
    }
    for (let j = 0; j < rounds; j++) {
      const order = Object.entries(builds)
      if (j % 2) order.reverse()
      for (const mode of j % 2 ? ['batch', 'fresh'] : ['fresh', 'batch']) {
        for (const [build, command] of order) {
          const argv = args(mode, build)
          const {child, lines} = sessions[build]
          const start = performance.now()
          if (mode === 'fresh') {
            const run = spawnSync(command, argv, {...options, encoding: 'utf8'})
            const elapsed = performance.now() - start
            assert.equal(run.status, 0, String(run.stderr || run.error))
            record(mode, build, run.stdout, elapsed)
          } else {
            child.stdin.write('scan\n')
            const line = await lines.next()
            record(mode, build, line.value, performance.now() - start)
          }
        }
      }
    }
  } finally {
    for (const {child} of Object.values(sessions)) child.stdin.end('quit\n')
    for (const {done} of Object.values(sessions)) assert.equal(await done, 0)
  }
  for (const build of Object.keys(builds)) for (const mode of ['fresh', 'batch']) {
    const rows = result.runs.filter(r => r.mode === mode && r.build === build)
    const median = k => rows.map(r => r[k]).sort((a, b) => a - b)[Math.floor(rounds / 2)]
    const wall = rows.map(r => r.wall)
    result.summary[build === 'baseline' ? 'baseline_' + mode : mode] = {
      median: median('wall'), min: Math.min(...wall), max: Math.max(...wall),
      under100: wall.filter(x => x < 100).length, internal: median('internal'),
      inventory: median('inventory'), local: median('local'), graph: median('graph'), write: median('write')
    }
  }
  fs.writeFileSync(path.resolve(output, key + '.json'), JSON.stringify(result, null, 2) + '\n')
  console.log(key, result.summary)
}
main().catch(e => { console.error(e); process.exitCode = 1 })
