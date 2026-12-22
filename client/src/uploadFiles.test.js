import assert from 'node:assert/strict'
import test from 'node:test'
import { uploadProblem } from './uploadFiles.js'

test('one CSV or Excel file is accepted', () => {
  for (const name of ['P3M.csv', 'day.XLSX', 'old.xls']) assert.equal(uploadProblem([{ name, size: 10 }]), '')
})

test('anything else is explained', () => {
  assert.match(uploadProblem([]), /not a file/)
  assert.match(uploadProblem([{ name: 'a.csv', size: 1 }, { name: 'b.csv', size: 1 }]), /one file/)
  assert.match(uploadProblem([{ name: 'photo.png', size: 1 }]), /Only CSV/)
  assert.match(uploadProblem([{ name: 'a.csv', size: 11 * 1024 * 1024 }]), /too big/)
})
