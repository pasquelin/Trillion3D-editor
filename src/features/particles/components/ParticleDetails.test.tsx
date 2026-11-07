// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fieldHandle, sectionHandle } from '@/components/scHandle'
import { registerActions } from '@/core/actions/registry'
import fr from '@/i18n/fr/particles.json'
import {
  emptyParticleSystem,
  newEmitter,
  newModule,
  type ParticleEmitter,
  type ParticleModule,
  type ParticleParameter,
} from '@/model/particleSystem'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { PARTICLE_ACTIONS } from '../actions'
import { particleDocuments } from '../particleDocuments'
import { ParticleDetails } from './ParticleDetails'

/** The options the Details panel gives a particle system, as it draws them. Texts are French. */

const PATH = 'Effects/Test.particles.json'
const words = fr.particles

async function show(emitter: ParticleEmitter, parameters: ParticleParameter[] = []) {
  const system = { ...emptyParticleSystem([emitter]), parameters }
  particleDocuments.forget(PATH)
  useProjectStore.setState({ fs: memoryFileSystem({ [PATH]: JSON.stringify(system) }) })
  await particleDocuments.ensure(PATH)
  return render(<ParticleDetails path={PATH} />)
}

const plain = (patch: Partial<ParticleEmitter> = {}): ParticleEmitter => ({
  ...newEmitter('e', 'E'),
  ...patch,
})

/** A plain emitter whose modules of `type` are given `patch`. */
const altered = (type: ParticleModule['type'], patch: Record<string, unknown>): ParticleEmitter => {
  const emitter = plain()
  return {
    ...emitter,
    modules: emitter.modules.map(module =>
      module.type === type ? { ...module, ...patch } : module,
    ),
  }
}

const section = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-sc="${sectionHandle(id)}"]`)
const field = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-sc="${fieldHandle(id)}"]`)

/** The sentence on the name of the row holding this field. */
const hintOf = (container: HTMLElement, id: string) =>
  field(container, id)
    ?.closest('label, div')
    ?.querySelector('[data-tooltip-content]')
    ?.getAttribute('data-tooltip-content') ?? ''

/** Whether the control of this field is greyed: in sight, taking no change. */
const greyed = (container: HTMLElement, id: string) => {
  const control = field(container, id)
  if (!control) throw new Error(`no field ${id}`)
  // A slider is greyed together with its number, on what holds them.
  return control.closest('[aria-disabled="true"]') !== null
}

const unfoldAdvanced = (container: HTMLElement) => {
  const fold = section(container, 'particles.e.advanced')
  if (fold) fireEvent.click(fold)
}

beforeAll(() => registerActions(PARTICLE_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
})

describe('an emitter turned off', () => {
  it('draws its stages while it plays', async () => {
    const { container } = await show(plain())
    expect(section(container, 'particles.e.render')).not.toBeNull()
    expect(section(container, 'particles.e.advanced')).not.toBeNull()
  })

  it('keeps only its name and its switch: nothing else of it plays', async () => {
    const { container } = await show(plain({ enabled: false }))
    expect(field(container, 'particles.e.name')).not.toBeNull()
    expect(field(container, 'particles.e.enabled')).not.toBeNull()
    expect(section(container, 'particles.e.render')).toBeNull()
    expect(section(container, 'particles.e.advanced')).toBeNull()
  })
})

describe('the folded section', () => {
  it('starts folded, the rare settings out of the way', async () => {
    const { container } = await show(plain())
    expect(section(container, 'particles.e.advanced')?.getAttribute('aria-expanded')).toBe('false')
    expect(field(container, 'particles.e.capacity')).toBeNull()
  })

  it('holds the capacity, the determinism, the seed and the render pass', async () => {
    const { container } = await show(plain())
    expect(field(container, 'particles.e.5.pass')).toBeNull()
    unfoldAdvanced(container)
    for (const id of ['capacity', 'determinism', 'seed', '5.pass'])
      expect(field(container, `particles.e.${id}`)).not.toBeNull()
  })

  it('greys the seed of an emitter drawing a fresh one, without a shape, saying why', async () => {
    const { container } = await show(plain({ determinism: false }))
    unfoldAdvanced(container)
    expect(greyed(container, 'particles.e.seed')).toBe(true)
    expect(hintOf(container, 'particles.e.seed')).toContain(words.emitter.determinism)
  })

  it('lets it be set with a shape, whose points it still places', async () => {
    const emitter = plain({ determinism: false })
    const { container } = await show({
      ...emitter,
      modules: [...emitter.modules, newModule('shapeLocation')],
    })
    unfoldAdvanced(container)
    expect(greyed(container, 'particles.e.seed')).toBe(false)
  })
})

