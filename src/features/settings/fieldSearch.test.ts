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
        labels: { objects: { searched: { bloomResolutionShare: 'Étendue du halo' } } },
        objects: { searched: { bloomResolutionShare: 'Part de l’écran que le halo couvre.' } },
      },
    },
    true,
    true,
  )
  const schema: FieldSchema = { type: 'number', description: 'Bloom size, in screen percent.' }
  const text = () => fieldSearchText(i18n.t, 'bloomResolutionShare', schema, words)

  it('holds the words on screen, folded', () => {
    expect(text()).toContain('etendue du halo')
    expect(text()).toContain('part de l’ecran')
  })

  it('holds the engine’s own name, as written and spelled out, and its sentence', () => {
    expect(text()).toContain('bloomresolutionshare')
    expect(text()).toContain('bloom resolution share')
    expect(text()).toContain('bloom size, in screen percent.')
  })

  // The engine reads `bloomScreenPercentage` as `bloomResolutionShare` (its renamed names).
  it('holds the name the engine gave it before, as written and spelled out', () => {
    expect(text()).toContain('bloomscreenpercentage')
    expect(text()).toContain('bloom screen percentage')
    expect(fieldSearchText(i18n.t, 'holdout', schema)).not.toContain('percentage')
  })

  it('holds the engine’s words alone where a form has none of its own', () => {
    const bare = fieldSearchText(i18n.t, 'bloomResolutionShare', schema)

    expect(bare).toContain('bloom resolution share')
    expect(bare).toContain('bloom size')
  })
})
