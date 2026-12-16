// /admin/books/banking/lines/[id] · one bank line: code it, match it, flag a
// personal transfer, attach receipts.

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatCents } from '@/lib/finance/money'
import { CATEGORY_LABELS, CLASSIFICATION_LABELS, categoriesFor, type BankCategory, type PersonalClassification } from '@/lib/finance/banking'
import { canEnter, FUNCTIONAL_CLASSES } from '@/lib/finance/ledger'
import {
  codeBankLine, recordOwnTransfer, matchExistingEntry, unmatchEntry, flagPersonalTransfer,
  classifyPersonalTransfer, uploadSupportDocument,
} from '../../../../actions/banking'
import { loadFinanceContext, loadAccountsAndFunds, firstParam, loadBudgetLineOptions } from '../../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, input, button, quietButton, dangerButton } from '../../../_ui'

export const dynamic = 'force-dynamic'

type Txn = { id: string; bank_account_id: string; posted_on: string; description: string; memo: string | null; amount_cents: number; check_number: string | null }
type Match = { id: string; journal_entry_id: string; bank_category: BankCategory; active: boolean; matched_at: string; ended_at: string | null; end_reason: string | null }
type PT = { id: string; personal_account_id: string | null; person_label: string | null; classification: PersonalClassification | 'unclassified'; purpose: string | null; board_approval_document_id: string | null }
type Doc = { id: string; doc_type: string; file_name: string; status: string }

const ROWS = 4
const CLASSES = Object.keys(CLASSIFICATION_LABELS).filter((k) => k !== 'unclassified') as PersonalClassification[]

