import Link from 'next/link'

/** Approved by Clarence on Dec 18, 2026. One source for /catering, /pay and the footer. */
const RULES: { enTitle: string; en: string; esTitle: string; es: string }[] = [
  {
    enTitle: 'Non-refundable deposit',
    en: 'Catering deposits are non-refundable — your deposit reserves your event date and means we turn away other bookings.',
    esTitle: 'Depósito no reembolsable',
    es: 'Los depósitos de catering no son reembolsables — tu depósito reserva la fecha de tu evento y significa que rechazamos otras reservaciones.',
  },
  {
    enTitle: '14 or more days before the event',
    en: 'Your deposit may be applied once as a reschedule credit toward a new date within 90 days (subject to availability).',
    esTitle: '14 días o más antes del evento',
    es: 'Tu depósito se puede aplicar una sola vez como crédito para reprogramar tu evento a una nueva fecha dentro de 90 días (sujeto a disponibilidad).',
  },
  {
    enTitle: 'Less than 14 days before the event',
    en: 'The deposit is forfeited. If you cancel within 7 days, any food or prep already ordered is also non-refundable.',
    esTitle: 'Menos de 14 días antes del evento',
    es: 'El depósito no se devuelve. Si cancelas dentro de 7 días, la comida o preparación que ya se haya pedido tampoco es reembolsable.',
  },
  {
    enTitle: 'If Momma Sally\u2019s cancels',
    en: 'You receive a 100% full refund of all amounts paid.',
    esTitle: 'Si Momma Sally\u2019s cancela',
    es: 'Recibes un reembolso completo del 100% de todo lo pagado.',
  },
]

export function DepositPolicy({ compact = false }: { compact?: boolean }) {
  return (
    <div
      style={{
        padding: compact ? 18 : 24,
        border: '1px solid var(--brand-border)',
        borderRadius: 16,
        background: '#0b0b0b',
        textAlign: 'left',
      }}
    >
      <div className="ms-eyebrow" style={{ marginBottom: 10 }}>
        Catering Deposits &amp; Refunds · Depósitos y reembolsos
      </div>
      <h3 style={{ fontSize: compact ? 20 : 24, margin: '0 0 14px' }}>Catering deposit &amp; refund policy</h3>
      <ul style={{ listStyle: 'none', display: 'grid', gap: 14, margin: 0, padding: 0 }}>
        {RULES.map((r) => (
          <li key={r.enTitle}>
            <div style={{ fontWeight: 700, color: '#fff' }}>{r.enTitle}</div>
            <div style={{ color: '#ddd', lineHeight: 1.55 }}>{r.en}</div>
            <div className="ms-es" style={{ fontSize: 13, marginTop: 2 }}>
              <span style={{ fontWeight: 700 }}>{r.esTitle}:</span> {r.es}
            </div>
          </li>
        ))}
      </ul>
      {compact && (
        <p style={{ marginTop: 14, fontSize: 14 }}>
          <Link href="/catering#deposit-policy" style={{ color: 'var(--brand-primary)', fontWeight: 700 }}>
            Full policy on the Catering page · Ver política completa
          </Link>
        </p>
      )}
    </div>
  )
}
