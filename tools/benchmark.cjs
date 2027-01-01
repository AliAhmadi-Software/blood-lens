const assert = require('node:assert/strict')
const {spawn, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createInterface} = require('node:readline')

const [output, key, root, count = '9', width = '32', ...flags] = process.argv.slice(2)
const rounds = Number(count)
const workers = Number(width)
if (!root || !/^[a-z0-9_-]+$/i.test(key) || !Number.isInteger(rounds) || rounds % 2 !== 1 ||
    !Number.isInteger(workers) || workers <= 0 || flags.some(s => s !== 'py' && s !== 'ustar')) {
  throw Error('Usage: node tools/benchmark.cjs OUTPUT_DIR KEY ROOT [odd rounds] [workers] [py] [ustar]')
}
const bin = path.resolve(__dirname, '../bin/blood-lens.exe')
const env = {...process.env, BLOOD_THREADS: width}
const options = {env, windowsHide: true, timeout: 120000}
const result = {
  key, cpu: os.cpus()[0].model.trim(), logical: os.cpus().length, platform: os.platform(),
  workers, rounds, flags, units: 'ms', appCache: false, osCacheCleared: false, runs: [], summary: {}
}
fs.mkdirSync(output, {recursive: true})
const file = mode => path.resolve(output, key + '-' + mode + '.tsv')
const args = mode => [path.resolve(root), file(mode), ...flags, ...(mode === 'batch' ? ['batch'] : [])]
const round = n => Math.round(n * 1000) / 1000

// Read, sort and check the report only after the external timer stops.
function record(mode, line, elapsed) {
  const [tag, ...fields] = line.trim().split('\t')
  const [files, bytes, skipped, hits, edits, walk, local, graph, write, threads, disk, touched] = fields.map(Number)
  assert.equal(tag, 'scan')
  assert.equal(hits + edits + disk, 0)
  assert.equal(touched, files)
  assert.equal(threads, workers)
  assert(files > 0)
  const rows = fs.readFileSync(file(mode), 'utf8').split('\n').filter(Boolean).sort()
  assert.equal(rows.filter(r => /^[FX]\t/.test(r)).length, files)
  const hash = createHash('sha256').update(rows.join('\n')).digest('hex')
  result.sha256 ??= hash
  result.records ??= rows.length
  assert.equal(hash, result.sha256, 'The report changed between scans')
  assert.equal(rows.length, result.records)
  result.runs.push({
    mode, wall: round(elapsed), inventory: round(walk / 1e6), local: round((local - walk) / 1e6),
    graph: round((graph - local) / 1e6), write: round((write - graph) / 1e6), internal: round(write / 1e6),
    files, bytes, skipped, hits, disk, touched
  })
}

async function main() {
  const child = spawn(bin, args('batch'), {...options, stdio: ['pipe', 'pipe', 'inherit']})
  const done = new Promise(resolve => child.once('close', resolve))
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
  try {
    assert.equal((await lines.next()).value, 'ready')
    for (let j = 0; j < rounds; j++) {
      for (const mode of j % 2 ? ['batch', 'fresh'] : ['fresh', 'batch']) {
        const argv = args(mode)
        const start = performance.now()
        if (mode === 'fresh') {
          const run = spawnSync(bin, argv, {...options, encoding: 'utf8'})
          const elapsed = performance.now() - start
          assert.equal(run.status, 0, String(run.stderr || run.error))
          record(mode, run.stdout, elapsed)
        } else {
          child.stdin.write('scan\n')
          const line = await lines.next()
          record(mode, line.value, performance.now() - start)
        }
      }
    }
  } finally {
    child.stdin.end('quit\n')
    assert.equal(await done, 0)
  }
  for (const mode of ['fresh', 'batch']) {
    const rows = result.runs.filter(r => r.mode === mode)
    const median = k => rows.map(r => r[k]).sort((a, b) => a - b)[Math.floor(rounds / 2)]
    const wall = rows.map(r => r.wall)
    result.summary[mode] = {
      median: median('wall'), min: Math.min(...wall), max: Math.max(...wall),
      under100: wall.filter(x => x < 100).length, internal: median('internal'),
      inventory: median('inventory'), local: median('local'), graph: median('graph'), write: median('write')
    }
  }
  fs.writeFileSync(path.resolve(output, key + '.json'), JSON.stringify(result, null, 2) + '\n')
  console.log(key, result.summary)
}
main().catch(e => { console.error(e); process.exitCode = 1 })
