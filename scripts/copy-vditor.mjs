import { cpSync, existsSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(root, 'node_modules/vditor/dist')
const dest = resolve(root, 'public/vditor/dist')

if (!existsSync(src)) {
  console.log('[litedocs] vditor not installed, skip asset copy')
  process.exit(0)
}

rmSync(dest, { recursive: true, force: true })
cpSync(src, dest, { recursive: true })
console.log('[litedocs] vditor assets copied to public/vditor/dist')
