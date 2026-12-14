'use server'

// Server actions for reports and year-end. They run as the signed-in person,
// so the database decides who may set the fiscal year (finance admin) and who
// may close or reopen a year (approver).

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { FUNDER_KEYS } from '@/lib/funder-reports/funders'

const UUID = /^[0-9a-f-]{36}$/i
function text(fd: FormData, key: string): string {
  const v = fd.get(key)
  return typeof v === 'string' ? v.trim() : ''
}
const cleanError = (m: string | undefined) => (m ?? 'Something went wrong').replace(/^ERROR:\s*/, '')
function back(path: string, kind: 'msg' | 'error', message: string): never {
  revalidatePath('/admin/books', 'layout')
  const sep = path.includes('?') ? '&' : '?'
  redirect(path + sep + kind + '=' + encodeURIComponent(message.slice(0, 600)))
}
async function session() {
  await requireOperatorOrEmployee()
  return createClient()
}
function hub(fd: FormData): string {
  const fy = Number(text(fd, 'fy'))
  return '/admin/books/reports' + (Number.isInteger(fy) && fy >= 2000 && fy <= 2100 ? '?fy=' + fy : '')
}

export async function setFiscalYearStart(fd: FormData): Promise<void> {
  const supabase = await session()
  const month = Number(text(fd, 'month'))
  const after = hub(fd)
  if (!Number.isInteger(month) || month < 1 || month > 12) back(after, 'error', 'Choose the month the fiscal year starts')
  if (text(fd, 'confirmed') !== 'yes') back(after, 'error', 'Tick the box to confirm the start month comes from board or IRS records')
  const { data, error } = await supabase.from('vs_fin_settings').update({ fiscal_year_start_month: month }).eq('id', 1).select('id')
  if (error) back(after, 'error', cleanError(error.message))
  if (!data?.length) back(after, 'error', 'Only a finance admin can set the fiscal year')
  back(after, 'msg', 'Fiscal year start saved')
}

export async function closeFiscalYear(fd: FormData): Promise<void> {
  const supabase = await session()
  const fy = Number(text(fd, 'fy'))
  const after = hub(fd)
  if (text(fd, 'confirm') !== 'CLOSE') back(after, 'error', 'Type CLOSE to confirm')
  const { error } = await supabase.rpc('vs_fin_close_year', { p_fy: fy, p_note: text(fd, 'note') || null })
  if (error) back(after, 'error', cleanError(error.message))
  back(after, 'msg', 'FY ' + fy + ' is closed and locked')
}

export async function reopenFiscalYear(fd: FormData): Promise<void> {
  const supabase = await session()
  const fy = Number(text(fd, 'fy'))
  const after = hub(fd)
  const { error } = await supabase.rpc('vs_fin_reopen_year', { p_fy: fy, p_reason: text(fd, 'reason') })
  if (error) back(after, 'error', cleanError(error.message))
  back(after, 'msg', 'FY ' + fy + ' reopened. Close it again when the change is done.')
}

export async function setAwardFunderReport(fd: FormData): Promise<void> {
  const supabase = await session()
  const award = text(fd, 'award_id')
  const key = text(fd, 'funder_report_key')
  const after = '/admin/books/reports/packets/' + award + (text(fd, 'qs') ? '?' + text(fd, 'qs').replace(/[^A-Za-z0-9=&_-]/g, '') : '')
  if (!UUID.test(award)) back('/admin/books/reports', 'error', 'Unknown award')
  if (key && !(FUNDER_KEYS as readonly string[]).includes(key)) back(after, 'error', 'Choose a funder report')
  const { data, error } = await supabase.from('vs_fin_awards').update({ funder_report_key: key || null }).eq('id', award).select('id')
  if (error) back(after, 'error', cleanError(error.message))
  if (!data?.length) back(after, 'error', 'Your finance role cannot change awards')
  back(after, 'msg', 'Program report for this packet saved')
}
