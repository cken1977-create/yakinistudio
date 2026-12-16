// VIZIONZ SANKOFA · Yakini Intelligence · Tool registry (Wave 3.4)
//
// LAYER 2 ARCHITECTURE: every new data source the operator wants Yakini
// Intelligence to read is added as one entry in TOOL_REGISTRY below. No
// other code changes. The orchestrator iterates over the registry and
// hands tool definitions to Anthropic; when Anthropic returns a tool_use
// block, executeTool() dispatches by name.
//
// Currently ships with two tools:
//   - search_documents: RAG over vs_document_chunks (Wave 3.3a substrate)
//   - query_intakes: structured query over intake_requests (Wave 2 substrate)
//
// Future tools to add as needed:
//   - query_donors (Wave 3.5)
//   - query_programs (Wave 3.6)
//   - query_media (Wave 1.5 photos/videos with captions)
//   - query_calendar (when calendar substrate exists)
// Each future tool is ~30-60 minutes of work and a single registry entry.

import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import type { VsAccessRole } from '@/lib/supabase/auth'
import { retrieveChunks, type RetrievedChunk } from './retrieve'
import { formatDateValue } from '@/lib/format/datetime'
import { withRoster } from '@/lib/participants/roster'
import { canUseTool, canSeeDocCategory, scopedToCaseload, TOOL_ROLES } from '@/lib/kupenda/access'
import {
  countClientRecords, programsOverview, organizationsOverview, booksOverview, bankActivity,
  awardsAndGrants, historyArchiveOverview, upcomingDeadlines, CLIENT_RECORDS,
} from '@/lib/kupenda/record-tools'

// ─── Per-request context (pilot protection) ──────────────────────────────

export type ToolContext = {
  /** RLS-scoped client for the signed-in user: case managers only ever
   *  get their own caseload back. */
  supabase: SupabaseClient
  role: VsAccessRole
  /** Participant-data tools are only offered to the AI provider once a
   *  BAA with zero data retention is signed (env VS_AI_BAA_SIGNED=true). */
  baaSigned: boolean
  /** The signed-in user's id (case managers' intake scope). */
  userId?: string
  /** Today in Mountain time, for "counted on" lines. */
  today?: string
}

