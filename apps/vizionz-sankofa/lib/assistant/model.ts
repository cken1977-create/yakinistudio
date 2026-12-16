// VIZIONZ SANKOFA · Admin assistant · asking the AI for a draft
//
// Uses the same AI provider and key as Intelligence (Anthropic, ANTHROPIC_API_KEY)
// and the same privacy filter: the person's words and the record lists are
// swapped for stand-in tokens before anything leaves, and swapped back after.
// The AI only returns a draft. It has no tools that write anything.

import Anthropic from '@anthropic-ai/sdk'
import { PiiVault } from '@/lib/intelligence/pii'
import { RECORD_KINDS, type AssistantDraft, type BooksLine, type Lists, type RecordKind } from './draft'

export const ASSISTANT_MODEL = 'claude-sonnet-4-6' as const

export type ModelClient = {
  messages: { create: (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message> }
}

let cached: Anthropic | null = null
function client(): Anthropic {
  if (!cached) {
    const apiKey = process.env.ANTHROPIC_API_KEY
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set')
    cached = new Anthropic({ apiKey })
  }
  return cached
}

const str = { type: 'string' } as const

const DRAFT_TOOL: Anthropic.Tool = {
  name: 'propose_record',
  description: 'Return the one record this message describes, or ask a question when it is unclear.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: [...RECORD_KINDS, 'unclear'] },
      fields: {
        type: 'object',
        description: 'Plain string fields for the chosen kind.',
        additionalProperties: str,
      },
      lines: {
        type: 'array',
        description: 'Books lines (books_entry or bill only).',
        items: {
          type: 'object',
          properties: {
            account: str, fund: str, debit: str, credit: str, expense_class: str, budget_line: str, note: str,
          },
        },
      },
      question: { type: 'string', description: 'A short follow-up question if something important is missing or unclear, else empty.' },
      unsure: { type: 'array', items: str, description: 'Anything guessed or uncertain.' },
    },
    required: ['kind', 'fields'],
  },
}

export function systemPrompt(today: string): string {
  return [
    'You help staff of a nonprofit file records in its office system. Staff type or say what happened in plain words.',
    'You NEVER save anything. You only propose ONE draft record, which the staff member will check and confirm.',
    'Today is ' + today + ' (Mountain time). Dates are YYYY-MM-DD. If no date is said, use today for money and notes; for a task with no due date leave due_on empty.',
    'Names, phone numbers and similar details may appear as stand-in tokens like [[PERSON_1]]. Copy tokens exactly as written.',
    '',
    'Pick the kind:',
    '- books_entry: money paid out or received (checks, bills paid, grant deposits, donations received). fields: date, memo, direction (out|in), payee (who was paid or who paid), payment_method (check, debit card, ACH, Zelle, cash...), check_number. lines: a balanced double entry. Money out: debit the expense (or other) account and credit the cash account. Money in: debit the cash account and credit the income account. Amounts in dollars like "250.00".',
    '- bill: a bill received that will be paid later. fields: payee, date, due_date, amount, description, bill_number. lines: expense account, fund, amount in debit.',
    '- payee: add a landlord or vendor folder. fields: name, payee_kind (landlord|vendor|contractor|individual|worker|government|other).',
    '- client_contact: a contact or case note about a client/participant. fields: client, contact_method (in_person|phone|text|email|video|home_visit|court|group_session|referral), content, next_action, next_action_due.',
    '- new_client: a new person becoming a client. fields: first_name, last_name, date_of_birth, phone_primary, email, service_county (bernalillo|lea|other), referral_source, intake_notes.',
    '- task: a to-do or reminder. fields: title, due_on, priority (low|normal|high), notes.',
    '- office_contact: a new person in Contacts (partner, agency, funder, donor, vendor, volunteer). fields: name, contact_kind, organization, email, phone, title, notes.',
    '- organization: a new funder or partner organization. fields: name, relationship_kind (partner|funder|both|agency), type.',
    '- timeline_note: a call, email, meeting or note with a contact, organization, grant or donor (not a client). fields: subject_type, subject, timeline_kind (call|email|meeting|note), summary, details, occurred_on.',
    '- library_document: filing an attached file in the Document Library. fields: title, category, description.',
    '- unclear: you cannot tell what record is meant.',
    '',
    'Rules:',
    '- Never guess a missing amount, client, fund, account or date that changes the record. Leave it empty and put a short, friendly question in "question".',
    '- For accounts and funds, use the codes and names from the lists given. If the right one is not clear, leave it empty and ask.',
    '- Expense lines need expense_class: program, management or fundraising. If not clear, leave it empty.',
    '- Costs charged to a grant fund should name that grant\'s budget_line when the lists show one.',
    '- Do not invent facts that were not said.',
  ].join('\n')
}

