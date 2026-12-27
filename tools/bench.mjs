// node tools/bench.mjs /path/to/unpacked/npm/package > results.json
import { execFileSync as exec } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir, cpus, release } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('../',import.meta.url))
const pkg = resolve(process.argv[2])
const js = readFileSync(join(pkg,'dist/index.js'))
assert.equal(createHash('sha256').update(js).digest('hex'),'5fe481aa6b10f4ed121225c48a225b2546fcab548b9fbc601a11830bcf257d5a')
const npm = await import('data:text/javascript;base64,'+js.toString('base64'))
const cases = []
function add(id,op,value,multipart=false) {
  const opts = {multipart}
  const header = {type:'attachment',parameters:{filename:value}}
  const run = {empty:()=>npm.create(),create:()=>npm.create(value),
    parse:()=>npm.parse(value,opts),format:()=>npm.format(header,opts),
    encode:()=>npm.encodeExtended(value),decode:()=>npm.decodeExtended(value)??'INVALID'}[op]
  const result = run()
  const expected = op==='parse' ? result.type+Object.entries(result.parameters).map(([k,v])=>'|'+k+'='+v).join('') : result
  cases.push({id,op,value,multipart,run,expected})
}
const long='a'.repeat(256), utf="UTF-8''%E2%82%AC%20rates.pdf", latin="ISO-8859-1''"
add('create.empty','empty','')
add('create.ascii','create','plans.pdf')
add('parse.long','parse','attachment; filename='+long+' \t; x=y')
add('parse.type','parse','attachment')
add('parse.upper','parse','ATTACHMENT; FILENAME=plans.pdf')
add('parse.token','parse','attachment; filename=plans.pdf')
add('parse.quoted','parse','attachment; filename="plans.pdf"')
add('parse.escaped','parse','attachment; filename="the \\"plans\\".pdf"')
add('parse.extended','parse','attachment; filename*='+utf)
add('parse.multipart','parse','attachment; filename="the %22plans%22.pdf"',true)
add('decode.tail','decode',latin+'%A3'+long)
add('decode.dense','decode',latin+'%A3'.repeat(64))
add('decode.plain','decode',latin+'rates.pdf')
add('decode.badLatin','decode',latin+'%A3%ZZ')
add('decode.utf8','decode',utf)
add('decode.badUtf8','decode',utf+'%ZZ')
add('decode.latin','decode',latin+'%E2%82%AC%20rates.pdf')
add('encode.utf8','encode','€ rates.pdf')
for (const [k,v] of Object.entries({token:'plans.pdf',quoted:'the plans.pdf',escaped:'the "plans" \\.pdf',latin1:'£ rates.pdf',extended:'€ rates.pdf',longToken:long,longQuoted:long+' file.pdf'})) {
  add('format.'+k,'format',v)
  add('multipart.'+k,'format',v,true)
}
const cn='2026年度财务报告.pdf'
add('create.cn','create',cn)
add('parse.cn','parse',npm.create(cn))
add('encode.cn','encode',cn)
add('decode.cn','decode',npm.encodeExtended(cn))
const order = cases.map((_,i)=>i)
const hex = s=>Buffer.from(s).toString('hex')
if(process.argv[3]) {
  if(process.argv[3]==='reverse')order.reverse()
  const sink={current:null}
  const data=cases.map(()=>[])
  for(const i of order) {
    const {run}=cases[i]
    const batch=n=>{
      const start=process.hrtime.bigint()
      for(let k=0;k<n;k++)sink.current=run()
      return Number(process.hrtime.bigint()-start)
    }
    let n=128
    while(batch(n)<12000000 && n<16777216)n*=2
    for(let j=0;j<7;j++) {
      const elapsed=batch(n)
      assert.ok(sink.current)
      data[i].push([n,elapsed])
    }
  }
  console.log(JSON.stringify(data))
  process.exit(0)
}
const dir=mkdtempSync(join(tmpdir(),'cd-bench-'))
const cwd=join(dir,'project')
const env={...process.env,BLOOD_DB:join(dir,'store')}
function build(indices,name) {
  const template=readFileSync(join(root,'tools/bench.blood.in'),'utf8')
  const lines=indices.map(i=>{
    const c=cases[i]
    return 'run('+i+', Input { op: "'+c.op+'", value: '+JSON.stringify(c.value)+', multipart: '+c.multipart+' })'
  })
  writeFileSync(join(cwd,'speed/main.blood'),template.replace('// CASES',()=>lines.join('\n        ')))
  exec('blood',['build','speed.main','--release','-o',join(dir,name)],{cwd,env,stdio:['ignore','ignore','inherit']})
}
function native(name) {
  const data=cases.map(()=>[])
  const lines=exec('sh',['-c','exec "$1" 2>&1','bench',join(dir,name)],{encoding:'utf8'})
  let checks=0
  for(const line of lines.trim().split('\n')) {
    const [tag,i,a,b]=line.split(' ')
    if(tag==='check'){assert.equal(a,hex(cases[i].expected),cases[i].id);checks++}
    else if(tag==='time')data[i].push([+a,+b])
    else throw Error(line)
  }
  assert.equal(checks,cases.length)
  return data
}
const node=mode=>JSON.parse(exec(process.execPath,[process.argv[1],pkg,mode],{encoding:'utf8'}))
try {
  cpSync(join(root,'src'),join(cwd,'lib/src'),{recursive:true,filter:p=>!p.endsWith('_tests.blood')})
  cpSync(join(root,'package.blood'),join(cwd,'lib/package.blood'))
  writeFileSync(join(cwd,'workspace.blood'),'Workspace { members: ["lib", "speed"] }')
  cpSync(join(root,'tools/bench.blood.in'),join(cwd,'speed/main.blood'))
  writeFileSync(join(cwd,'speed/package.blood'),'Package { name: "speed", src: ".", deps: [Dep { name: "disposition", caps: [] }] }')
  build(order,'forward')
  build([...order].reverse(),'reverse')
  const a=native('forward'), b=node('forward'), c=node('reverse'), d=native('reverse')
  const results=cases.map(({id,value},i)=>{
    const blood=a[i].concat(d[i]),node=b[i].concat(c[i])
    const median=rows=>{
      assert.equal(rows.length,14)
      const v=rows.map(([n,t])=>t/n).sort((x,y)=>x-y)
      return (v[6]+v[7])/2
    }
    const bloodNs=median(blood),nodeNs=median(node)
    return {id,value,bloodNs,nodeNs,speedup:nodeNs/bloodNs,blood,node}
  })
  console.log(JSON.stringify({cpu:cpus()[0].model,os:process.platform,arch:process.arch,kernel:release(),node:process.version,blood:exec('blood',['--version'],{encoding:'utf8'}).trim(),npm:'3.1.0',results},null,2))
} finally {rmSync(dir,{recursive:true,force:true})}
