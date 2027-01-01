const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {execFileSync, spawn, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const {createInterface} = require('node:readline')
const generate = require('../tools/generate.cjs')

const bin = path.resolve(__dirname, '../bin/blood-lens.exe')
const demo = path.resolve(__dirname, '../examples/demo')
const options = {windowsHide: true, timeout: 30000, env: {...process.env, BLOOD_THREADS: '4'}}
const rows = p => fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).sort()
const digest = data => createHash('sha256').update(data.join('\n')).digest('hex')

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(process.env.LENS_TEST_DIR || os.tmpdir(), 'blood-lens-'))
  t.after(() => fs.rmSync(temp, {recursive: true, force: true}))
  const root = path.join(temp, 'پروژه')
  fs.mkdirSync(root)
  const out = path.join(temp, 'گراف.tsv')
  const put = (p, s) => {
    const file = path.join(root, p)
    fs.mkdirSync(path.dirname(file), {recursive: true})
    fs.writeFileSync(file, s)
    return file
  }
  return {temp, root, out, put}
}
function scan(root, out, ...flags) {
  const status = execFileSync(bin, [root, out, ...flags], {...options, encoding: 'utf8'}).trim().split('\t')
  assert.equal(status[0], 'scan')
  return {data: rows(out), status: status.map(Number)}
}

test('demo matches the reference including alias imports, cyclic modules and warnings', t => {
  const {out} = fixture(t)
  const {data} = scan(demo, out)
  assert.equal(digest(data), 'd0663c2642c87f67904cf0fbbc28e5ca01553c706d495cda7660991571716892')
  assert(data.includes('C\tweb/api.js\tweb/view.js'))
  assert(data.includes('E\tgo:.\tgo:orders'))
  assert.deepEqual(scan(demo, out, 'std-io').data, data)
})

test('literal JS and Go dependencies exclude comments, regexes and object methods', t => {
  const {root, out, put} = fixture(t)
  put('go.mod', 'module demo.local/m\n')
  put('util/lib.go', 'package util\n')
  put('main.go', 'package main\nimport (\n _ \x60demo.local/m/util\x60\n . "fmt"\n)\n// import "wrong"\n')
  put('app.js', [
    'const pattern = /require("wrong")/',
    'const msg = "import wrong"',
    '/* require("wrong") */ obj.require("wrong")',
    'export * from "./util.js"',
    'import("./util.js"); require(name);'
  ].join('\n'))
  put('util.js', 'export const x = 1')
  const {data} = scan(root, out)
  assert(!data.some(row => row.includes('wrong')))
  assert(data.includes('E\tgo:.\tgo:util'))
  assert(data.includes('E\tapp.js\tutil.js'))
  assert(data.includes('W\tapp.js\t5\t7'))
  assert.equal(data.filter(r => r.startsWith('I\t')).length, 4)
})

test('match and case are context-sensitive and nested calls survive f-strings', t => {
  const {root, out, put} = fixture(t)
  const body = 'match (value()):\n case(Box(x)) if allowed(x): print(f"{show(x)}")\nmatch(x)\ncase(x)\n'
  put('pattern.py', body)
  put('names.py', '# import ghost\nclass Café:\n def تست(self): return (self.\n  run())\n')
  put('broken.py', 'def f(x)\n pass\n')
  const {data} = scan(root, out)
  assert(data.includes('F\tpattern.py\t' + body.length + '\t0\t6'))
  assert(data.includes('D\tnames.py\t3\t10\tتست'))
  assert(!data.some(row => row.startsWith('I\t') || row.startsWith('D\tbroken.py')))
  assert(data.some(row => /^F\tbroken.py\t\d+\t1\t/.test(row)))
})

test('read limits, UTF-8 validation and exclusions', t => {
  const {root, out, put} = fixture(t)
  put('empty.py', '')
  put('bad.py', Buffer.from([255]))
  put('limit.py', '#' + '-'.repeat(4194303))
  put('oversize.py', '#'.repeat(4194305))
  put('venv/ignored.py', '')
  put('node_modules/ignored.js', '')
  const {data, status} = scan(root, out)
  assert.equal(status[1], 4)
  assert.equal(status[3], 2)
  assert(data.includes('X\tbad.py') && data.includes('X\toversize.py'))
  assert(data.includes('F\tlimit.py\t4194304\t0\t0'))
})

test('1,200 files produce 295 routes, 10 clients and six resolved calls', t => {
  const {temp, out} = fixture(t)
  const root = path.join(temp, 'store')
  generate(root)
  const {status, data} = scan(root, out)
  assert.deepEqual(status.slice(1, 6), [1200, 240259, 0, 0, 0])
  assert.equal(data.filter(r => r.startsWith('R\t')).length, 295)
  const calls = data.filter(r => r.startsWith('N\t'))
  assert.equal(calls.length, 10)
  assert.equal(calls.filter(r => r.split('\t').length === 8).length, 6)
  assert(calls.some(r => r.endsWith('\tWEBSOCKET\t/stream\tevents/app.py\t105')))
  assert.equal(digest(data), '63d6f22ad66a2d651acddd7c1b565da7885857cf7001a01fc72a28cbb3d8e0fb')
})

