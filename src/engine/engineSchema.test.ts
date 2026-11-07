import { describe, expect, it, vi } from 'vitest'
import { isRecord } from '@shared/guards'
import schemaText from '../../public/engine/schema.json?raw'
import wordsText from '../../public/engine/schema-descriptions.json?raw'
import {
  engineSchema,
  loadEngineDescriptions,
  loadEngineSchema,
  onEngineSchema,
  settingField,
} from './engineSchema'

const at = (root: unknown, path: string): unknown =>
  path.split('/').reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), root)

describe('the fields’ sentences, apart from the schema', () => {
  // `pnpm engine:schema` writes both files: each sentence lands on a field, and the schema names
  // the very file it was written with.
  it('pairs every sentence with a field of the schema it names', async () => {
    const schema: unknown = JSON.parse(schemaText)
    const words: Record<string, string> = JSON.parse(wordsText)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(wordsText))
    const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0'))
    const version = hex.join('').slice(0, 12)

    expect(isRecord(schema) && schema.descriptions).toBe(`schema-descriptions.json?v=${version}`)
    expect(schemaText).not.toContain('"description"')
    expect(Object.keys(words).filter(path => !isRecord(at(schema, path)))).toEqual([])
  })

  it('starts without them, and sets them back once asked', async () => {
    const field = 'families/0/fields/bloomCross'
    const bare = {
      families: [{ name: 'bloom', member: 'bloom', group: null, fields: { bloomCross: {} } }],
      world: {},
      compiler: { properties: {} },
      descriptions: 'schema-descriptions.json?v=1',
    }
    const served: Record<string, unknown> = {
      '/engine/schema.json': bare,
      '/engine/schema-descriptions.json?v=1': { [field]: 'How wide the cross spreads.' },
    }
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(served[url])))
    const heard = vi.fn()
    const stop = onEngineSchema(heard)

    const schema = await loadEngineSchema()
    expect(settingField(schema, 'bloomCross')?.description).toBeUndefined()

    const described = await loadEngineDescriptions()
    expect(settingField(described, 'bloomCross')?.description).toBe('How wide the cross spreads.')
    expect(engineSchema()).toBe(described)
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    vi.unstubAllGlobals()
  })
})
