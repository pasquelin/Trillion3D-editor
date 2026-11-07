// @vitest-environment jsdom
// The settings' registry comes with these tables, and it reads the page's address.
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { gateReasons } from './gate'
import { NO_CONTENT, type SceneContent } from './sceneContent'
import { settingFacts, type FactSources } from './settingFacts'
import { GATES } from './tables'
import schemaText from '../../../../public/engine/schema.json?raw'

const schema: EngineSchema = JSON.parse(schemaText)

const reasonsFor = (content: SceneContent, hasLevel = true) =>
  gateReasons(
    GATES,
    settingFacts(schema, {
      project: null,
      level: hasLevel ? { settings: { sky: true } } : null,
      content,
      staged: {},
      hardwareGroups: null,
      lines: {},
      editor: {},
    } as unknown as FactSources), // only what the facts read
  )

const NEEDS: readonly [keyof SceneContent, readonly string[]][] = [
  ['lightFunction', ['lightFunctionAtlas', 'lightFunctionSlotResolution', 'lightFunctionBounce']],
  ['lightDrawDistance', ['lightMaxDrawDistanceScale']],
  ['firstPersonObject', ['shadowFirstPersonPixelRequestBias', 'shadowFirstPersonSelfShadow']],
  ['firstPersonBody', ['shadowFirstPersonClipmap', 'shadowFirstPersonClipmapLastLevel']],
]

describe('the settings that wait on what the scene holds', () => {
  for (const [fact, fields] of NEEDS)
    it(`grey ${fields[0]} and its kind until the scene holds ${fact}`, () => {
      const bare = reasonsFor(NO_CONTENT)
      const held = reasonsFor({ ...NO_CONTENT, [fact]: true })
      for (const field of fields) {
        expect(bare.get(`settings:${field}`), field).toContain('.scene')
        expect(held.get(`settings:${field}`)?.includes('.scene') ?? false, field).toBe(false)
      }
    })

  it('grey nothing while no level is open', () => {
    const none = reasonsFor(NO_CONTENT, false)
    expect([...none.values()].filter(reason => reason.includes('.scene'))).toEqual([])
  })

  it('leave the light function’s format alone: it is read whether or not the atlas is made', () => {
    expect(reasonsFor(NO_CONTENT).get('settings:lightFunctionFormat') ?? '').not.toContain('.scene')
  })
})