/** Strip characters that would break out of a PostgREST or() filter. */
function safeSearch(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const cleaned = v.replace(/[,()*%\\:"']/g, ' ').trim().slice(0, 80)
  return cleaned || null
}

// ─── Citation type — surfaces to UI ──────────────────────────────────────

export type Citation = {
  source_type: 'document' | 'intake' | 'donor' | 'participant' | 'records'
  // For counted-from-records citations
  record_label?: string
  href?: string
  // For document citations
  document_id?: string
  document_title?: string
  document_file_name?: string
  source_ref?: string | null
  chunk_index?: number
  similarity?: number
  // For intake citations
  intake_id?: string
  intake_label?: string  // e.g. "Smith family — housing request"
  // For donor citations
  donor_id?: string
  donor_label?: string
  // For participant citations
  participant_id?: string
  participant_label?: string
}

// ─── Tool result shape ───────────────────────────────────────────────────

export type ToolResult = {
  content: string         // what Anthropic sees
  citations: Citation[]   // what surfaces to UI
  ok: boolean
  error?: string
}

// ─── Anthropic tool definition shape ─────────────────────────────────────

export type AnthropicToolDefinition = {
  name: string
  description: string
  input_schema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
}

// ─── Tool registry ───────────────────────────────────────────────────────

type ToolHandler = (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>

type ToolEntry = {
  definition: AnthropicToolDefinition
  handler: ToolHandler
  /** Swap stand-in tokens back to real values before running the tool.
   *  Must be false for tools that forward their input to an outside
   *  provider (search_documents embeds its query with OpenAI). */
  restoreInputs: boolean
  /** Reads participant / intake data: hidden until a BAA is signed. */
  participantData: boolean
  roles: VsAccessRole[]
}

const ALL_ROLES: VsAccessRole[] = ['executive', 'operator', 'case_manager', 'leadership_readonly']

const TOOL_REGISTRY: Record<string, ToolEntry> = {
  search_documents: {
    definition: {
      name: 'search_documents',
      description:
        'Search the organization\'s document library for information. Use this when ' +
        'the question is about the organization\'s history, mission, programs, policies, ' +
        'board minutes, grant applications, financials, narratives, or any other content ' +
        'that lives in uploaded documents. Returns the most relevant excerpts with source ' +
        'attribution. Always prefer this tool when the question could be answered from ' +
        'organizational documents.',
      input_schema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description:
              'A natural-language search query. Rephrase the user\'s question into ' +
              'specific keywords or concepts that would appear in relevant documents.',
          },
          k: {
            type: 'number',
            description: 'Number of top results to return. Defaults to 5.',
          },
        },
        required: ['query'],
      },
    },
    handler: searchDocuments,
    restoreInputs: false,
    participantData: false,
    roles: ALL_ROLES,
  },

  query_intakes: {
    definition: {
      name: 'query_intakes',
      description:
        'Query the intake requests (get-help form) from people seeking help. Use this when the ' +
        'question is about who has requested services, intake volume, recent intakes, ' +
        'or patterns in family needs. Returns up to 20 matching intake records with ' +
        'summary information. Use this for questions like "how many families requested ' +
        'help this month?", "what kinds of needs are coming in?", or "any new intakes?".',
      input_schema: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            description:
              'Optional filter by intake status. Common values: "new", "in_progress", ' +
              '"contacted", "completed", "archived". Omit to include all statuses.',
          },
          search: {
            type: 'string',
            description:
              'Optional keyword to search within intake content (name, request summary, ' +
              'needs). Case-insensitive partial match. Omit for no keyword filtering.',
          },
          since_days: {
            type: 'number',
            description:
              'Optional: only return intakes created in the last N days. Omit for all time.',
          },
        },
      },
    },
    handler: queryIntakes,
    restoreInputs: true,
    participantData: true,
    roles: ALL_ROLES,
  },

  query_participants: {
    definition: {
      name: 'query_participants',
      description:
        'Look up participants (clients) the asker is allowed to see: stage in the ' +
        'client flow, status, returning-client flag, last contact and next action. ' +
        'Use for questions about a specific client, a caseload, who is stuck in a ' +
        'stage, or who has not been contacted recently. Names in results appear as ' +
        'stand-in tokens; refer to people by those tokens.',
      input_schema: {
        type: 'object',
        properties: {
          search: { type: 'string', description: 'Optional name to look for (a stand-in token is fine).' },
          stage: {
            type: 'string',
            description:
              'Optional client-flow stage: intake, review, consent_signed, enrolled, ' +
              'receiving_services, readiness_evaluation, certified, exited.',
          },
          no_contact_days: { type: 'number', description: 'Optional: only clients with no logged contact in this many days.' },
          returning_only: { type: 'boolean', description: 'Optional: only returning clients.' },
        },
      },
    },
    handler: queryParticipants,
    restoreInputs: true,
    participantData: true,
    roles: ALL_ROLES,
  },

  query_donors: {
    definition: {
      name: 'query_donors',
      description:
        'Query the donor records — the people, families, foundations, and ' +
        'organizations who give to the organization. Use this when the question ' +
        'is about who has donated, donation patterns, recurring givers, lapsed ' +
        'donors, lifetime giving totals, or any donor demographic. Returns up to ' +
        '20 matching donors with summary information including lifetime giving ' +
        'and last gift date. Examples: "Who are our top donors this year?", ' +
        '"Who has not given in over a year?", "How many recurring donors do we ' +
        'have?". Operator-private notes are excluded from results.',
      input_schema: {
        type: 'object',
        properties: {
          status: { type: 'string', description: 'Optional filter by donor status. Values: "active", "lapsed", "declined_contact", "deceased".' },
          donor_type: { type: 'string', description: 'Optional filter by donor type. Values: "individual", "family", "foundation", "corporation", "anonymous".' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Optional filter by tags. Donors with ANY of the provided tags are returned.' },
          min_lifetime_dollars: { type: 'number', description: 'Optional: only return donors whose lifetime giving meets or exceeds this dollar amount.' },
          recurring: { type: 'boolean', description: 'Optional: if true, only return donors flagged as recurring.' },
          last_gift_within_days: { type: 'number', description: 'Optional: only return donors whose last gift was within this many days.' },
          search: { type: 'string', description: 'Optional keyword search within donor name and email.' },
        },
      },
    },
    handler: queryDonors,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.query_donors,
  },

  // ─── Kupenda record tools (counted in code; see lib/kupenda/record-tools) ──

  count_client_records: {
    definition: {
      name: 'count_client_records',
      description:
        'Count client work from the records: clients (participants), enrollments, case notes, services delivered, ' +
        'assessments, client documents, or Get Help requests (intakes). Returns totals with breakdowns by year, program, ' +
        'service type, status and county. No names. Use for any "how many" or "how much" question about clients or services. ' +
        'Case managers only ever get their own assigned clients.',
      input_schema: {
        type: 'object',
        properties: {
          record: { type: 'string', enum: [...CLIENT_RECORDS], description: 'Which records to count.' },
          year: { type: 'number', description: 'Optional calendar year, e.g. 2024.' },
          program: { type: 'string', description: 'Optional program name to filter enrollments.' },
        },
        required: ['record'],
      },
    },
    handler: countClientRecords as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.count_client_records,
  },

  programs_overview: {
    definition: {
      name: 'programs_overview',
      description: 'List the programs and their cohorts from the records: descriptions, who they serve, eligibility, cohort dates, status, capacity and enrollment counts.',
      input_schema: { type: 'object', properties: { program: { type: 'string', description: 'Optional program name to focus on.' } } },
    },
    handler: programsOverview as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.programs_overview,
  },

  organizations_overview: {
    definition: {
      name: 'organizations_overview',
      description: 'Funders, partners and agencies in the records: counts by relationship and type, names, and follow-ups due.',
      input_schema: { type: 'object', properties: { search: { type: 'string', description: 'Optional part of an organization name.' } } },
    },
    handler: organizationsOverview as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.organizations_overview,
  },

  books_overview: {
    definition: {
      name: 'books_overview',
      description: 'Executive only. The Books: chart of accounts, funds, journal entries by status, bills and unpaid totals, landlord and vendor folders.',
      input_schema: { type: 'object', properties: {} },
    },
    handler: booksOverview as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.books_overview,
  },

  bank_activity: {
    definition: {
      name: 'bank_activity',
      description: 'Executive only. Imported bank activity: accounts, money in and out by month or year, money out by category, and transactions matching a word or check number.',
      input_schema: {
        type: 'object',
        properties: {
          year: { type: 'number', description: 'Optional calendar year.' },
          month: { type: 'number', description: 'Optional month 1-12 (with year).' },
          search: { type: 'string', description: 'Optional word in the description, category, or a check number.' },
        },
      },
    },
    handler: bankActivity as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.bank_activity,
  },

  awards_and_grants: {
    definition: {
      name: 'awards_and_grants',
      description: 'Executive only. Funding awards in the Books and the Grants list: funder, amount, period, status and report dates.',
      input_schema: { type: 'object', properties: {} },
    },
    handler: awardsAndGrants as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.awards_and_grants,
  },

  history_archive_overview: {
    definition: {
      name: 'history_archive_overview',
      description: 'Executive only. Counts of the archived history records (2016 onward) by year, program and record type, optionally only records mentioning a word. Counts only.',
      input_schema: { type: 'object', properties: { search: { type: 'string', description: 'Optional word to look for.' } } },
    },
    handler: historyArchiveOverview as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.history_archive_overview,
  },

  upcoming_deadlines: {
    definition: {
      name: 'upcoming_deadlines',
      description: 'Executive only. Dated items coming up or past due: grant applications and reports, bills, award period ends, partner follow-ups and My Day tasks.',
      input_schema: { type: 'object', properties: { days: { type: 'number', description: 'How many days ahead (default 60).' } } },
    },
    handler: upcomingDeadlines as unknown as ToolHandler,
    restoreInputs: true,
    participantData: false,
    roles: TOOL_ROLES.upcoming_deadlines,
  },
}

