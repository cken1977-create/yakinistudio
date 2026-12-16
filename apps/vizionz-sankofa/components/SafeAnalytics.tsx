'use client'

// Site analytics, minus any page whose address can carry a private link.
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { isPrivateAnalyticsUrl } from '@/lib/site/analytics-privacy'

export function SafeAnalytics() {
  return (
    <>
      <Analytics beforeSend={(e) => (isPrivateAnalyticsUrl(e.url) ? null : e)} />
      <SpeedInsights beforeSend={(e) => (isPrivateAnalyticsUrl(e.url) ? null : e)} />
    </>
  )
}
