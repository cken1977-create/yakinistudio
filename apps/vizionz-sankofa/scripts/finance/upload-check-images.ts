// Copies saved check images into the private finance file storage, at the
// same paths the Phase 0 documents load (07-check-image-documents.sql) uses.
// Usage (from apps/vizionz-sankofa, at a desk, with the project's server
// environment variables set; the key is never typed into this script):
//   npx tsx scripts/finance/upload-check-images.ts --dir <check-images folder> --bank-code <bank account code>
//   ...add --apply to actually upload. Without --apply it only lists what it would do.
// Existing files are never replaced (upsert is off).
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { checkImageStoragePath, parseCheckImageName } from '../../lib/finance/sources'

export function plannedUploads(fileNames: string[], bankCode: string): { file: string; path: string }[] {
  return fileNames
    .map((f) => ({ f, parsed: parseCheckImageName(f) }))
    .filter((x) => x.parsed)
    .map((x) => ({ file: x.f, path: checkImageStoragePath(bankCode, x.parsed!.checkNumber, x.parsed!.side) }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

async function main() {
  const i = (n: string) => process.argv.indexOf('--' + n)
  const dir = process.argv[i('dir') + 1]
  const bankCode = process.argv[i('bank-code') + 1]
  if (i('dir') < 0 || !dir || i('bank-code') < 0 || !bankCode) throw new Error('Usage: --dir <folder> --bank-code <code> [--apply]')
  const apply = process.argv.includes('--apply')
  const plan = plannedUploads(readdirSync(resolve(dir)), bankCode)
  console.log(plan.length + ' check images ' + (apply ? 'to upload' : '(dry run; add --apply to upload)'))
  if (!apply) {
    for (const p of plan.slice(0, 5)) console.log('  ' + p.file + ' -> ' + p.path)
    return
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Set the project URL and server key in the environment first')
  const client = createClient(url, key, { auth: { persistSession: false } })
  let uploaded = 0, skipped = 0
  for (const p of plan) {
    const { error } = await client.storage.from('vs-finance').upload(p.path, readFileSync(join(resolve(dir), p.file)),
      { contentType: 'image/png', upsert: false })
    if (!error) uploaded++
    else if (/exists/i.test(error.message)) skipped++
    else throw new Error(p.file + ': ' + error.message)
  }
  console.log('Uploaded ' + uploaded + ', already there ' + skipped)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
}