function listText(lists: Lists): string {
  const lines: string[] = []
  lines.push('Accounts: ' + lists.accounts.map((a) => a.code + ' ' + a.name).join('; '))
  lines.push('Funds: ' + lists.funds.map((x) => x.name).join('; '))
  lines.push('Grant budget lines: ' + lists.budgetLines.map((x) => x.label).join('; '))
  lines.push('Landlords and vendors: ' + lists.payees.map((x) => x.name).join('; '))
  lines.push('Clients: ' + lists.participants.map((x) => x.name).join('; '))
  lines.push('Contacts: ' + lists.contacts.map((x) => x.name).join('; '))
  lines.push('Organizations: ' + lists.organizations.map((x) => x.name).join('; '))
  lines.push('Grants: ' + lists.grants.map((x) => x.name).join('; '))
  lines.push('Donors: ' + lists.donors.map((x) => x.name).join('; '))
  return lines.join('\n')
}

export type Turn = { role: 'user' | 'assistant'; text: string }

function s(v: unknown, max = 2000): string {
  return typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v) : ''
}

export function parseModelDraft(input: unknown): AssistantDraft {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const kindRaw = s(o.kind)
  const kind = (RECORD_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as RecordKind) : 'unclear'
  const fields: Record<string, string> = {}
  if (o.fields && typeof o.fields === 'object') {
    for (const [k, v] of Object.entries(o.fields as Record<string, unknown>)) {
      if (/^[a-z_]{1,40}$/.test(k)) fields[k] = s(v)
    }
  }
  const lines: BooksLine[] = Array.isArray(o.lines)
    ? (o.lines as Record<string, unknown>[]).slice(0, 10).map((l) => ({
        account: s(l?.account, 200), fund: s(l?.fund, 200), debit: s(l?.debit, 30), credit: s(l?.credit, 30),
        expense_class: s(l?.expense_class, 30), budget_line: s(l?.budget_line, 200), note: s(l?.note, 300),
      }))
    : []
  const unsure = Array.isArray(o.unsure) ? (o.unsure as unknown[]).map((x) => s(x, 300)).filter(Boolean) : []
  return { kind, fields, lines, question: s(o.question, 400), unsure }
}

function restoreDraft(d: AssistantDraft, vault: PiiVault): AssistantDraft {
  const fields: Record<string, string> = {}
  for (const [k, v] of Object.entries(d.fields)) fields[k] = vault.restore(v)
  return {
    kind: d.kind,
    fields,
    lines: d.lines.map((l) => ({
      ...l, account: vault.restore(l.account), fund: vault.restore(l.fund), budget_line: vault.restore(l.budget_line), note: vault.restore(l.note),
    })),
    question: vault.restore(d.question),
    unsure: d.unsure.map((u) => vault.restore(u)),
  }
}

export async function proposeDraft(opts: {
  words: string
  history: Turn[]
  lists: Lists
  today: string
  vault: PiiVault
  client?: ModelClient
}): Promise<AssistantDraft> {
  const { vault } = opts
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: vault.redact('Record lists I can use:\n' + listText(opts.lists)) },
    { role: 'assistant', content: 'Understood. Tell me what happened.' },
    ...opts.history.slice(-8).map((t): Anthropic.MessageParam => ({ role: t.role, content: vault.redact(t.text) })),
    { role: 'user', content: vault.redact(opts.words) },
  ]
  const response = await (opts.client ?? client()).messages.create({
    model: ASSISTANT_MODEL,
    max_tokens: 1500,
    system: systemPrompt(opts.today),
    tools: [DRAFT_TOOL],
    tool_choice: { type: 'tool', name: 'propose_record' },
    messages,
  })
  const block = response.content.find((c): c is Anthropic.ToolUseBlock => c.type === 'tool_use')
  if (!block) return { kind: 'unclear', fields: {}, lines: [], question: '', unsure: [] }
  return restoreDraft(parseModelDraft(block.input), vault)
}
