// Builds the ordered Phase 0 data-load SQL files from the organization's own
// records. Usage (from apps/vizionz-sankofa):
//   npx tsx scripts/finance/build-phase0-load.ts --config <private-config.json> --out <folder>
// The config and the output hold real records, so both must live OUTSIDE this
// repository; the script refuses to write inside it. Nothing is sent anywhere
// and no database is touched: it only writes SQL files for a person to run.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPhase0Load, type BankAccountConfig, type Phase0Inputs, type RoleAssignment, type SourceFile } from '../../lib/finance/phase0-load'
import { parseCheckImageName } from '../../lib/finance/sources'

type Config = {
  sourceRoot: string
  bankAccounts: BankAccountConfig[]
  roles: RoleAssignment[]
  reviewNotes?: Record<string, string>
  fnbExportCheckNote?: string
  sources: {
    wfLedger: string
    wfMonthlyTotals: string
    checkRegister: string
    fnbExport: string
    fnbCategorized: string
    fnbStatementScans: string[]
    landlordIndex: string
    checkImagesDir: string
  }
}

function arg(name: string): string {
  const i = process.argv.indexOf('--' + name)
  const v = i >= 0 ? process.argv[i + 1] : undefined
  if (!v) throw new Error('Missing --' + name)
  return v
}

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  while (!existsSync(join(dir, '.git'))) {
    const up = dirname(dir)
    if (up === dir) throw new Error('Could not find the repository root')
    dir = up
  }
  return dir
}

export function isInside(child: string, parent: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

const sha256 = (buf: Buffer | string) => createHash('sha256').update(buf).digest('hex')

function main() {
  const configPath = resolve(arg('config'))
  const outDir = resolve(arg('out'))
  const root = repoRoot()
  if (isInside(outDir, root) || isInside(configPath, root)) {
    throw new Error('The config and output contain real records and must live outside the repository (' + root + ')')
  }
  const cfg = JSON.parse(readFileSync(configPath, 'utf8')) as Config
  const read = (p: string): SourceFile => {
    const full = resolve(cfg.sourceRoot, p)
    const buf = readFileSync(full)
    return { file: p, sha256: sha256(buf), text: buf.toString('utf8') }
  }
  const imgDir = resolve(cfg.sourceRoot, cfg.sources.checkImagesDir)
  const imgFiles = readdirSync(imgDir).filter((f) => parseCheckImageName(f)).sort().map((f) => {
    const buf = readFileSync(join(imgDir, f))
    return { fileName: f, sha256: sha256(buf), sizeBytes: statSync(join(imgDir, f)).size }
  })
  const inputs: Phase0Inputs = {
    bankAccounts: cfg.bankAccounts,
    roles: cfg.roles,
    reviewNotes: cfg.reviewNotes,
    fnbExportCheckNote: cfg.fnbExportCheckNote,
    wfLedger: read(cfg.sources.wfLedger),
    wfMonthlyTotals: read(cfg.sources.wfMonthlyTotals),
    checkRegister: read(cfg.sources.checkRegister),
    fnbExport: read(cfg.sources.fnbExport),
    fnbCategorized: read(cfg.sources.fnbCategorized),
    fnbStatementScans: cfg.sources.fnbStatementScans.map(read),
    landlordIndex: read(cfg.sources.landlordIndex),
    checkImages: {
      folder: cfg.sources.checkImagesDir,
      listSha256: sha256(imgFiles.map((f) => f.sha256).sort().join('\n')),
      files: imgFiles,
    },
  }
  const load = buildPhase0Load(inputs)
  mkdirSync(outDir, { recursive: true })
  for (const f of load.files) writeFileSync(join(outDir, f.name), f.sql)
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(load.summary, null, 2) + '\n')
  console.log('Wrote ' + load.files.length + ' files to ' + outDir)
  for (const f of load.files) console.log('  ' + f.name + '  (' + Math.round(f.sql.length / 1024) + ' KB)')
  console.log(JSON.stringify(load.summary, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
