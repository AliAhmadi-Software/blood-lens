const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const {spawn, spawnSync} = require('node:child_process')
const {createInterface} = require('node:readline')
const {createHash} = require('node:crypto')
const {conditions, schedule, summarize} = require('./study-stats.cjs')
const reference = require('../benchmarks/lib.json')
const [previous, a, b, destination] = process.argv.slice(2)
if (!destination) throw Error('Usage: node tools/directory-study.cjs BASELINE INSTALLED WORKSPACE NEW_OUTPUT_DIR')
const roots = {installed:path.resolve(a), workspace:path.resolve(b)}
const binaries = {baseline:path.resolve(previous), candidate:path.resolve(__dirname,'../bin/blood-lens.exe')}
const out = path.resolve(destination)
const digest = data => createHash('sha256').update(data).digest('hex')
const clock = process.hrtime.bigint
const options = {windowsHide:true, env:{...process.env,BLOOD_THREADS:'24'}}
const excluded = new Set(('.git .hg .venv venv __pycache__ node_modules vendor dist build .next ' +
  '.cache coverage .tox target site-packages dist-packages').split(' '))

// Audit bytes independently. The engine never receives this list.
function manifest(root) {
  const entries = []
  function walk(prefix) {
    for (const f of fs.readdirSync(path.join(root,prefix), {withFileTypes:true})) {
      const p = prefix + f.name
      if (f.isDirectory() && !excluded.has(f.name)) walk(p+'/')
      if (f.isFile() && f.name.endsWith('.py')) entries.push(p)
    }
  }
  walk('')
  const hash = createHash('sha256')
  for (const p of entries.sort()) {
    hash.update(p).update('\0').update(digest(fs.readFileSync(path.join(root,p)))).update('\n')
  }
  assert.equal(entries.length, 1739)
  return hash.digest('hex')
}
function validate(line, report) {
  const [tag,...fields] = line.trim().split('\t')
  assert.equal(tag,'scan')
  const [files,bytes,skipped,hits,edits,inventory,local,graph,total,width,disk,touched] = fields.map(Number)
  assert.deepEqual([files,bytes,skipped,hits,edits,width,disk,touched], [1739,34227690,3,0,0,24,0,1739])
  assert(inventory <= local && local <= graph && graph <= total)
  const rows = fs.readFileSync(report,'utf8').split('\n').filter(Boolean).sort()
  assert.equal(rows.length, reference.records)
  assert.equal(digest(rows.join('\n')), reference.sha256)
  return {local, graph, total}
}

async function run() {
  assert.notEqual(fs.realpathSync(roots.installed), fs.realpathSync(roots.workspace))
  fs.mkdirSync(out)
  const sourceSha256 = manifest(roots.installed)
  assert.equal(manifest(roots.workspace), sourceSha256)
  const samples = []
  const data = {
    host:{platform:os.platform(), release:os.release(), arch:os.arch(), cpu:os.cpus()[0].model.trim(),
      logical:os.cpus().length, node:process.version, memoryBytes:os.totalmem()},
    binaries:Object.fromEntries(Object.entries(binaries).map(([k,v]) => [k,digest(fs.readFileSync(v))])),
    workers:24, appCache:false, osCacheCleared:false, seed:71827, sourceSha256,
    reportSha256:reference.sha256, records:reference.records, files:1739, skipped:3, decodedBytes:34227690,
    units:'ns', samples
  }
  assert.notEqual(data.binaries.baseline, data.binaries.candidate)
  const runs = {}
  try {
    for (const condition of conditions) {
      const [build,location,mode] = condition.split('/')
      const report = path.join(out,condition.replaceAll('/','-')+'.tsv')
      const item = runs[condition] = {report, exe:binaries[build], args:[roots[location],report,'py']}
      if (mode === 'fresh') continue
      const proc = item.proc = spawn(item.exe,[...item.args,'batch'],{...options,stdio:['pipe','pipe','inherit'],timeout:600000})
      item.done = new Promise(resolve => proc.once('close',resolve))
      item.lines = createInterface({input:proc.stdout})[Symbol.asyncIterator]()
      assert.equal((await item.lines.next()).value,'ready')
    }
    for (const [block, order] of schedule().entries()) {
      for (const condition of order) {
        const {report,exe,args,proc,lines} = runs[condition]
        // A report from an earlier request must never satisfy the next check.
        if (fs.existsSync(report)) fs.unlinkSync(report)
        let output, ns
        if (proc) {
          const start = clock()
          proc.stdin.write('scan\n')
          const response = await lines.next()
          ns = Number(clock()-start)
          assert(!response.done)
          output = response.value
        } else {
          const start = clock()
          const result = spawnSync(exe,args,{...options,encoding:'utf8',timeout:60000})
          ns = Number(clock()-start)
          assert.equal(result.status,0,String(result.error||result.stderr))
          output = result.stdout
        }
        samples.push({block,warmup:block<2,condition,ns,...validate(output,report)})
      }
      console.log('completed block', block+1, 'of 34')
    }
  } finally {
    for (const item of Object.values(runs)) if (item.proc) item.proc.stdin.end('quit\n')
    for (const item of Object.values(runs)) if (item.proc) assert.equal(await item.done,0)
  }
  for (const root of Object.values(roots)) assert.equal(manifest(root),sourceSha256)
  const summary = summarize(samples)
  for (const [name,obj] of Object.entries({raw:data, summary})) {
    fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(obj,null,2)+'\n')
  }
  console.table(summary.times)
  console.log(summary.passed)
}
run().catch(err => { console.error(err); process.exitCode=1 })
