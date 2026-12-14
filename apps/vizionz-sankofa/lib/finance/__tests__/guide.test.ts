import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { GUIDE_SECTIONS, TRAINING, guideHrefs, guideText } from '../guide'

const APP = join(__dirname, '..', '..', '..', 'app')

/** Does a page exist for this path? Dynamic folders like [id] match any segment. */
function pageExists(href: string): boolean {
  const parts = href.split(/[?#]/)[0].split('/').filter(Boolean)
  let dirs = [APP]
  for (const p of parts) {
    dirs = dirs.flatMap((d) => {
      if (!existsSync(d)) return []
      const kids = readdirSync(d, { withFileTypes: true }).filter((k) => k.isDirectory()).map((k) => k.name)
      return kids.filter((k) => k === p || /^\[[^.\]]+\]$/.test(k)).map((k) => join(d, k))
    })
  }
  return dirs.some((d) => existsSync(join(d, 'page.tsx')))
}

test('the route check itself tells real pages from missing ones', () => {
  assert.equal(pageExists('/admin/books'), true)
  assert.equal(pageExists('/admin/books/grants/abc'), true)
  assert.equal(pageExists('/admin/books/no-such-screen'), false)
  assert.equal(pageExists('/admin/books/reports/cpa-packet'), false) // a download, not a page
})

test('every guide and training link opens a real screen', () => {
  const hrefs = guideHrefs()
  assert.ok(hrefs.length >= 10)
  for (const h of hrefs) {
    assert.match(h, /^\/admin\/books(\/|$)/, h)
    assert.equal(pageExists(h), true, 'no page for ' + h)
  }
})

test('the guide covers each role, the monthly close and the year close', () => {
  const ids = GUIDE_SECTIONS.map((s) => s.id)
  for (const id of ['roles', 'weekly', 'monthly', 'reports', 'year-end']) assert.ok(ids.includes(id), id)
  const roles = GUIDE_SECTIONS.find((s) => s.id === 'roles')!.body.join(' ')
  for (const r of ['Approver', 'Enterer', 'Bookkeeper', 'Reviewer', 'Finance admin']) assert.ok(roles.includes(r), r)
  assert.match(roles, /never approve their own/)
  assert.equal(new Set(ids).size, ids.length)
})

test('risky steps are explained, never practiced', () => {
  const close = TRAINING.find((m) => m.id === 'close')!
  assert.ok(close.steps.length >= 2)
  for (const s of close.steps) assert.equal(s.practice, false, s.id)
  for (const m of TRAINING) for (const s of m.steps) {
    assert.ok(s.check.trim().length > 0 && s.doThis.length > 0, s.id)
    if (s.practice) for (const d of s.doThis) assert.doesNotMatch(d, /^(close|reopen)\b/i, s.id + ': ' + d)
  }
  const stepIds = TRAINING.flatMap((m) => m.steps.map((s) => m.id + '/' + s.id))
  assert.equal(new Set(stepIds).size, stepIds.length)
})

test('no vendor names and no real data in the guide', () => {
  const text = guideText()
  assert.doesNotMatch(text, /supabase|vercel|stripe|twilio|gohighlevel|postgres|next\.?js|plaid|quickbooks|google|microsoft/i)
  assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.\w+/) // emails
  assert.doesNotMatch(text, /\$\s?\d/) // dollar amounts
  assert.doesNotMatch(text, /\d{5,}/) // account, tax ID or phone numbers
  assert.doesNotMatch(text, /\(\d{3}\)|\d{3}-\d{3,4}/) // phone shapes
  assert.doesNotMatch(text, /Women with Vizionz/i)
})