// ─── Public interface ────────────────────────────────────────────────────

function allowed(entry: ToolEntry, ctx: ToolContext): boolean {
  // Role rules live in lib/kupenda/access (one source of truth); entry.roles mirrors them.
  return canUseTool(ctx.role, entry.definition.name) && entry.roles.includes(ctx.role) && (!entry.participantData || ctx.baaSigned)
}

export function getToolDefinitions(ctx: ToolContext): AnthropicToolDefinition[] {
  return Object.values(TOOL_REGISTRY)
    .filter((entry) => allowed(entry, ctx))
    .map((entry) => entry.definition)
}

export function toolRestoresInputs(name: string): boolean {
  return TOOL_REGISTRY[name]?.restoreInputs ?? false
}

export async function executeTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext
): Promise<ToolResult> {
  const entry = TOOL_REGISTRY[name]
  if (!entry || !allowed(entry, ctx)) {
    return {
      content: `Unknown tool: ${name}. Available tools: ${Object.keys(TOOL_REGISTRY).join(', ')}.`,
      citations: [],
      ok: false,
      error: 'unknown_tool',
    }
  }
  try {
    return await entry.handler(input, ctx)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return {
      content: `Tool ${name} failed: ${message}`,
      citations: [],
      ok: false,
      error: message,
    }
  }
}

