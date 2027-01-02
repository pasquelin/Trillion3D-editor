import { expect, it } from 'vitest'
import { z } from 'zod'
import { LEGACY_NAVIGATION_PRESETS } from '@shared/domain/legacyNavigationPresets'
import { NAVIGATION_PRESETS } from '@shared/domain/navigationPreset'
import { currentNames } from '@shared/legacyNames'
import { BINDING_ACTIONS } from './bindingActions'

const input = BINDING_ACTIONS.find(({ name }) => name === 'editor.setNavigationPreset')?.input

it('lists today’s presets to an agent, and still takes the former ids', () => {
  if (!input) throw new Error('editor.setNavigationPreset is not registered')
  expect(z.toJSONSchema(input, { io: 'input' })).toMatchObject({
    properties: { preset: { enum: [...NAVIGATION_PRESETS] } },
  })
  // As `runAction` reads an agent's input; in the order the four presets were listed.
  const taken = Object.keys(LEGACY_NAVIGATION_PRESETS).map(former =>
    input.parse(currentNames(input, { preset: former })),
  )
  expect(taken).toEqual([
    { preset: 'walkFly' },
    { preset: 'selectFly' },
    { preset: 'middleOrbit' },
    { preset: 'keyFly' },
  ])
})