export default async function BankLinePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Banking', href: '/admin/books/banking' }, { label: 'Bank line' }]
  if (!role) return <BooksShell title="Bank line" trail={trail} role={role}><NoFinanceAccess /></BooksShell>
  const { data: t } = await supabase.from('vs_fin_bank_transactions')
    .select('id, bank_account_id, posted_on, description, memo, amount_cents, check_number').eq('id', id).maybeSingle()
  if (!t) notFound()
  const txn = t as Txn
  const amount = Number(txn.amount_cents)
  const day = (offset: number) => new Date(Date.parse(txn.posted_on) + offset * 86400000).toISOString().slice(0, 10)
  const [{ data: m }, { data: p }, { data: d }, { data: bank }, { data: personal }, { data: payees }, { data: others }, af] = await Promise.all([
    supabase.from('vs_fin_bank_matches').select('id, journal_entry_id, bank_category, active, matched_at, ended_at, end_reason')
      .eq('bank_transaction_id', id).order('matched_at', { ascending: false }),
    supabase.from('vs_fin_personal_transfers').select('id, personal_account_id, person_label, classification, purpose, board_approval_document_id')
      .eq('bank_transaction_id', id).maybeSingle(),
    supabase.from('vs_fin_documents').select('id, doc_type, file_name, status').eq('bank_transaction_id', id),
    supabase.from('vs_fin_bank_accounts').select('display_name, gl_account_id').eq('id', txn.bank_account_id).maybeSingle(),
    supabase.from('vs_fin_bank_accounts').select('id, display_name, holder_label').eq('ownership', 'personal').order('display_name'),
    supabase.from('vs_fin_payees').select('id, display_name').eq('status', 'active').order('display_name'),
    supabase.from('vs_fin_bank_transactions').select('id, bank_account_id, posted_on, description, amount_cents')
      .eq('amount_cents', -amount).neq('bank_account_id', txn.bank_account_id).gte('posted_on', day(-10)).lte('posted_on', day(10)).limit(20),
    loadAccountsAndFunds(supabase),
  ])
  const budgetLines = await loadBudgetLineOptions(supabase)
  const matches = (m ?? []) as Match[]
  const active = matches.find((x) => x.active)
  const pt = p as PT | null
  const lineDocs = (d ?? []) as Doc[]
  const { accounts, funds } = af
  const activeAccounts = accounts.filter((a) => a.is_active && a.id !== bank?.gl_account_id)
  const activeFunds = funds.filter((x) => x.status === 'active')
  const unrestricted = activeFunds.find((x) => x.name.toLowerCase().includes('unrestricted'))
  let entry: { id: string; entry_number: number; status: string; reversed_by_entry_id: string | null } | null = null
  if (active) {
    const { data } = await supabase.from('vs_fin_journal_entries').select('id, entry_number, status, reversed_by_entry_id').eq('id', active.journal_entry_id).maybeSingle()
    entry = data
  }
  let ptDocs: Doc[] = []
  let ptProblems: string[] = []
  if (pt) {
    const [docs, probs] = await Promise.all([
      supabase.from('vs_fin_documents').select('id, doc_type, file_name, status').eq('personal_transfer_id', pt.id),
      supabase.rpc('vs_fin_personal_transfer_problems', { p_id: pt.id }),
    ])
    ptDocs = (docs.data ?? []) as Doc[]
    ptProblems = (probs.data ?? []) as string[]
  }
  const otherIds = ((others ?? []) as { id: string }[]).map((x) => x.id)
  const { data: takenRows } = otherIds.length
    ? await supabase.from('vs_fin_bank_matches').select('bank_transaction_id').in('bank_transaction_id', otherIds).eq('active', true)
    : { data: [] as { bank_transaction_id: string }[] }
  const taken = new Set(((takenRows ?? []) as { bank_transaction_id: string }[]).map((x) => x.bank_transaction_id))
  const transferOptions = ((others ?? []) as { id: string; posted_on: string; description: string; amount_cents: number }[]).filter((x) => !taken.has(x.id))
  const stale = active && entry && (entry.status === 'rejected' || entry.reversed_by_entry_id)
  const free = !active || stale
  const here = '/admin/books/banking/lines/' + id
  const enter = canEnter(role)

  return (
    <BooksShell title={'Bank line · ' + formatCents(amount)} trail={trail} role={role} msg={firstParam(sp.msg)} error={firstParam(sp.error)}>
      <section style={box}>
        <p style={{ margin: 0 }}><strong>{bank?.display_name}</strong> · {txn.posted_on} · {txn.description}{txn.memo ? ' · ' + txn.memo : ''}{txn.check_number ? ' · check ' + txn.check_number : ''}</p>
        <p style={{ marginBottom: 0 }}><Link href={'/admin/books/banking/' + txn.bank_account_id + '?month=' + txn.posted_on.slice(0, 7)}>Back to the month</Link></p>
      </section>

      {active && entry ? (
        <section style={box}>
          <p style={{ marginTop: 0 }}>Coded as <strong>{CATEGORY_LABELS[active.bank_category]}</strong> in <Link href={'/admin/books/entries/' + entry.id}>entry #{entry.entry_number}</Link> ({entry.status.replace('_', ' ')}{entry.reversed_by_entry_id ? ', reversed' : ''}).</p>
          {stale ? <p>That entry no longer counts. Code the line again below.</p> : null}
          {enter && !stale ? (
            <form action={unmatchEntry} style={{ display: 'flex', gap: 8 }}>
              <input type="hidden" name="txn_id" value={id} /><input type="hidden" name="entry_id" value={entry.id} />
              <input style={{ ...input, width: 280 }} name="reason" placeholder="Why end this match?" required aria-label="Reason" />
              <button style={dangerButton}>End match</button>
            </form>) : null}
        </section>) : null}

      {enter && free ? (
        <>
          <form action={codeBankLine} style={box}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>Code this line</h2>
            <input type="hidden" name="txn_id" value={id} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <label style={{ fontSize: 13 }}>What is it?<select style={input} name="category" required defaultValue="">
                <option value="" disabled>Choose</option>
                {categoriesFor(amount).map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select></label>
              <label style={{ fontSize: 13 }}>Memo<input style={input} name="memo" defaultValue={txn.description} /></label>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>{amount < 0 ? 'Paid for (account)' : 'Received for (account)'}</th><th style={th}>Fund</th><th style={th}>Amount</th><th style={th}>Expense class</th><th style={th}>Grant budget line</th><th style={th}>Payee</th><th style={th}>Note</th></tr></thead>
              <tbody>{Array.from({ length: ROWS }, (_, i) => (
                <tr key={i}>
                  <td style={td}><select style={input} name={'account_' + i} defaultValue="" aria-label={'Line ' + (i + 1) + ' account'}><option value=""></option>
                    {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></td>
                  <td style={td}><select style={input} name={'fund_' + i} defaultValue={i === 0 ? unrestricted?.id ?? '' : ''} aria-label={'Line ' + (i + 1) + ' fund'}><option value=""></option>
                    {activeFunds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>
                  <td style={{ ...td, width: 110 }}><input style={input} name={'amount_' + i} defaultValue={i === 0 ? (Math.abs(amount) / 100).toFixed(2) : ''} inputMode="decimal" aria-label={'Line ' + (i + 1) + ' amount'} /></td>
                  <td style={{ ...td, width: 130 }}><select style={input} name={'class_' + i} defaultValue="" aria-label={'Line ' + (i + 1) + ' class'}><option value=""></option>
                    {FUNCTIONAL_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select></td>
                  <td style={td}><select style={input} name={'budget_' + i} defaultValue="" aria-label={'Line ' + (i + 1) + ' grant budget line'}><option value="">None</option>
                    {budgetLines.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></td>
                  <td style={td}><select style={input} name={'payee_' + i} defaultValue="" aria-label={'Line ' + (i + 1) + ' payee'}><option value="">Unknown</option>
                    {((payees ?? []) as { id: string; display_name: string }[]).map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select></td>
                  <td style={td}><input style={input} name={'desc_' + i} aria-label={'Line ' + (i + 1) + ' note'} /></td>
                </tr>))}</tbody>
            </table>
            <p style={{ fontSize: 13, color: '#6B6475' }}>The bank side is added for you, split by fund. This creates a draft entry that you submit for approval. Leave the payee as Unknown if it is not known.</p>
            <button style={button}>Create draft entry</button>
          </form>

          <form action={recordOwnTransfer} style={box}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>Transfer between our accounts</h2>
            <input type="hidden" name="txn_id" value={id} />
            {transferOptions.length === 0 ? <p style={{ fontSize: 14 }}>No matching {amount < 0 ? 'money-in' : 'money-out'} line of the same amount on our other accounts within 10 days. If the receiving account is not ours or not known, code this line as a transfer to an account not yet named.</p> : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
                <label style={{ fontSize: 13 }}>Other side<select style={{ ...input, width: 360 }} name="other_txn_id" required defaultValue="">
                  <option value="" disabled>Choose</option>
                  {transferOptions.map((x) => <option key={x.id} value={x.id}>{x.posted_on} · {x.description} · {formatCents(Number(x.amount_cents))}</option>)}</select></label>
                <label style={{ fontSize: 13 }}>Fund<select style={input} name="fund_id" required defaultValue={unrestricted?.id ?? ''}>
                  {activeFunds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                <label style={{ fontSize: 13 }}>Memo<input style={input} name="memo" /></label>
                <button style={button}>Record transfer</button>
              </div>)}
          </form>

          <form action={matchExistingEntry} style={{ ...box, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <h2 style={{ margin: 0, fontSize: 18, width: '100%' }}>Or match an entry already entered</h2>
            <input type="hidden" name="txn_id" value={id} />
            <label style={{ fontSize: 13 }}>Entry #<input style={{ ...input, width: 110 }} name="entry_number" inputMode="numeric" required /></label>
            <label style={{ fontSize: 13 }}>What is it?<select style={input} name="category" required defaultValue="">
              <option value="" disabled>Choose</option>{categoriesFor(amount).map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select></label>
            <button style={quietButton}>Match</button>
          </form>
        </>) : null}

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Personal-account transfer</h2>
        {!pt ? (enter ? (
          <form action={flagPersonalTransfer} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <input type="hidden" name="txn_id" value={id} />
            <label style={{ fontSize: 13 }}>Personal account<select style={input} name="personal_account_id" defaultValue="">
              <option value="">Not identified</option>
              {((personal ?? []) as { id: string; display_name: string }[]).map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>
            <label style={{ fontSize: 13 }}>Whose (if known)<input style={input} name="person_label" /></label>
            <button style={quietButton}>Flag as personal transfer</button>
          </form>) : <p style={{ fontSize: 14 }}>Not flagged.</p>) : (
          <div style={{ fontSize: 14 }}>
            <p style={{ marginTop: 0 }}>Classified as <strong>{CLASSIFICATION_LABELS[pt.classification]}</strong>{pt.purpose ? ' · ' + pt.purpose : ''}</p>
            {ptProblems.length ? <ul>{ptProblems.map((x) => <li key={x}>{x}</li>)}</ul> : <p>Nothing else is needed.</p>}
            {enter ? (
              <form action={classifyPersonalTransfer} style={{ display: 'grid', gap: 8, maxWidth: 560 }}>
                <input type="hidden" name="txn_id" value={id} /><input type="hidden" name="personal_transfer_id" value={pt.id} />
                <label style={{ fontSize: 13 }}>Classification<select style={input} name="classification" required defaultValue={pt.classification === 'unclassified' ? '' : pt.classification}>
                  <option value="" disabled>Choose</option>{CLASSES.map((c) => <option key={c} value={c}>{CLASSIFICATION_LABELS[c]}</option>)}</select></label>
                <label style={{ fontSize: 13 }}>Written purpose<input style={input} name="purpose" defaultValue={pt.purpose ?? ''} required /></label>
                <label style={{ fontSize: 13 }}>Board approval (for an advance or loan)<select style={input} name="board_document_id" defaultValue={pt.board_approval_document_id ?? ''}>
                  <option value="">None</option>{ptDocs.filter((x) => x.doc_type === 'board_approval').map((x) => <option key={x.id} value={x.id}>{x.file_name} ({x.status.replace('_', ' ')})</option>)}</select></label>
                <div><button style={button}>Save classification</button></div>
              </form>) : null}
            <h3 style={{ fontSize: 15 }}>Receipts and approvals for this transfer</h3>
            <ul>{ptDocs.map((x) => <li key={x.id}>{x.file_name} ({x.doc_type.replace('_', ' ')}, {x.status.replace('_', ' ')})</li>)}</ul>
            {enter ? (
              <form action={uploadSupportDocument} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
                <input type="hidden" name="owner" value="personal_transfer" /><input type="hidden" name="owner_id" value={pt.id} /><input type="hidden" name="back" value={here} />
                <label style={{ fontSize: 13 }}>Type<select style={input} name="doc_type" defaultValue="receipt">
                  <option value="receipt">Receipt</option><option value="invoice">Invoice</option><option value="board_approval">Board approval</option></select></label>
                <input type="file" name="file" accept="application/pdf,image/*" required aria-label="File" />
                <button style={quietButton}>Attach</button>
              </form>) : null}
          </div>)}
      </section>

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Receipts for this bank line</h2>
        <ul style={{ fontSize: 14 }}>{lineDocs.map((x) => <li key={x.id}>{x.file_name} ({x.doc_type}, {x.status.replace('_', ' ')})</li>)}</ul>
        {lineDocs.length === 0 ? <p style={{ fontSize: 14, color: '#6B6475' }}>None attached. A receipt on the entry, the check, or a lease on the payee's file also counts.</p> : null}
        {enter ? (
          <form action={uploadSupportDocument} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <input type="hidden" name="owner" value="bank_line" /><input type="hidden" name="owner_id" value={id} /><input type="hidden" name="back" value={here} />
            <label style={{ fontSize: 13 }}>Type<select style={input} name="doc_type" defaultValue="receipt">
              <option value="receipt">Receipt</option><option value="invoice">Invoice</option><option value="payment_agreement">Payment agreement</option><option value="other">Other</option></select></label>
            <input type="file" name="file" accept="application/pdf,image/*" required aria-label="File" />
            <button style={quietButton}>Attach</button>
          </form>) : null}
      </section>

      {matches.some((x) => !x.active) ? (
        <section style={box}>
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Earlier matches</h2>
          <ul style={{ fontSize: 14 }}>{matches.filter((x) => !x.active).map((x) => <li key={x.id}>{x.matched_at.slice(0, 10)} to <Link href={'/admin/books/entries/' + x.journal_entry_id}>an entry</Link>, ended {x.ended_at?.slice(0, 10)}: {x.end_reason}</li>)}</ul>
        </section>) : null}
    </BooksShell>
  )
}