// ─── Tool handlers ───────────────────────────────────────────────────────

async function searchDocuments(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const query = typeof input.query === 'string' ? input.query : ''
  const k = typeof input.k === 'number' && input.k > 0 && input.k <= 20
    ? Math.floor(input.k)
    : 5

  if (!query.trim()) {
    return {
      content: 'search_documents was called with an empty query. Provide a search query.',
      citations: [],
      ok: false,
      error: 'empty_query',
    }
  }

  // Rule 3: below executive, only program documents and policies are searchable.
  let chunks: RetrievedChunk[] = await retrieveChunks(query, ctx.role === 'executive' ? k : Math.min(20, k * 3))
  if (ctx.role !== 'executive' && chunks.length) {
    chunks = (await keepSharedDocuments(chunks, ctx)).slice(0, k)
  }

  if (chunks.length === 0) {
    return {
      content:
        'No relevant document excerpts found. The organization\'s document library may not ' +
        'yet contain information on this topic, or the documents may still be processing.',
      citations: [],
      ok: true,
    }
  }

  // Format chunks for Anthropic. Numbered list with source context inline
  // so the model can cite "[1]", "[2]" naturally in its answer.
  const formattedChunks = chunks
    .map((c, i) => {
      const sourceLine = c.source_ref
        ? `[${i + 1}] ${c.document_title} (${c.source_ref})`
        : `[${i + 1}] ${c.document_title}`
      return `${sourceLine}\n${c.content}`
    })
    .join('\n\n---\n\n')

  const citations: Citation[] = chunks.map((c) => ({
    source_type: 'document',
    document_id: c.document_id,
    document_title: c.document_title,
    document_file_name: c.document_file_name,
    source_ref: c.source_ref,
    chunk_index: c.chunk_index,
    similarity: c.similarity,
  }))

  return {
    content: formattedChunks,
    citations,
    ok: true,
  }
}

