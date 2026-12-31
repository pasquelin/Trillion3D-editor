import { expect, it } from 'vitest'
import { z } from 'zod'
import { LEGACY_NAVIGATION_PRESETS } from '@shared/domain/legacyNavigationPresets'
import { NAVIGATION_PRESETS } from '@shared/domain/navigationPreset'
import { BINDING_ACTIONS } from './bindingActions'

const input = BINDING_ACTIONS.find(({ name }) => name === 'editor.setNavigationPreset')?.input

it('lists today’s presets to an agent, and still takes the former ids', () => {
  if (!input) throw new Error('editor.setNavigationPreset is not registered')
  expect(z.toJSONSchema(input, { io: 'input' })).toMatchObject({
    properties: { preset: { enum: [...NAVIGATION_PRESETS] } },
  })
  for (const [former, preset] of Object.entries(LEGACY_NAVIGATION_PRESETS))
    expect(input.parse({ preset: former })).toEqual({ preset })
  expect(input.safeParse({ preset: 'nothing' }).success).toBe(false)
})
