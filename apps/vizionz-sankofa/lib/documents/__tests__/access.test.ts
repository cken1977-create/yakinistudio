import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canManageLibrary, canProcessStatus } from '../access'

test('executives and operators can manage the Document Library', () => {
  assert.equal(canManageLibrary('executive'), true)
  assert.equal(canManageLibrary('operator'), true)
})

test('case managers, read-only leadership and accounts with no role cannot', () => {
  assert.equal(canManageLibrary('case_manager'), false)
  assert.equal(canManageLibrary('leadership_readonly'), false)
  assert.equal(canManageLibrary(null), false)
  assert.equal(canManageLibrary(undefined), false)
  assert.equal(canManageLibrary(''), false)
})

test('pending and error documents can be sent for processing; others cannot', () => {
  assert.equal(canProcessStatus('pending'), true)
  assert.equal(canProcessStatus('error'), true)
  assert.equal(canProcessStatus('processing'), false)
  assert.equal(canProcessStatus('ready'), false)
  assert.equal(canProcessStatus(null), false)
})

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('the process route checks the executive or operator access role and answers 403 otherwise', () => {
  const src = read('../../../app/api/admin/documents/[id]/process/route.ts')
  assert.match(src, /canManageLibrary\(getAccessRole\(user\)\)/)
  assert.match(src, /status: 403/)
  assert.doesNotMatch(src, /requireOperator\(\)/)
})

test('every Document Library server action checks the executive or operator access role', () => {
  const src = read('../../../app/admin/actions/documents.ts')
  for (const name of ['registerUploadedDocuments', 'generateUploadPath', 'updateDocumentMetadata', 'deleteDocument']) {
    const start = src.indexOf('export async function ' + name)
    assert.ok(start >= 0, name)
    const body = src.slice(start, start + 400)
    assert.match(body, /requireLibraryManager\(\)/, name)
  }
  assert.match(src, /if \(!canManageLibrary\(getAccessRole\(user\)\)\)/)
})

test('the Documents page offers processing only to executives and operators, for pending and error files', () => {
  const page = read('../../../app/admin/documents/page.tsx')
  assert.match(page, /canProcess=\{canProcess\}/)
  assert.match(page, /canManageLibrary\(getAccessRole\(user\)\)/)
  const row = read('../../../app/admin/documents/DocumentRow.tsx')
  assert.match(row, /canProcess && doc\.processing_status === 'pending'/)
  assert.match(row, /canProcess && doc\.processing_status === 'error'/)
  assert.match(row, /Process now/)
})
