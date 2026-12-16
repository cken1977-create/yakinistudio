import type { NextConfig } from 'next'

const config: NextConfig = {
  transpilePackages: ['@yakini/ui', '@yakini/database', '@yakini/config'],
  serverExternalPackages: ['tiktoken', 'pdf-parse', 'mammoth', 'xlsx'],
  // The landlord records link page and its API: never cached, indexed, framed or referred.
  async headers() {
    const privateHeaders = [
      { key: 'Cache-Control', value: 'no-store, max-age=0' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
    ]
    return [
      { source: '/records-update', headers: privateHeaders },
      { source: '/api/records-link/:path*', headers: privateHeaders },
    ]
  },
  outputFileTracingIncludes: {
    '/admin/participants/[id]/forms/[formId]/export/route': [
      './private/housing-nm/blanks/**/*',
      './public/vizionz-sankofa-original-logo.png',
    ],
  },
}

export default config