async function queryIntakes(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const status = typeof input.status === 'string' ? input.status : null
  const search = safeSearch(input.search)
  const sinceDays =
    typeof input.since_days === 'number' && input.since_days > 0
      ? Math.floor(input.since_days)
      : null

  // RLS-scoped: case managers only see intakes assigned to them.
  let q = ctx.supabase
    .from('intake_requests')
    .select('id, status, full_name, email, phone, request_type, details, is_returning, created_at')
    .order('created_at', { ascending: false })
    .limit(20)

  if (status) q = q.eq('status', status)
  // Rule 2: case managers only see intake requests assigned to them.
  if (scopedToCaseload(ctx.role)) {
    if (!ctx.userId) return { content: 'No intake requests are assigned to you.', citations: [], ok: true }
    q = q.eq('assigned_to', ctx.userId)
  }
  if (sinceDays) {
    const cutoff = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString()
    q = q.gte('created_at', cutoff)
  }
  if (search) {
    q = q.or(`full_name.ilike.%${search}%,request_type.ilike.%${search}%,details.ilike.%${search}%`)
  }

  const { data, error } = await q
  if (error) {
    return { content: `Intake query failed: ${error.message}`, citations: [], ok: false, error: error.message }
  }
  if (!data || data.length === 0) {
    return {
      content: 'No intake requests matched the filters. Try broadening the search or removing status/date filters.',
      citations: [],
      ok: true,
    }
  }

  type IntakeRow = {
    id: string; status: string; full_name: string; email: string | null; phone: string | null
    request_type: string | null; details: string | null; is_returning: boolean | null; created_at: string
  }
  const rows = data as unknown as IntakeRow[]
  // Contact details are deliberately NOT included: the AI never needs them.
  const formatted = rows
    .map((r, i) => {
      const created = formatDateValue(r.created_at)
      const lines = [`[${i + 1}] ${r.full_name} — Status: ${r.status} — Submitted: ${created}`]
      if (r.request_type) lines.push(`    Request type: ${r.request_type}`)
      if (r.is_returning) lines.push('    Returning client: yes')
      if (r.details) lines.push(`    Details: ${r.details.slice(0, 500)}`)
      return lines.join('\n')
    })
    .join('\n\n')

  const citations: Citation[] = rows.map((r) => ({
    source_type: 'intake',
    intake_id: r.id,
    intake_label: `${r.full_name} — ${r.request_type ?? 'intake'}`,
  }))

  return {
    content: `Found ${rows.length} intake record${rows.length === 1 ? '' : 's'}:\n\n${formatted}`,
    citations,
    ok: true,
  }
}

/** Drops excerpts from executive-only document categories (unknown category = dropped). */
export async function keepSharedDocuments(
  chunks: RetrievedChunk[],
  ctx: ToolContext,
  lookup: (ids: string[]) => Promise<Map<string, string>> = documentCategories,
): Promise<RetrievedChunk[]> {
  const cats = await lookup([...new Set(chunks.map((c) => c.document_id))])
  return chunks.filter((c) => canSeeDocCategory(ctx.role, cats.get(c.document_id)))
}

async function documentCategories(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const { data } = await createAdminClient().from('vs_documents').select('id, category').in('id', ids)
  return new Map(((data ?? []) as { id: string; category: string }[]).map((d) => [d.id, d.category]))
}

// ─── query_participants handler (RLS-scoped) ─────────────────────────────

