'use client'

// Ticks for the hands-on training, kept only in this browser.

import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { TrainingModule } from '@/lib/finance/guide'

const KEY = 'vs-books-training-v1'

export function TrainingChecklist({ modules }: { modules: TrainingModule[] }) {
  const [done, setDone] = useState<Record<string, boolean>>({})
  useEffect(() => {
    try { setDone(JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>) } catch { setDone({}) }
  }, [])
  const toggle = (id: string) => {
    const next = { ...done, [id]: !done[id] }
    setDone(next)
    try { window.localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode: ticks just are not kept */ }
  }
  const total = modules.reduce((n, m) => n + m.steps.length, 0)
  const count = modules.reduce((n, m) => n + m.steps.filter((s) => done[m.id + '/' + s.id]).length, 0)
  return (
    <div>
      <p style={{ fontSize: 14 }}><strong>{count} of {total}</strong> steps done (kept on this device only).</p>
      {modules.map((m) => (
        <section key={m.id} style={{ background: '#fff', border: '1px solid #E6E1EC', borderRadius: 12, padding: 16, marginBottom: 16 }}>
          <h2 style={{ fontSize: 19, marginTop: 0 }}>{m.title} <span style={{ fontSize: 13, color: '#6B6475', fontWeight: 400 }}>about {m.minutes} minutes</span></h2>
          <ol style={{ paddingLeft: 20 }}>{m.steps.map((s) => {
            const id = m.id + '/' + s.id
            return (
              <li key={id} style={{ marginBottom: 12 }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontWeight: 600 }}>
                  <input type="checkbox" checked={!!done[id]} onChange={() => toggle(id)} /> {s.title}
                </label>
                {!s.practice ? <p style={{ color: '#9B1C1C', fontSize: 13, margin: '4px 0' }}>Read only. Do not try this step for practice.</p> : null}
                <ul style={{ fontSize: 14, margin: '4px 0' }}>{s.doThis.map((d) => <li key={d}>{d}</li>)}</ul>
                <p style={{ fontSize: 14, margin: '4px 0' }}>Done when: {s.check} · <Link href={s.href}>Open the screen</Link></p>
              </li>
            )
          })}</ol>
        </section>
      ))}
    </div>
  )
}
