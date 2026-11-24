import { vi } from 'vitest'
import { loadEngineDescriptions } from '@/engine/engineSchema'
import schemaText from '../../public/engine/schema.json?raw'
import descriptionsText from '../../public/engine/schema-descriptions.json?raw'

/**
 * The generated schema and its fields' sentences, served as the page fetches them, the sentences
 * already set back: a form's tooltips fall back on them while the field words have not loaded.
 * It takes no parameter, so a suite hands it as it is to a hook, which reads a first one as its
 * fixtures.
 */
export async function serveEngineSchema(): Promise<void> {
  await serveSchema(schemaText)
}

/** `served`, a suite's version of the schema, and the fields' sentences, as `serveEngineSchema`. */
export async function serveSchema(served: string): Promise<void> {
  vi.stubGlobal(
    'fetch',
    async (url: string) =>
      new Response(url.includes('schema-descriptions') ? descriptionsText : served),
  )
  await loadEngineDescriptions()
}
