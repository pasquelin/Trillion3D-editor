import { editorUrl } from '@/engine/loadEngine'
import { bridgeLink } from '@/mcp/bridgeClient'
import { fetchedDocument } from '@/runtime/assetRead'
import { noProject } from '@/stores/project'
import { isPlainRecord } from '@shared/guards'
import { routeCompile, type BridgeCompiler, type PageBlock } from './compileRoute'

/**
 * Whether a compile can start now, read without the compiler: the actions' `unavailable` and the
 * windows ask it at once, while the runner (`jobs.ts`, `pageCompile.ts`) arrives with the first
 * compile.
 */

let published: Promise<boolean> | null = null
let knownPublished: boolean | null = null

const ENGINE_STAMP = 'engine/engine.json'

/** Whether the editor was published with the compiler's module, as `engine.json` says. */
function modulePublished(): Promise<boolean> {
  published ??= fetchedDocument(editorUrl(ENGINE_STAMP), ENGINE_STAMP)
    .then(stamp => isPlainRecord(stamp) && isPlainRecord(stamp.compiler))
    .catch((error: unknown) => {
      console.warn('[compile] engine.json could not be read', error)
      return false
    })
    .then(found => (knownPublished = found))
  return published
}

/** Why the page cannot compile, from what is known at once: the module's absence once read. */
export function pageBlockNow(): PageBlock | null {
  if (!globalThis.crossOriginIsolated) return 'notIsolated'
  // ES2024, past the library the editor is typed against.
  if (typeof (Atomics as { waitAsync?: unknown }).waitAsync !== 'function') return 'noWaitAsync'
  return knownPublished === false ? 'noModule' : null
}

/** Why the page cannot compile, the module's presence read first. */
export async function pageBlock(): Promise<PageBlock | null> {
  await modulePublished()
  return pageBlockNow()
}

export function bridgeCompiler(): BridgeCompiler {
  const link = bridgeLink()
  if (!link) return 'none'
  return link.compiler.available ? 'ready' : 'noCompiler'
}

/** Why no compile can start — the page cannot, and no bridge compiles in its place — as a case
 *  the windows word in the reader's language; null when one can. */
export function compileBlock(page: PageBlock | null): PageBlock | null {
  return page && bridgeCompiler() !== 'ready' ? page : null
}

/** Null when a compile can start, else why not, in English: what an agent is told. */
export function compileUnavailable(): string | null {
  const closed = noProject()
  if (closed) return closed
  const route = routeCompile({
    asked: null,
    page: pageBlockNow(),
    hlod: false,
    gpu: true,
    bridge: bridgeCompiler(),
  })
  return 'refused' in route ? route.refused : null
}
