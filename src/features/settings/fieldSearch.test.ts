import { describe, expect, it } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import { fieldSearchText } from './fieldSearch'
import { fieldWords } from './fieldWords'

describe('what a search finds an engine field by', () => {
  const words = fieldWords('objects.searched')
  i18n.addResourceBundle(
    'fr',
    'translation',
    {
      engineFields: {
        labels: { objects: { searched: { bloomScreenPercentage: 'Étendue du halo' } } },
        objects: { searched: { bloomScreenPercentage: 'Part de l’écran que le halo couvre.' } },
      },
    },
    true,
    true,
  )
  const schema: FieldSchema = { type: 'number', description: 'Bloom size, in screen percent.' }
  const text = () => fieldSearchText(i18n.t, 'bloomScreenPercentage', schema, words)

  it('holds the words on screen, folded', () => {
    expect(text()).toContain('etendue du halo')
    expect(text()).toContain('part de l’ecran')
  })

  it('holds the engine’s own name, as written and spelled out, and its sentence', () => {
    expect(text()).toContain('bloomscreenpercentage')
    expect(text()).toContain('bloom screen percentage')
    expect(text()).toContain('bloom size, in screen percent.')
  })

  it('holds the engine’s words alone where a form has none of its own', () => {
    const bare = fieldSearchText(i18n.t, 'bloomScreenPercentage', schema)

    expect(bare).toContain('bloom screen percentage')
    expect(bare).toContain('bloom size')
  })
})
