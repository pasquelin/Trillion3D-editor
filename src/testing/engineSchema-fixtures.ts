import { vi } from 'vitest'
import { loadEngineDescriptions } from '@/engine/engineSchema'
import schemaText from '../../public/engine/schema.json?raw'
import descriptionsText from '../../public/engine/schema-descriptions.json?raw'

/**
 * The generated schema and its fields' sentences, served as the page fetches them, the sentences
 * already set back: a form's tooltips fall back on them while the field words have not loaded.
 */
export async function serveEngineSchema(): Promise<void> {
  vi.stubGlobal(
    'fetch',
    async (url: string) =>
      new Response(url.includes('schema-descriptions') ? descriptionsText : schemaText),
  )
  await loadEngineDescriptions()
}