describe('a row that waits on another', () => {
  it('stays in sight, greyed, its tooltip saying what to do first', async () => {
    const { container } = await show(altered('addVelocityInCone', { angle: 180 }))
    expect(greyed(container, 'particles.e.3.direction.x')).toBe(true)
    expect(hintOf(container, 'particles.e.3.direction.x')).toContain(words.fields.angle)
    expect(greyed(container, 'particles.e.3.angle')).toBe(false)
  })

  it('greys the rate curve and its points at a rate of 0', async () => {
    const { container } = await show(altered('spawnRate', { rate: 0, curve: [{ t: 0, value: 1 }] }))
    expect(greyed(container, 'particles.e.1.curve')).toBe(true)
    expect(container.querySelector('canvas')?.getAttribute('aria-disabled')).toBe('true')
  })

  it('refuses a change of the points while they wait', async () => {
    const curve = [
      { t: 0, value: 1 },
      { t: 1, value: 1 },
    ]
    const { container } = await show(altered('spawnRate', { rate: 0, curve }))
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('no canvas')
    await act(async () => {
      fireEvent.dblClick(canvas, { clientX: 5, clientY: 5 })
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    const rate = particleDocuments.held(PATH).value.emitters[0]?.modules[1]
    expect(rate?.type === 'spawnRate' && rate.curve).toEqual(curve)
  })

  it('frees the curve once the rate spawns', async () => {
    const { container } = await show(altered('spawnRate', { curve: [{ t: 0, value: 1 }] }))
    expect(greyed(container, 'particles.e.1.curve')).toBe(false)
    expect(container.querySelector('canvas')?.getAttribute('aria-disabled')).toBeNull()
  })

  it('takes away the link button of a row that waits, with its value', async () => {
    const spread: ParticleParameter = { name: 'Spread', type: 'float', value: 1 }
    const links = (container: HTMLElement) =>
      container.querySelectorAll(`[aria-label="${words.link.label}"]`).length
    const moving = await show(plain(), [spread])
    const free = links(moving.container)
    moving.unmount()
    const still = altered('addVelocityInCone', { speedMin: 0, speedMax: 0 })
    const { container } = await show(still, [spread])
    expect(links(container)).toBe(free - 1)
  })

  it('greys what only draws an emitter that shows nothing', async () => {
    const { container } = await show(altered('initializeParticle', { opacity: 0 }))
    for (const id of ['2.size', '3.speedMax', '3.angle', '5.softness', '5.blend'])
      expect(greyed(container, `particles.e.${id}`)).toBe(true)
    expect(greyed(container, 'particles.e.2.opacity')).toBe(false)
    expect(greyed(container, 'particles.e.2.lifetimeMax')).toBe(false)
    expect(hintOf(container, 'particles.e.2.size')).toContain(words.fields.opacity)
  })

  it('greys the colour at an intensity of 0, and takes no change', async () => {
    const { container } = await show(altered('initializeParticle', { intensity: 0 }))
    expect(greyed(container, 'particles.e.2.color')).toBe(true)
    const colour = field(container, 'particles.e.2.color')
    if (!colour) throw new Error('no colour')
    await act(async () => {
      fireEvent.change(colour, { target: { value: '#00ff00' } })
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    const birth = particleDocuments.held(PATH).value.emitters[0]?.modules[2]
    expect(birth?.type === 'initializeParticle' && birth.color).toBe('#ffffff')
  })

  it('greys the end colour over a black birth, saying the way out', async () => {
    const black = altered('initializeParticle', { color: '#000000' })
    const { container } = await show({
      ...black,
      modules: black.modules.map(one =>
        one.type === 'spriteRenderer' ? { ...one, blend: 'premultiplied' } : one,
      ),
    })
    expect(greyed(container, 'particles.e.4.endColor')).toBe(true)
    expect(hintOf(container, 'particles.e.4.endColor')).toContain(words.needs.blackBirth)
    expect(greyed(container, 'particles.e.2.size')).toBe(false)
  })

  it('says both ways out for black light, which adds nothing', async () => {
    const { container } = await show(altered('initializeParticle', { color: '#000000' }))
    expect(hintOf(container, 'particles.e.2.size')).toContain(words.needs.blackAdditive)
    expect(greyed(container, 'particles.e.2.color')).toBe(false)
    expect(greyed(container, 'particles.e.5.blend')).toBe(false)
  })
})

describe('the user parameters, waiting on a link', () => {
  const rate: ParticleParameter = { name: 'Rate', type: 'float', value: 1 }
  const aim: ParticleParameter = { name: 'Aim', type: 'vector', value: [0, 1, 0] }

  it('grey the value while nothing reads it, saying how to link it', async () => {
    const { container } = await show(plain(), [rate])
    expect(greyed(container, 'particles.parameters.Rate.value')).toBe(true)
    expect(hintOf(container, 'particles.parameters.Rate.value')).toContain(words.needs.unlinked)
  })

  it('let it be set once an input that plays reads it', async () => {
    const { container } = await show(altered('spawnRate', { links: { rate: 'Rate' } }), [rate])
    expect(greyed(container, 'particles.parameters.Rate.value')).toBe(false)
  })

  it('leave out the value of a vector nothing reads: no row of the panel can link one', async () => {
    const { container } = await show(plain(), [aim])
    expect(field(container, 'particles.parameters.Aim.name')).not.toBeNull()
    expect(field(container, 'particles.parameters.Aim.value.x')).toBeNull()
  })
})

describe('a lifetime and a speed', () => {
  it('are numbers, taking what the models hold past any rail', async () => {
    const { container } = await show(
      altered('initializeParticle', { lifetimeMin: 20, lifetimeMax: 40 }),
    )
    expect(field(container, 'particles.e.2.lifetimeMin')?.value).toBe('20')
    expect(field(container, 'particles.e.2.lifetimeMax')?.value).toBe('40')
  })
})

describe('a choice', () => {
  it('says what the one in hand does, after what the row is for', async () => {
    const { container } = await show(plain())
    const hint = hintOf(container, 'particles.e.5.blend')
    expect(hint).toContain(words.fieldHints.blend)
    expect(hint).toContain(words.blends.additiveHint)
    expect(hint).not.toContain(words.blends.premultipliedHint)
  })

  it('follows the value', async () => {
    const { container } = await show(altered('spriteRenderer', { blend: 'premultiplied' }))
    expect(hintOf(container, 'particles.e.5.blend')).toContain(words.blends.premultipliedHint)
  })

  it('shows a translated word, the stored value unchanged', async () => {
    const { container } = await show(plain())
    const blend = field(container, 'particles.e.5.blend')
    expect(blend?.value).toBe('additive')
    expect(blend?.textContent).toContain(words.blends.additive)
  })
})

describe('the fade', () => {
  it('draws the colour the engine plays, not the one asked: a channel at 0 stays at 0', async () => {
    const emitter = plain()
    const { container } = await show({
      ...emitter,
      modules: emitter.modules.map(module =>
        module.type === 'initializeParticle'
          ? { ...module, color: '#ff0000' }
          : module.type === 'colorOverLife'
            ? { ...module, endColor: '#ffffff', endOpacity: 1 }
            : module,
      ),
    })
    const bar = container.querySelector<HTMLElement>('[role="img"]')
    expect(bar?.style.backgroundImage).toMatch(/255,? 0,? 0/)
    expect(bar?.style.backgroundImage).not.toMatch(/255,? 255,? 255/)
  })
})

describe('the user parameters', () => {
  const rate: ParticleParameter = { name: 'Rate', type: 'float', value: 1 }

  it('come after the stack: what is touched most comes first', async () => {
    const { container } = await show(plain())
    const heads = [...container.querySelectorAll('[data-sc^="section:"]')].map(one =>
      one.getAttribute('data-sc'),
    )
    expect(heads.at(-1)).toBe(sectionHandle('particles.parameters'))
    expect(heads[0]).toBe(sectionHandle('particles.emitters'))
  })

  it('name their row for what it edits', async () => {
    const { container } = await show(plain(), [rate])
    expect(container.textContent).toContain(words.parameters.name)
  })

  it('explain the value after what it waits on, while nothing reads it', async () => {
    const { container } = await show(plain(), [rate])
    const hint = hintOf(container, 'particles.parameters.Rate.value')
    expect(hint).toContain(words.parameters.valueHint)
    expect(hint.indexOf(words.needs.unlinked)).toBeLessThan(
      hint.indexOf(words.parameters.valueHint),
    )
  })

  it('say nothing of a link once an input that plays reads it', async () => {
    const { container } = await show(altered('spawnRate', { links: { rate: 'Rate' } }), [rate])
    expect(hintOf(container, 'particles.parameters.Rate.value')).not.toContain(words.needs.unlinked)
  })
})

describe('an input a user parameter feeds', () => {
  it('shows the parameter in place of its value', async () => {
    const { container } = await show(altered('spawnRate', { links: { rate: 'Rate' } }), [
      { name: 'Rate', type: 'float', value: 1 },
    ])
    expect(field(container, 'particles.e.1.rate')).toBeNull()
    expect(container.textContent).toContain('Rate')
  })

  it('makes one row of both ends of a span', async () => {
    const { container } = await show(
      altered('initializeParticle', { links: { lifetimeMin: 'Life', lifetimeMax: 'Life' } }),
      [{ name: 'Life', type: 'float', value: 1 }],
    )
    expect(field(container, 'particles.e.2.lifetimeMin')).toBeNull()
    expect(container.textContent).toContain(words.fields.lifetime)
    expect(container.textContent).not.toContain(words.fields.lifetimeMin)
  })
})

describe('a change', () => {
  it('reaches the file held, through the action', async () => {
    const { container } = await show(plain())
    const off = field(container, 'particles.e.enabled')
    if (!off) throw new Error('no switch')
    await act(async () => {
      fireEvent.click(off)
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(particleDocuments.held(PATH).value.emitters[0]?.enabled).toBe(false)
    expect(section(container, 'particles.e.render')).toBeNull()
  })
})