async function queryParticipants(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const search = safeSearch(input.search)
  const stage = typeof input.stage === 'string' ? input.stage : null
  const noContactDays =
    typeof input.no_contact_days === 'number' && input.no_contact_days > 0 ? Math.floor(input.no_contact_days) : null
  const returningOnly = input.returning_only === true

  // Rule 2: a case manager only ever gets their own assigned clients.
  let ownStaffId: string | null = null
  if (scopedToCaseload(ctx.role)) {
    const { data: sid } = await ctx.supabase.rpc('vs_current_staff_id')
    if (typeof sid !== 'string' || !sid) return { content: 'No clients are assigned to you yet.', citations: [], ok: true }
    ownStaffId = sid
  }

  const { data, error } = await withRoster((hide) => {
    let q = ctx.supabase
      .from('participants')
      .select('id, first_name, last_name, preferred_name, status, current_stage, stage_changed_at, is_returning, primary_case_manager_id')
      .order('stage_changed_at', { ascending: true })
      .limit(noContactDays ? 200 : 25)
    if (hide) q = q.is('deleted_at', null)
    if (ownStaffId) q = q.eq('primary_case_manager_id', ownStaffId)
    if (stage) q = q.eq('current_stage', stage)
    if (returningOnly) q = q.eq('is_returning', true)
    if (search) {
      const parts = search.split(/\s+/).filter(Boolean).slice(0, 3)
      q = q.or(parts.map((p) => `first_name.ilike.%${p}%,last_name.ilike.%${p}%,preferred_name.ilike.%${p}%`).join(','))
    }
    return q
  })
  if (error) return { content: `Participant query failed: ${error.message}`, citations: [], ok: false, error: error.message }
  type PRow = {
    id: string; first_name: string; last_name: string; preferred_name: string | null; status: string
    current_stage: string; stage_changed_at: string; is_returning: boolean; primary_case_manager_id: string | null
  }
  let rows = (data ?? []) as unknown as PRow[]
  if (rows.length === 0) {
    return { content: 'No participants matched (or none are visible to you).', citations: [], ok: true }
  }

  const ids = rows.map((r) => r.id)
  const { data: notes } = await ctx.supabase
    .from('case_notes')
    .select('participant_id, occurred_at, next_action, next_action_due')
    .in('participant_id', ids)
    .order('occurred_at', { ascending: false })
  const last = new Map<string, { occurred_at: string; next_action: string | null; next_action_due: string | null }>()
  for (const n of (notes ?? []) as Array<{ participant_id: string; occurred_at: string; next_action: string | null; next_action_due: string | null }>) {
    if (!last.has(n.participant_id)) last.set(n.participant_id, n)
  }
  const now = Date.now()
  if (noContactDays) {
    rows = rows.filter((r) => {
      const l = last.get(r.id)
      return !l || now - new Date(l.occurred_at).getTime() > noContactDays * 86400000
    }).slice(0, 25)
  }

  const days = (iso: string) => Math.floor((now - new Date(iso).getTime()) / 86400000)
  const formatted = rows.map((r, i) => {
    const name = `${r.first_name} ${r.last_name}`
    const l = last.get(r.id)
    const lines = [
      `[${i + 1}] ${name} — stage: ${r.current_stage} (${days(r.stage_changed_at)} days) — status: ${r.status}${r.is_returning ? ' — RETURNING client' : ''}`,
      `    Last contact: ${l ? `${days(l.occurred_at)} days ago` : 'none logged'}`,
    ]
    if (l?.next_action) lines.push(`    Next action: ${l.next_action}${l.next_action_due ? ` (due ${l.next_action_due})` : ''}`)
    return lines.join('\n')
  }).join('\n\n')

  return {
    content: `Found ${rows.length} participant${rows.length === 1 ? '' : 's'}:\n\n${formatted}`,
    citations: rows.map((r) => ({
      source_type: 'participant' as const,
      participant_id: r.id,
      participant_label: `${r.first_name} ${r.last_name} — ${r.current_stage}`,
    })),
    ok: true,
  }
}

// ─── query_donors handler ────────────────────────────────────────────────

