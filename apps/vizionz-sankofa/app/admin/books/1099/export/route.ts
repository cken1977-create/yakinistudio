// Year-end 1099 worksheet (CSV). Runs as the signed-in person; the database
// refuses anyone without finance access. Tax IDs are masked.

import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { createClient } from '@/lib/supabase/server'
import { build1099Csv, type Tracker1099Row } from '@/lib/finance/payee-links'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  await requireOperatorOrEmployee()
  const supabase = await createClient()
  const y = Number(new URL(request.url).searchParams.get('year'))
  const thisYear = new Date().getFullYear()
  if (!Number.isInteger(y) || y < 2000 || y > thisYear + 1) return new Response('Choose a year', { status: 400 })
  const { data, error } = await supabase.rpc('vs_fin_1099_tracker', { p_year: y })
  if (error) return new Response('Not allowed', { status: 403 })
  const csv = build1099Csv(y, (data ?? []) as Tracker1099Row[])
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="vs-1099-worksheet-' + y + '.csv"',
      'Cache-Control': 'no-store',
    },
  })
}
