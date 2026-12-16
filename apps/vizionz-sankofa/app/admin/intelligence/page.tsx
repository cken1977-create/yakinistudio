// VIZIONZ SANKOFA · /admin/intelligence
//
// Question answering now lives in Kupenda (/admin/assistant), which answers
// and files in one place with the role rules applied. Old links land there.
// The previous chat screen component is kept in IntelligenceChat.tsx.

import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

export default function IntelligencePage() {
  redirect('/admin/assistant')
}
