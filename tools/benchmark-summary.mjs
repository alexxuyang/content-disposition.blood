import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const data = read(process.argv[2])
console.log('## Benchmark · median ns/op')
console.log('Lower is better. Shared runner timings are informational.\n')
console.log(data.cpu, '·', data.blood, '· Node', data.node, '· npm content-disposition@3.1.0')

function row(label, ...values) {
  const cells = values.map(value => {
    if (value === null) return '—'
    assert.ok(Number.isFinite(value) && value > 0, 'Invalid timing for ' + label)
    return value.toFixed(2)
  })
  console.log('|', label, '|', cells.join(' | '), '|')
}

console.log('\n| Case | Blood | npm |')
console.log('|---|---:|---:|')
for (const item of data.results) row(item.id, item.bloodNs, item.nodeNs)
