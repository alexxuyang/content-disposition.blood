// Usage: node tools/replay.mjs <unpacked npm package> <unpacked v3.1.0 source>
// Run the pinned, synchronous upstream specs with a tiny assertion adapter.
// Record actual npm calls, including nested calls, then replay in a temporary Blood package.
import assert from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const [, , pkg, source] = process.argv
function checked(path, digest) {
  const bytes = readFileSync(path)
  assert.strictEqual(createHash('sha256').update(bytes).digest('hex'), digest, path)
  return 'data:text/javascript;base64,' + bytes.toString('base64')
}
const npm = await import(checked(join(pkg,'dist/index.js'), '5fe481aa6b10f4ed121225c48a225b2546fcab548b9fbc601a11830bcf257d5a'))
const suites = {
  create:'0cf06774af416908ea5479983881390972aa9e38330f20485ab1b1d4a22b0d35',
  decode:'e34127e12db09ccec0139798d393b98d3dd58a04b0945b8f98eacdb871aa8f1f',
  format:'92533bc971c493d26d2279070529c37928bc3c745783a05c7b623d282a4cd794',
  parse:'833dcb6bf2cb1af66c3df0181e5e076df1a8e40ad7486779dd417dc7448f9c7d'
}
let cases = 0
function group(test) {
  const run = (_,fn) => { if (test) cases++; fn() }
  run.each = rows => (label,fn) => rows.forEach(row => run(label,() => fn(...(Array.isArray(row)?row:[row]))))
  return run
}
const records = []
const entries = obj => Object.entries(obj ?? {}).flat()
function record(name, first, opts={}) {
  let result
  try { result = npm[name](first,opts) }
  catch (error) {
    if (!(error instanceof TypeError)) throw error
    save(null)
    throw error
  }
  save(result)
  return result
  function save(value) {
    const expected = value == null ? ['error'] : name === 'parse'
      ? ['ok',value.type,...entries(value.parameters)] : ['ok',value]
    const flags = [String(opts.multipart===true),String(opts.extended!==false)]
    const row = name === 'format' ? [name,...flags,first.type ?? '',...entries(first.parameters)]
      : name === 'parse' ? [name,...flags,first]
      : name === 'create' ? [name, String(first!==undefined),first??'',opts.type??'',
          typeof opts.fallback==='string'?'custom':opts.fallback===false?'off':'auto',opts.fallback??'']
      : [name,first]
    records.push([row,expected])
  }
}
const api = Object.fromEntries(Object.keys(npm).map(key=>[key,(...args)=>record(key,...args)]))
for (const [name,hash] of Object.entries(suites)) {
  const url = checked(join(source,'src',name+'.spec.ts'),hash)
  const js = Buffer.from(url.split(',')[1],'base64').toString().replace(/^import .*;$/gm,'')
  const inputs = {describe:group(false),it:group(true),assert,...api}
  new Function(...Object.keys(inputs),js)(...Object.values(inputs))
}
assert.strictEqual(cases, 244)
assert.strictEqual(records.length, 4860)
console.log(cases,'upstream tests;',records.length,'calls')
for (const s of ["!", "a+b?*'()~", "café", "中文🎵", "", "a\r\n", "%21"]) api.encodeExtended(s)
const dir = mkdtempSync(join(tmpdir(),'disposition-'))
const root = fileURLToPath(new URL('../',import.meta.url))
try {
  for (const path of ['package.blood','src']) cpSync(join(root,path),join(dir,"app",path),{recursive:true})
  // Hex protects all byte boundaries, including embedded NUL and Blood interpolation.
  const pack = fields => fields.map(s=>'x'+Buffer.from(String(s)).toString('hex')).join('.')
  let tests = readFileSync(join(root,'tools/replay.blood.in'),'utf8')
  for (let i=0;i<records.length;i+=50) {
    const chunk=records.slice(i,i+50).map(([args,res])=>pack(args)+'='+pack(res)).join(';')
    tests+='\ntest "npm calls '+i+' onward" { replay("'+chunk+'")? }\n'
  }
  writeFileSync(join(dir,'app/src/replay_tests.blood'),tests)
  execFileSync('blood',['test',...process.argv.slice(4)],{cwd:join(dir,"app"),stdio:'inherit',env:{...process.env,BLOOD_DB:join(dir,'store')}})
} finally { rmSync(dir,{recursive:true,force:true}) }
