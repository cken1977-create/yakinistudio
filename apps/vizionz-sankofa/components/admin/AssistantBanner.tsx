// VIZIONZ SANKOFA · admin home assistant banner
// A large, high-contrast call to action at the very top of /admin so staff
// (including older, less technical users) see the assistant right away.
// Plain words, big tap target, stacks on phones.

import Link from 'next/link'

export function AssistantBanner() {
  return (
    <section
      aria-labelledby="vs-assistant-banner-title"
      data-testid="assistant-banner"
      className="vs-assistant-banner"
    >
      <style>{`
        .vs-assistant-banner {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 20px;
          background: #0A2548;
          color: #FFFFFF;
          border-left: 8px solid #CE1126;
          border-radius: 8px;
          padding: 24px 28px;
          margin: 0 0 24px;
        }
        .vs-assistant-banner h2 {
          font-family: "DM Serif Display", Georgia, serif;
          font-weight: 400;
          font-size: 30px;
          line-height: 1.2;
          margin: 0 0 8px;
          color: #FFFFFF;
        }
        .vs-assistant-banner p {
          font-size: 18px;
          line-height: 1.45;
          margin: 0;
          color: #FFFFFF;
        }
        .vs-assistant-banner a {
          flex: 0 0 auto;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 60px;
          padding: 0 32px;
          background: #CE1126;
          color: #FFFFFF;
          font-size: 20px;
          font-weight: 700;
          text-decoration: none;
          border-radius: 8px;
          border: 3px solid #FFFFFF;
          white-space: nowrap;
        }
        .vs-assistant-banner a:hover { background: #A80E1F; }
        .vs-assistant-banner a:focus-visible { outline: 3px solid #FFFFFF; outline-offset: 3px; }
        @media (max-width: 720px) {
          .vs-assistant-banner { flex-direction: column; align-items: stretch; padding: 20px 18px; gap: 16px; }
          .vs-assistant-banner h2 { font-size: 26px; }
          .vs-assistant-banner p { font-size: 17px; }
          .vs-assistant-banner a { width: 100%; box-sizing: border-box; min-height: 64px; font-size: 21px; padding: 0 16px; }
        }
      `}</style>
      <div>
        <h2 id="vs-assistant-banner-title">Tell Kupenda what happened</h2>
        <p>Type it or say it, and Kupenda files it for you. You check it before anything is saved.</p>
      </div>
      <Link href="/admin/assistant">Ask Kupenda →</Link>
    </section>
  )
}
