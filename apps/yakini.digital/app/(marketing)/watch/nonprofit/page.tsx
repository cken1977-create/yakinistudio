import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteShell } from '@/components/SiteShell'
import { FinalCta } from '@/components/site/Sections'
import { SECTIONS_CSS } from '@/components/site/content'
import { NONPROFIT } from '@/lib/watch'
import { VideoCard } from '../VideoCard'
import { WATCH_CSS } from '../watch-css'

const v = NONPROFIT
const title = `${v.title} · Yakini`

export const metadata: Metadata = {
  title,
  description: v.sub,
  alternates: { canonical: '/watch/nonprofit' },
  openGraph: {
    title,
    description: v.sub,
    url: '/watch/nonprofit',
    siteName: 'Yakini',
    type: 'video.other',
    images: [{ url: v.poster, width: 1280, height: 720, alt: v.title }],
  },
  twitter: { card: 'summary_large_image', title, description: v.sub, images: [v.poster] },
}

export default function NonprofitWalkthroughPage() {
  return (
    <SiteShell>
      <style>{SECTIONS_CSS + WATCH_CSS}</style>
      <header className="yk-page-header wv-header">
        <div className="yk-page-header-inner">
          <div className="yk-eyebrow"><span className="yk-eyebrow-dot" /><span>WATCH · NONPROFIT WALKTHROUGH</span></div>
          <h1 className="yk-page-h1">{v.title}</h1>
          <p className="yk-page-sub">A guided tour, 9 minutes 24 seconds long, with captions. Press play. Nothing to download and no sign-in.</p>
        </div>
      </header>
      <div className="wv-wrap">
        <VideoCard v={v} big label="Nonprofit walkthrough" />
        <p className="wv-back">
          <Link className="wv-open" href="/demo">Try a demo yourself</Link>
          {' · '}
          <Link className="wv-open" href="/contact">Talk with Yakini</Link>
          {' · '}
          <Link className="wv-open" href="/watch">All Yakini videos</Link>
        </p>
      </div>
      <FinalCta />
    </SiteShell>
  )
}
