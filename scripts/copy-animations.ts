/**
 * AI Desktop Studio's animation library (`resources/animations/<Name>/animation.glb` and its
 * `thumb.png`), copied as they are into `public/animations/`, with the `files.json` the editor
 * lists them from. A clip is retargeted onto whichever model plays it, in the page
 * (`src/runtime/animation/retarget.ts`).
 *
 *   node scripts/copy-animations.ts [path to AI Desktop Studio]
 */
import { copyFile, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ROOT } from './engine.ts'

const ADS = resolve(process.argv[2] ?? resolve(ROOT, '../AI Desktop Studio'))
const FROM = join(ADS, 'resources/animations')
const OUT = resolve(ROOT, 'public/animations')
const FILES = ['animation.glb', 'thumb.png']

async function main() {
  await rm(OUT, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })
  const names: string[] = []
  for (const name of (await readdir(FROM)).sort()) {
    if (!(await stat(join(FROM, name))).isDirectory()) continue
    await mkdir(join(OUT, name))
    for (const file of FILES) await copyFile(join(FROM, name, file), join(OUT, name, file))
    names.push(name)
  }
  await writeFile(join(OUT, 'files.json'), `${JSON.stringify(names, null, 1)}\n`)
  console.log(`${names.length} animations copied into public/animations`)
}

await main()