async function queryDonors(input: Record<string, unknown>, _ctx: ToolContext): Promise<ToolResult> {
  const status = typeof input.status === 'string' ? input.status : null
  const donorType = typeof input.donor_type === 'string' ? input.donor_type : null
  const tags = Array.isArray(input.tags)
    ? (input.tags as unknown[]).filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase().trim())
    : []
  const minLifetimeDollars =
    typeof input.min_lifetime_dollars === 'number' && input.min_lifetime_dollars > 0
      ? input.min_lifetime_dollars
      : null
  const recurringOnly = input.recurring === true
  const lastGiftWithinDays =
    typeof input.last_gift_within_days === 'number' && input.last_gift_within_days > 0
      ? Math.floor(input.last_gift_within_days)
      : null
  const search = safeSearch(input.search)

  const supabase = createAdminClient()
  let q = supabase
    .from('donors')
    .select(
      'id, first_name, last_name, display_name, email, phone, ' +
      'donor_type, status, tags, first_gift_date, last_gift_date, ' +
      'total_lifetime_amount_cents, total_gifts_count, recurring, created_at'
    )
    .order('total_lifetime_amount_cents', { ascending: false })
    .limit(20)

  if (status) q = q.eq('status', status)
  if (donorType) q = q.eq('donor_type', donorType)
  if (tags.length > 0) q = q.overlaps('tags', tags)
  if (minLifetimeDollars !== null) {
    q = q.gte('total_lifetime_amount_cents', Math.round(minLifetimeDollars * 100))
  }
  if (recurringOnly) q = q.eq('recurring', true)
  if (lastGiftWithinDays !== null) {
    const cutoff = new Date(Date.now() - lastGiftWithinDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)
    q = q.gte('last_gift_date', cutoff)
  }
  if (search) {
    q = q.or(
      `display_name.ilike.%${search}%,first_name.ilike.%${search}%,` +
      `last_name.ilike.%${search}%,email.ilike.%${search}%`
    )
  }

  const { data, error } = await q
  if (error) {
    return { content: `Donor query failed: ${error.message}`, citations: [], ok: false, error: error.message }
  }
  if (!data || data.length === 0) {
    return { content: 'No donor records matched the filters. Try broadening the search or removing filters. If no donors exist yet, suggest the operator add some via the Donor Management surface.', citations: [], ok: true }
  }

  type DonorQueryRow = {
    id: string; first_name: string | null; last_name: string | null;
    display_name: string; email: string | null; phone: string | null;
    donor_type: string; status: string; tags: string[];
    first_gift_date: string | null; last_gift_date: string | null;
    total_lifetime_amount_cents: number; total_gifts_count: number;
    recurring: boolean; created_at: string;
  }
  const rows = data as unknown as DonorQueryRow[]

  const formatted = rows.map((r, i) => {
    const dollars = (r.total_lifetime_amount_cents / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    const lastGift = r.last_gift_date ? formatDateValue(r.last_gift_date) : 'never'
    const lines = [
      `[${i + 1}] ${r.display_name} — ${r.donor_type} · ${r.status}`,
      `    Lifetime: $${dollars} across ${r.total_gifts_count} gift${r.total_gifts_count === 1 ? '' : 's'}`,
      `    Last gift: ${lastGift}${r.recurring ? ' · recurring' : ''}`,
    ]
    if (r.email || r.phone) lines.push(`    Contact: ${[r.email, r.phone].filter(Boolean).join(', ')}`)
    if (r.tags && r.tags.length > 0) lines.push(`    Tags: ${r.tags.join(', ')}`)
    return lines.join('\n')
  }).join('\n\n')

  const citations: Citation[] = rows.map((r) => {
    const dollars = (r.total_lifetime_amount_cents / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })
    return { source_type: 'donor', donor_id: r.id, donor_label: `${r.display_name} — $${dollars} lifetime` }
  })

  return {
    content: `Found ${rows.length} donor record${rows.length === 1 ? '' : 's'}:\n\n${formatted}`,
    citations,
    ok: true,
  }
}
