// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { fieldHandle } from '@/components/scHandle'
import { particleDocuments } from '@/features/particles/particleDocuments'
import { FILES_BURST_MS } from '@/hooks/useFilesSettled'
import fr from '@/i18n/fr/particles.json'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import {
  emptyParticleSystem,
  newEmitter,
  type ParticleEmitter,
  type ParticleParameter,
} from '@/model/particleSystem'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ParticleEffectSection } from './ParticleEffectSection'

const PATH = 'Effects/Test.particles.json'
const words = fr.particles
const parameters: ParticleParameter[] = [{ name: 'Rate', type: 'float', value: 1 }]

const effect = (system: string): ActorOf<'particleEffect'> => {
  const actor = createActor('particleEffect')
  if (actor.kind !== 'particleEffect') throw new Error('not an effect')
  return { ...actor, system }
}

const reader = (): ParticleEmitter => {
  const emitter = newEmitter('e', 'E')
  return {
    ...emitter,
    modules: emitter.modules.map(module =>
      module.type === 'spawnRate' ? { ...module, links: { rate: 'Rate' } } : module,
    ),
  }
}

async function show(system: string, emitters: ParticleEmitter[] = []) {
  particleDocuments.forget(PATH)
  useProjectStore.setState({
    fs: memoryFileSystem({
      [PATH]: JSON.stringify({ ...emptyParticleSystem(emitters), parameters }),
    }),
  })
  const shown = render(<ParticleEffectSection actor={effect(system)} />)
  // The section reads the system once the files have settled (`useHeldDocument`).
  await act(() => new Promise(resolve => setTimeout(resolve, FILES_BURST_MS + 10)))
  return shown.container
}

const field = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-sc="${fieldHandle(id)}"]`)
const hintOf = (container: HTMLElement, id: string) =>
  field(container, id)
    ?.closest('label, div')
    ?.querySelector('[data-tooltip-content]')
    ?.getAttribute('data-tooltip-content') ?? ''

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
})

const greyed = (container: HTMLElement, id: string) =>
  field(container, id)?.getAttribute('aria-disabled') === 'true'

describe('the Particle Effect in Details', () => {
  it('greys the auto start without a system, saying to pick one', async () => {
    const container = await show('')
    expect(field(container, 'particleEffect.system')).not.toBeNull()
    expect(greyed(container, 'particleEffect.autoActivate')).toBe(true)
    expect(hintOf(container, 'particleEffect.autoActivate')).toContain(words.actor.system)
  })

  it('lets it be set with a system', async () => {
    const container = await show(PATH)
    expect(field(container, 'particleEffect.autoActivate')).not.toBeNull()
    expect(greyed(container, 'particleEffect.autoActivate')).toBe(false)
  })

  it('greys a parameter nothing reads: its value changes nothing on screen', async () => {
    const container = await show(PATH, [newEmitter('e', 'E')])
    expect(greyed(container, 'particleEffect.parameters.Rate')).toBe(true)
    expect(hintOf(container, 'particleEffect.parameters.Rate')).toContain(words.needs.unlinkedHere)
  })

  it('lets it be set once an input that plays reads it', async () => {
    const container = await show(PATH, [reader()])
    expect(field(container, 'particleEffect.parameters.Rate')).not.toBeNull()
    expect(greyed(container, 'particleEffect.parameters.Rate')).toBe(false)
  })
})