test('raw archive matches directory and a damaged header fails', t => {
  const {temp, out} = fixture(t)
  const tar = path.join(temp, 'src.tar')
  execFileSync('tar.exe', ['-cf', tar, '--format', 'ustar', '-C', demo, '.'], options)
  assert.deepEqual(scan(tar, out, 'ustar').data, scan(demo, out).data)
  const bytes = fs.readFileSync(tar)
  bytes[10] ^= 1
  fs.writeFileSync(tar, bytes)
  assert.notEqual(spawnSync(bin, [tar, out, 'ustar'], options).status, 0)
})

for (const mode of ['batch', 'watch']) {
  test(mode + ' matches a new process after a same-size edit and a rename', async t => {
    const {root, out, put} = fixture(t)
    put('a.py', 'import b\n')
    const b = put('b.py', 'import a\n')
    put('c.py', '')
    const child = spawn(bin, [root, out, mode], {...options, stdio: ['pipe', 'pipe', 'inherit']})
    const done = new Promise(resolve => child.once('close', resolve))
    const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
    async function check(cmd, touched) {
      if (cmd) child.stdin.write(cmd + '\n')
      const msg = (await lines.next()).value.split('\t')
      assert.equal(msg[0], 'scan')
      assert.equal(+msg[12], touched)
      if (mode === 'batch') assert.equal(+msg[4] + +msg[11], 0)
      const data = rows(out)
      assert.deepEqual(data, scan(root, out + '.ref').data)
      return data
    }
    try {
      if (mode === 'batch') assert.equal((await lines.next()).value, 'ready')
      assert((await check(mode === 'batch' ? 'scan' : '', 3)).includes('C\ta.py\tb.py'))
      const stamp = fs.statSync(b)
      put('b.py', 'import c\n')
      fs.utimesSync(b, stamp.atime, stamp.mtime)
      assert(!(await check(mode === 'batch' ? 'scan' : 'edit b.py', mode === 'batch' ? 3 : 1)).some(r => r.startsWith('C\t')))
      fs.renameSync(b, path.join(root, 'd.py'))
      await check('scan', 3)
    } finally {
      child.stdin.end('quit\n')
      assert.equal(await done, 0)
    }
  })
}

test('content cache rejects corrupt entries and stale content', t => {
  const {root, out, put} = fixture(t)
  put('a.py', 'import b\n')
  put('b.py', '')
  const first = scan(root, out, 'cache')
  assert.equal(scan(root, out, 'cache').status[11], 2)
  fs.writeFileSync(path.join(out + '.blood.cache', 'base.lens'), 'broken\n')
  const recovery = scan(root, out, 'cache')
  assert.equal(recovery.status[11], 0)
  assert.deepEqual(recovery.data, first.data)
  put('a.py', 'import c\n')
  assert.equal(scan(root, out, 'cache').status[11], 1)
  assert.deepEqual(rows(out), scan(root, out + '.ref').data)
})

test('a fresh directory scan drains nested work at one and many workers', t => {
  const {root, out, put} = fixture(t)
  const reference = () => scan(root, out + '.ref', 'std-io').data
  const compare = (width, expected) => {
    const status = execFileSync(bin, [root, out], {
      ...options, encoding: 'utf8', env: {...options.env, BLOOD_THREADS: String(width)}
    }).trim().split('\t')
    assert.equal(status[0], 'scan')
    assert.equal(+status[10], width)
    assert.equal(+status[4] + +status[5] + +status[11], 0)
    assert.equal(+status[1], +status[12])
    assert.deepEqual(rows(out), expected)
  }
  compare(1, reference())
  put('go.mod', 'module sample\n')
  for (let i = 0; i < 30; i++) {
    const dir = 'layer' + i + '/deep/'
    put(dir + 'a.py', 'from . import b\n')
    put(dir + 'b.py', 'from . import a\n')
    put(dir + 'sub/go.mod', 'module sample.local/m' + i + '\n')
    put(dir + 'sub/app.go', 'package main\nimport "sample.local/m' + i + '/pkg"\n')
    put(dir + 'sub/pkg/src.go', 'package pkg\n')
    put(dir + 'skip.js', Buffer.from([0xff]))
    put(dir + 'large.js', 'export * from "./app"\n//' + 'x'.repeat(32768))
    put(dir + 'app.js', 'export const x = 1\n')
    put(dir + 'dist/noise.py', 'import nope\n')
  }
  const expected = reference()
  assert.equal(expected.filter(r => r.startsWith('C\t')).length, 30)
  assert.equal(expected.filter(r => r.startsWith('X\t')).length, 30)
  for (const width of [1, 2, 16, 32]) compare(width, expected)
})
