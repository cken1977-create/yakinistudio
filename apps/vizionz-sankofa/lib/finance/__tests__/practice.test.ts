import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  LESSONS, initialState, reduce, bookBalance, reconDifference, closeBlockers, monthLines, practiceText,
  STATEMENT_ENDING_CENTS, OPENING_CENTS, type PState,
} from '../practice'

function run(s: PState, actions: Parameters<typeof reduce>[1][]): PState {
  return actions.reduce(reduce, s)
}

test('every lesson can be finished with its own steps, from fresh sample data', () => {
  for (const lesson of LESSONS) {
    let s = lesson.start(initialState())
    for (const step of lesson.steps) {
      if (!step.done) continue
      assert.ok(step.auto && step.auto.length, lesson.id + '/' + step.id + ' needs a Show me action')
      assert.ok(step.target, lesson.id + '/' + step.id + ' needs something to point at')
      s = run(s, step.auto!)
      assert.equal(s.error, undefined, lesson.id + '/' + step.id + ': ' + s.error)
      assert.equal(step.done(s), true, lesson.id + '/' + step.id + ' did not finish')
    }
  }
})

test('lessons can be taken in any order, one after another', () => {
  let s = initialState()
  for (const lesson of [...LESSONS].reverse().concat(LESSONS)) {
    s = lesson.start(s)
    for (const step of lesson.steps) if (step.done) { s = run(s, step.auto!); assert.equal(step.done(s), true, lesson.id + '/' + step.id) }
  }
})

test('the sample bank statement balances once every line is cleared', () => {
  const s = LESSONS.find((l) => l.id === 'reconcile')!.start(initialState())
  assert.equal(monthLines(s).length, 7)
  assert.equal(bookBalance(s), STATEMENT_ENDING_CENTS)
  assert.equal(monthLines(s).reduce((t, l) => t + l.amountCents, OPENING_CENTS), STATEMENT_ENDING_CENTS)
  const wrong = run(s, [{ t: 'reconInput', value: '11,200.00' }, { t: 'prepareRecon' }])
  assert.notEqual(reconDifference(wrong), 0)
  const signed = run(wrong, [{ t: 'who', who: 'khadijah' }, { t: 'signOff' }])
  assert.equal(signed.recon.status, 'prepared', 'a reconciliation that is off cannot be signed off')
})

test('the practice copy keeps the real rules: approvals, sign-off and close', () => {
  let s = LESSONS.find((l) => l.id === 'approve')!.start(initialState())
  s = run(s, [{ t: 'who', who: 'carly' }, { t: 'go', screen: 'entry', entryId: 'e104' }, { t: 'approve' }])
  assert.equal(s.entries.find((e) => e.id === 'e104')!.status, 'pending_approval', 'an enterer cannot approve')
  s = run(s, [{ t: 'who', who: 'khadijah' }, { t: 'reject' }])
  assert.equal(s.entries.find((e) => e.id === 'e104')!.status, 'pending_approval', 'sending back needs a note')
  let r = LESSONS.find((l) => l.id === 'reconcile')!.start(initialState())
  r = run(r, [{ t: 'who', who: 'khadijah' }, { t: 'reconInput', value: '11209.42' }, { t: 'prepareRecon' }, { t: 'signOff' }])
  assert.equal(r.recon.status, 'prepared', 'whoever prepared it cannot sign it off')
  const fresh = initialState()
  assert.ok(closeBlockers(fresh).length > 0)
  const c = run({ ...fresh, who: 'khadijah' }, [{ t: 'closeMonth' }])
  assert.equal(c.month.closed, false, 'a month with open items cannot close')
  const draft = run(LESSONS.find((l) => l.id === 'code-expense')!.start(initialState()), [{ t: 'go', screen: 'line', lineId: 'L2' }, { t: 'codeField', field: 'category', value: 'expense' }, { t: 'codeField', field: 'accountId', value: 'client-rent' }, { t: 'codeField', field: 'fundId', value: 'housing' }, { t: 'createDraft' }])
  assert.match(draft.error ?? '', /expense class/)
  assert.match(draft.error ?? '', /budget line/)
})

test('lesson words are plain, unique and name no vendors or abbreviations', () => {
  const ids = LESSONS.map((l) => l.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(LESSONS.length >= 8)
  for (const l of LESSONS) {
    const sids = l.steps.map((x) => x.id)
    assert.equal(new Set(sids).size, sids.length, l.id)
    assert.ok(l.steps.length >= 4 && l.steps.length <= 14, l.id)
    for (const st of l.steps) assert.ok(st.body.length <= 320, l.id + '/' + st.id + ' is too long to read comfortably')
  }
  const ui = readFileSync(join(__dirname, '..', '..', '..', 'app', 'admin', 'books', 'practice', 'Practice.tsx'), 'utf8')
  for (const words of [practiceText(), ui]) {
    assert.doesNotMatch(words, /\bVS\b/)
    assert.doesNotMatch(words, /supabase|vercel|stripe|twilio|wells fargo|first national/i)
    assert.doesNotMatch(words, /women with vizionz/i)
  }
})

test('every spotlight target exists on the practice screens', () => {
  const ui = readFileSync(join(__dirname, '..', '..', '..', 'app', 'admin', 'books', 'practice', 'Practice.tsx'), 'utf8')
  for (const l of LESSONS) for (const st of l.steps) {
    if (!st.target) continue
    const t = st.target
    const literal = ui.includes("tour('" + t + "')")
    const dynamic = /^(open-L\d|entry-\d+|payee-[a-z]+|check-\d+-(front|back)|nav-[a-z]+|who-(carly|khadijah))$/.test(t)
    assert.ok(literal || dynamic, l.id + '/' + st.id + ': no target ' + t)
  }
})
