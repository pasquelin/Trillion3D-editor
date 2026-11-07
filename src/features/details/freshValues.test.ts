// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, renderHook } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { lightActor, meshActor } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import { targetsOf } from './engineCategories'
import { useFreshObjects, withFreshDefaults } from './freshValues'

/**
 * The engine's factories a fresh object is made by, each noting what it makes and what is given
 * back: the bundle itself takes its browser path under jsdom, and loads nothing.
 */
const engine = vi.hoisted(() => {
  const made: string[] = []
  const released: string[] = []
  const held = (name: string) => {
    made.push(name)
    return { destroy: () => void released.push(name), dispose: () => void released.push(name) }
  }
  const member = (name: string) => (parameters: object) => ({ ...parameters, ...held(name) })
  const light = (name: string) => (parameters: object) => ({
    ...parameters,
    ...held(name),
    target: held(`${name}.target`),
  })
  const factories = {
    object: {
      mesh: (geometry: object, material: object) => ({ geometry, material, ...held('mesh') }),
    },
    geometry: { box: () => held('box') },
    material: { meshStandard: member('meshStandard'), meshPhysical: member('meshPhysical') },
    light: { spot: light('spot'), point: light('point') },
  }
  return { factories, made, released }
})

vi.mock('@/engine/loadEngine', () => ({ loadEngine: async () => engine.factories }))

beforeEach(() => {
  engine.made.length = 0
  engine.released.length = 0
})

describe('an engine row before anything is set', () => {
  it('shows what the engine object holds, where the schema declares no default', () => {
    const fields = withFreshDefaults(
      {
        castsShadowMaps: { type: 'boolean' },
        mobility: { type: 'string', enum: ['static', 'stationary', 'movable'] },
        sunDiskTint: { type: 'string', format: 'color' },
        decay: { type: 'number', default: 2 },
      },
      {
        castsShadowMaps: true,
        mobility: 'movable',
        sunDiskTint: { getHexString: () => 'ffffff' },
        decay: 7,
      },
    )

    expect(fields.castsShadowMaps?.default).toBe(true)
    expect(fields.mobility?.default).toBe('movable')
    expect(fields.sunDiskTint?.default).toBe('#ffffff')
    // A default the engine declares is its own word, kept.
    expect(fields.decay?.default).toBe(2)
  })

  it('reads a body’s default off its declaration, the body being made only in play', () => {
    const fields = withFreshDefaults(
      { gravityScale: { type: 'number', defaultText: '1' }, ccd: { type: 'boolean' } },
      null,
    )

    expect(fields.gravityScale?.default).toBe(1)
    expect(fields.ccd?.default).toBeUndefined()
  })

  it('stays as the schema says while the engine is still loading', () => {
    const fields: Record<string, FieldSchema> = { holdout: { type: 'boolean' } }

    expect(withFreshDefaults(fields, null)).toBe(fields)
  })

  it('answers the same object for the same fields and fresh object, which a memoised form keeps', () => {
    const fields: Record<string, FieldSchema> = { castsShadowMaps: { type: 'boolean' } }
    const fresh = { castsShadowMaps: true }

    expect(withFreshDefaults(fields, fresh)).toBe(withFreshDefaults(fields, fresh))
    expect(withFreshDefaults(fields, { castsShadowMaps: false })).not.toBe(
      withFreshDefaults(fields, fresh),
    )
  })
})

/** Details' engine rows of `actor`, drawn by `panels` sections: each reads every target's. */
async function drawn(actor: Actor, panels = 1) {
  const views = Array.from({ length: panels }, () =>
    renderHook(
      ({ shown }: { shown: Actor }) => {
        const fresh = useFreshObjects(shown)
        for (const target of targetsOf(shown)) fresh(target)
        return fresh
      },
      { initialProps: { shown: actor } },
    ),
  )
  await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  return {
    show: (next: Actor) => views.forEach(view => view.rerender({ shown: next })),
    close: () => views.forEach(view => view.unmount()),
  }
}

const SCRUB = 30

describe('the fresh objects a Details scrub reads its defaults from', () => {
  it('are made once per kind, never per step of a colour or an intensity', async () => {
    const box: ActorOf<'mesh'> = meshActor('box', 'Crate')
    const mesh = await drawn(box, 3)
    const made = engine.made.length
    for (let step = 1; step <= SCRUB; step += 1) {
      const color = `#${(step * 8).toString(16).padStart(2, '0')}0000`
      mesh.show({ ...box, material: { ...box.material, color, roughness: step / SCRUB } })
    }
    expect(engine.made.length - made).toBe(0)
    mesh.close()

    const lamp: ActorOf<'light'> = lightActor('spot', 'Lamp')
    const light = await drawn(lamp, 3)
    const lit = engine.made.length
    for (let step = 1; step <= SCRUB; step += 1)
      light.show({ ...lamp, color: '#ff8800', intensity: step, angle: 20 + step })
    expect(engine.made.length - lit).toBe(0)
    light.close()
  })

  it('are shared by the panels, and given back once none draws the kind they were made for', async () => {
    const box: ActorOf<'mesh'> = meshActor('box', 'Crate')
    const mesh = await drawn(box, 2)
    expect(engine.made.sort()).toEqual(['box', 'mesh', 'meshStandard', 'meshStandard'])
    mesh.show({ ...box, material: { ...box.material, kind: 'physical' } })
    expect(engine.released).toEqual(['meshStandard'])
    mesh.close()
    expect(engine.released.sort()).toEqual([
      'box',
      'mesh',
      'meshPhysical',
      'meshStandard',
      'meshStandard',
    ])

    const lamp: ActorOf<'light'> = lightActor('spot', 'Lamp')
    engine.released.length = 0
    const light = await drawn(lamp)
    light.show({ ...lamp, light: 'point' })
    expect(engine.released.sort()).toEqual(['spot', 'spot.target'])
    light.close()
    expect(engine.released.sort()).toEqual(['point', 'point.target', 'spot', 'spot.target'])
  })
})
