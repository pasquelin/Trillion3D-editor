import { describe, expect, it } from 'vitest'
import {
  EFFECTS_LEVELS,
  emptyParticleSystem,
  newEmitter,
  newModule,
  type ParticleEmitter,
  type ParticleModule,
  shareField,
  type ParticleParameter,
} from '@/model/particleSystem'
import {
  determinismWaitsOn,
  fieldWaitsOn,
  isExpertField,
  isParameterRead,
  isParameterValueShown,
  moduleFields,
  playedEnd,
  seedWaitsOn,
  type ParticleNeed,
} from './moduleFields'

/** Each row a module draws, by name, both ends of a span counted as its one row. */
const rows = (module: ParticleModule) => moduleFields(module).map(field => field.name)

/** A plain emitter whose modules of `type` are given `patch`, and the module of that type. */
function holding<T extends ParticleModule['type']>(type: T, patch: Record<string, unknown> = {}) {
  const emitter = newEmitter('e', 'E')
  const modules = emitter.modules.some(module => module.type === type)
    ? emitter.modules
    : [...emitter.modules, newModule(type)]
  const held = { ...emitter, modules: modules.map(m => (m.type === type ? { ...m, ...patch } : m)) }
  const module = held.modules.find(one => one.type === type)
  if (!module) throw new Error(`no ${type}`)
  return { emitter: held, module }
}

/** What the input of the module of `type` waits on, that module given `patch`. */
const waits = (
  type: ParticleModule['type'],
  input: string,
  patch: Record<string, unknown> = {},
) => {
  const { emitter, module } = holding(type, patch)
  return fieldWaitsOn(module, emitter, input)
}

/** The same, the emitter's birth module given `birth` as well. */
const waitsOverBirth = (
  type: ParticleModule['type'],
  input: string,
  birth: Record<string, unknown>,
  patch: Record<string, unknown> = {},
) => {
  const { emitter } = holding('initializeParticle', birth)
  const module = { ...newModule(type), ...patch }
  const modules = emitter.modules.map(one => (one.type === type ? module : one))
  return fieldWaitsOn(module, { ...emitter, modules }, input)
}

const raise = (key: string, past = 0): ParticleNeed => ({
  turn: 'raise',
  names: [{ key: `particles.fields.${key}` }],
  past,
})

const newCovering = (): ParticleModule => ({
  ...newModule('spriteRenderer'),
  blend: 'premultiplied',
})

describe('the rows a module draws', () => {
  it('keeps every row in sight whatever its values: a row that waits is greyed, not hidden', () => {
    expect(rows({ ...newModule('spawnRate'), rate: 0 })).toEqual(['rate', 'curve'])
    expect(rows({ ...newModule('spawnBurst'), count: 0 })).toEqual(['count', 'time'])
    const still = { ...newModule('addVelocityInCone'), speedMin: 0, speedMax: 0, angle: 180 }
    expect(rows(still)).toEqual(['speed', 'angle', 'direction'])
    expect(rows(newModule('colorOverLife'))).toEqual(['gradient', 'endColor', 'endOpacity'])
  })

  it('leaves out what the mode or the shape in hand has no use for', () => {
    expect(rows(newModule('emitterState'))).not.toContain('loopCount')
    expect(rows({ ...newModule('emitterState'), loop: 'multiple' })).toContain('loopCount')
    expect(rows(newModule('shapeLocation'))).toEqual(['shape', 'boxSize', 'offset'])
    expect(rows({ ...newModule('shapeLocation'), shape: 'sphere' })).toEqual([
      'shape',
      'sphereRadius',
      'offset',
    ])
  })
})

describe('a spawn rate', () => {
  it('lets its curve be set while it spawns', () => {
    expect(waits('spawnRate', 'curve')).toBeUndefined()
  })

  it('makes the curve wait on a rate above 0: the curve only multiplies the rate', () => {
    expect(waits('spawnRate', 'curve', { rate: 0 })).toEqual(raise('rate'))
  })

  it('frees it while a user parameter gives the rate', () => {
    expect(waits('spawnRate', 'curve', { rate: 0, links: { rate: 'Rate' } })).toBeUndefined()
  })
})

describe('a burst', () => {
  it('asks for its count before its time', () => {
    expect(rows(newModule('spawnBurst'))).toEqual(['count', 'time'])
  })

  it('makes its time wait on a count above 0: it fires nothing', () => {
    expect(waits('spawnBurst', 'time', { count: 0 })).toEqual(raise('count'))
  })

  it('frees it while a user parameter gives the count', () => {
    expect(waits('spawnBurst', 'time', { count: 0, links: { count: 'Shots' } })).toBeUndefined()
  })

  it('makes its count wait on a time inside the loop: past its end the burst never fires', () => {
    expect(waits('spawnBurst', 'count', { time: 2 })).toEqual({
      turn: 'lower',
      names: [{ key: 'particles.fields.time' }],
      past: 2,
    })
    expect(waits('spawnBurst', 'count', { time: 1.9 })).toBeUndefined()
  })

  it('never makes the time wait while it stands past the loop: it is the way out', () => {
    expect(waits('spawnBurst', 'time', { time: 3, count: 0 })).toBeUndefined()
  })
})

describe('a cone', () => {
  const still = { speedMin: 0, speedMax: 0 }
  const speeds: ParticleNeed = {
    turn: 'raise',
    names: [{ key: 'particles.fields.speedMax' }, { key: 'particles.fields.speedMin' }],
    past: 0,
  }

  it('asks for its speed first: it is touched most', () => {
    expect(rows(newModule('addVelocityInCone'))).toEqual(['speed', 'angle', 'direction'])
  })

  it('makes the angle and the direction wait on a speed when nothing moves', () => {
    expect(waits('addVelocityInCone', 'angle', still)).toEqual(speeds)
    expect(waits('addVelocityInCone', 'direction', still)).toEqual(speeds)
  })

  it('makes the direction wait on an angle under 180°: every direction is drawn there', () => {
    expect(waits('addVelocityInCone', 'direction', { angle: 180 })).toEqual({
      turn: 'lower',
      names: [{ key: 'particles.fields.angle' }],
      past: 180,
    })
    expect(waits('addVelocityInCone', 'direction', { angle: 179 })).toBeUndefined()
  })

  it('frees them for a speed or an angle read from a user parameter', () => {
    const linked = { ...still, links: { speedMax: 'Speed' } }
    expect(waits('addVelocityInCone', 'angle', linked)).toBeUndefined()
    expect(waits('addVelocityInCone', 'direction', linked)).toBeUndefined()
    const spread = { angle: 180, links: { angle: 'Spread' } }
    expect(waits('addVelocityInCone', 'direction', spread)).toBeUndefined()
  })
})

describe('a particle’s colour at birth', () => {
  it('waits on an intensity above 0: it multiplies the colour', () => {
    expect(waits('initializeParticle', 'color', { intensity: 0 })).toEqual(raise('intensity'))
    expect(waits('initializeParticle', 'color')).toBeUndefined()
  })

  it('waits, with its intensity, on an opacity above 0: the particle is not seen', () => {
    expect(waits('initializeParticle', 'color', { opacity: 0 })).toEqual(raise('opacity'))
    expect(waits('initializeParticle', 'intensity', { opacity: 0 })).toEqual(raise('opacity'))
    expect(waits('initializeParticle', 'opacity', { opacity: 0 })).toBeUndefined()
  })

  it('is freed by a user parameter giving the opacity or the intensity', () => {
    const linked = { opacity: 0, intensity: 0, links: { opacity: 'A', intensity: 'I' } }
    expect(waits('initializeParticle', 'color', linked)).toBeUndefined()
  })
})

describe('a colour over life', () => {
  it('lets both ends be set over a colour and an opacity it can multiply', () => {
    expect(waitsOverBirth('colorOverLife', 'endColor', {})).toBeUndefined()
    expect(waitsOverBirth('colorOverLife', 'endOpacity', {})).toBeUndefined()
  })

  it('makes the end colour wait on a birth colour other than black: it multiplies it', () => {
    const { emitter } = holding('initializeParticle', { color: '#000000' })
    const covering = emitter.modules.map(one =>
      one.type === 'spriteRenderer' ? newCovering() : one,
    )
    expect(
      fieldWaitsOn(newModule('colorOverLife'), { ...emitter, modules: covering }, 'endColor'),
    ).toEqual({ own: 'particles.needs.blackBirth' })
  })

  it('makes it wait on an intensity above 0, which makes any colour black', () => {
    expect(waitsOverBirth('colorOverLife', 'endColor', { intensity: 0 })).toEqual(
      raise('intensity'),
    )
  })

  it('makes both ends wait on a birth opacity above 0: the engine multiplies it', () => {
    expect(waitsOverBirth('colorOverLife', 'endOpacity', { opacity: 0 })).toEqual(raise('opacity'))
    expect(waitsOverBirth('colorOverLife', 'endColor', { opacity: 0 })).toEqual(raise('opacity'))
  })

  it('is freed by a user parameter giving the birth values', () => {
    const linked = { color: '#000000', opacity: 0, links: { color: 'Tint', opacity: 'Alpha' } }
    expect(waitsOverBirth('colorOverLife', 'endColor', linked)).toBeUndefined()
    expect(waitsOverBirth('colorOverLife', 'endOpacity', linked)).toBeUndefined()
  })
})

describe('an emitter nothing of which shows', () => {
  /** What the rows wait on, the birth module given `birth` and the sprite `sprite`. */
  const needs = (
    birth: Record<string, unknown>,
    sprite: Record<string, unknown> = {},
    inputs: readonly [ParticleModule['type'], string][] = [],
  ) => {
    const { emitter } = holding('initializeParticle', birth)
    const modules = emitter.modules.map(one =>
      one.type === 'spriteRenderer' ? { ...one, ...sprite } : one,
    )
    const held = { ...emitter, modules }
    return inputs.map(([type, input]) => {
      const module = modules.find(one => one.type === type) ?? newModule(type)
      return fieldWaitsOn(module, held, input)
    })
  }
  const DRAWN: readonly [ParticleModule['type'], string][] = [
    ['initializeParticle', 'size'],
    ['shapeLocation', 'shape'],
    ['shapeLocation', 'boxSize'],
    ['addVelocityInCone', 'speedMin'],
    ['addVelocityInCone', 'speedMax'],
    ['gravityForce', 'gravity'],
    ['accelerationForce', 'acceleration'],
    ['spriteRenderer', 'softness'],
    ['spriteRenderer', 'pass'],
  ]
  const each = (need: ParticleNeed) => DRAWN.map(() => need)

  it('greys what only draws it at a birth opacity of 0, the blend too', () => {
    expect(needs({ opacity: 0 }, {}, DRAWN)).toEqual(each(raise('opacity')))
    expect(needs({ opacity: 0 }, {}, [['spriteRenderer', 'blend']])).toEqual([raise('opacity')])
  })

  it('greys it at an intensity of 0 in additive: light of nothing adds nothing', () => {
    expect(needs({ intensity: 0 }, {}, DRAWN)).toEqual(each(raise('intensity')))
  })

  it('greys it over a black birth in additive, saying the two ways out', () => {
    expect(needs({ color: '#000000' }, {}, DRAWN)).toEqual(
      each({ own: 'particles.needs.blackAdditive' }),
    )
  })

  it('leaves free what cures it, so that no row waits on one waiting on it', () => {
    const cures: readonly [ParticleModule['type'], string][] = [
      ['initializeParticle', 'color'],
      ['initializeParticle', 'intensity'],
      ['spriteRenderer', 'blend'],
    ]
    expect(needs({ color: '#000000' }, {}, cures)).toEqual([undefined, undefined, undefined])
    expect(needs({ color: '#000000', intensity: 0 }, {}, cures)).toEqual([
      raise('intensity'),
      undefined,
      undefined,
    ])
    expect(needs({ opacity: 0 }, {}, [['initializeParticle', 'opacity']])).toEqual([undefined])
  })

  it('lets black matter be drawn: covering, it still shows', () => {
    const covering = { blend: 'premultiplied' }
    expect(needs({ color: '#000000' }, covering, DRAWN)).toEqual(DRAWN.map(() => undefined))
    expect(needs({ intensity: 0 }, covering, DRAWN)).toEqual(DRAWN.map(() => undefined))
    expect(needs({ intensity: 0 }, covering, [['initializeParticle', 'color']])).toEqual([
      raise('intensity'),
    ])
  })

  it('is freed by a user parameter giving what it lacks', () => {
    const fed = { opacity: 0, links: { opacity: 'Alpha' } }
    expect(needs(fed, {}, DRAWN)).toEqual(DRAWN.map(() => undefined))
  })

  it('keeps free what still shows in the preview: the lifetime', () => {
    const shown: readonly [ParticleModule['type'], string][] = [
      ['initializeParticle', 'lifetimeMin'],
      ['initializeParticle', 'lifetimeMax'],
    ]
    expect(needs({ opacity: 0 }, {}, shown)).toEqual(shown.map(() => undefined))
  })
})

describe('a user parameter’s value', () => {
  const emitter = newEmitter('e', 'E')
  const aim: ParticleParameter = { name: 'Aim', type: 'vector', value: [0, 1, 0] }
  const rate: ParticleParameter = { name: 'Rate', type: 'float', value: 1 }
  const linkedOff: ParticleEmitter = {
    ...emitter,
    modules: emitter.modules.map(one =>
      one.type === 'addVelocityInCone'
        ? { ...one, enabled: false, links: { direction: 'Aim' } }
        : one,
    ),
  }

  it('stays in sight for what a link button can feed', () => {
    expect(isParameterValueShown(emptyParticleSystem([emitter]), rate)).toBe(true)
  })

  it('is left out for a vector no input is linked to: no row of the panel can link one', () => {
    expect(isParameterValueShown(emptyParticleSystem([emitter]), aim)).toBe(false)
  })

  it('stays for a vector already linked: turning the module on is the way out', () => {
    expect(isParameterValueShown(emptyParticleSystem([linkedOff]), aim)).toBe(true)
  })
})

describe('a loop', () => {
  /** An emitter of a constant rate, looping forever, without a delay. */
  const steady = () => holding('emitterState')

  it('makes its duration wait while nothing marks it: forever, constant, no burst, no delay', () => {
    const { emitter, module } = steady()
    expect(fieldWaitsOn(module, emitter, 'loopDuration')).toEqual({
      own: 'particles.needs.steadyLoop',
    })
  })

  it('frees it once something marks the loop', () => {
    const { emitter, module } = steady()
    const marked = (patch: Record<string, unknown>, extra: ParticleModule[] = []) => {
      const state = { ...module, ...patch }
      const modules = [...emitter.modules.map(one => (one === module ? state : one)), ...extra]
      return fieldWaitsOn(state, { ...emitter, modules }, 'loopDuration')
    }
    expect(marked({ loop: 'once' })).toBeUndefined()
    expect(marked({ loopDelay: 0.5 })).toBeUndefined()
    expect(marked({}, [newModule('spawnBurst')])).toBeUndefined()
    expect(marked({}, [{ ...newModule('spawnBurst'), enabled: false }])).toEqual({
      own: 'particles.needs.steadyLoop',
    })
    const curved = emitter.modules.map(one =>
      one.type === 'spawnRate' ? { ...one, curve: [{ t: 0, value: 1 }] } : one,
    )
    expect(fieldWaitsOn(module, { ...emitter, modules: curved }, 'loopDuration')).toBeUndefined()
  })
})

describe('the renderer', () => {
  const renderer = newModule('spriteRenderer')
  const names = (module: ParticleModule) => moduleFields(module).map(field => field.name)
  const emitter = { modules: [newModule('emitterState'), renderer] }

  it('shows what each way of drawing reads: a sprite its turn, a mesh its shape and turn', () => {
    expect(names(renderer)).toContain('alignment')
    expect(names({ ...renderer, drawAs: 'mesh' })).toEqual(
      expect.arrayContaining(['meshShape', 'meshFacing']),
    )
    expect(names({ ...renderer, drawAs: 'mesh' })).not.toContain('alignment')
    expect(names({ ...renderer, drawAs: 'ribbon' })).not.toContain('meshShape')
  })

  it('greys the sort for additive light and for a ribbon, which runs in birth order', () => {
    expect(fieldWaitsOn(renderer, emitter, 'sort')).toMatchObject({ turn: 'change' })
    const smoke = { ...renderer, blend: 'premultiplied' } satisfies ParticleModule
    expect(fieldWaitsOn(smoke, emitter, 'sort')).toBeUndefined()
    expect(fieldWaitsOn({ ...smoke, drawAs: 'ribbon' }, emitter, 'sort')).toMatchObject({
      turn: 'change',
    })
  })
})

describe('the fields a module keeps for the folded section', () => {
  const expert = (module: ParticleModule) =>
    moduleFields(module)
      .filter(isExpertField)
      .map(field => field.name)

  it('holds the sort priority, the render pass and the share at each effects quality', () => {
    expect(expert(newModule('spriteRenderer'))).toEqual(['sortPriority', 'pass'])
    expect(expert(newModule('emitterState'))).toEqual(EFFECTS_LEVELS.map(shareField))
    expect(expert(newModule('initializeParticle'))).toEqual([])
  })
})

describe('the fields without a known bound', () => {
  const span = (module: ParticleModule, name: string) =>
    moduleFields(module).find(field => field.name === name)

  it('caps neither a lifetime nor a speed: the engine has no maximum and the models go far', () => {
    expect(span(newModule('initializeParticle'), 'lifetime')).not.toHaveProperty('max')
    expect(span(newModule('addVelocityInCone'), 'speed')).not.toHaveProperty('max')
  })
})

describe('the seed', () => {
  const shape = newModule('shapeLocation')
  const replay: ParticleNeed = {
    turn: 'on',
    names: [{ key: 'particles.emitter.determinism' }],
  }

  it('can be set on a deterministic emitter', () => {
    expect(seedWaitsOn(newEmitter('e', 'E'))).toBeUndefined()
  })

  it('waits on the replay on an emitter that draws a fresh seed, with a shape or without', () => {
    const emitter = newEmitter('e', 'E')
    expect(seedWaitsOn({ ...emitter, determinism: false })).toEqual(replay)
    expect(
      seedWaitsOn({ ...emitter, determinism: false, modules: [...emitter.modules, shape] }),
    ).toEqual(replay)
  })

  it('waits first on an emitter that shows: nothing of it is drawn at a birth opacity of 0', () => {
    const { emitter } = holding('initializeParticle', { opacity: 0 })
    expect(seedWaitsOn(emitter)).toEqual(raise('opacity'))
    expect(determinismWaitsOn(emitter)).toEqual(raise('opacity'))
    expect(determinismWaitsOn(newEmitter('e', 'E'))).toBeUndefined()
  })
})

describe('what the end of a fade plays', () => {
  const stop = (color: string, opacity: number) => ({ color, opacity })

  it('is the end asked for over a birth with every channel', () => {
    expect(playedEnd(stop('#804020', 1), stop('#102030', 0.5))).toEqual(stop('#102030', 0.5))
  })

  it('keeps at 0 a channel at 0 at birth', () => {
    expect(playedEnd(stop('#ff0000', 1), stop('#ffff00', 0)).color).toBe('#ff0000')
  })

  it('keeps at 0 an opacity at 0 at birth', () => {
    expect(playedEnd(stop('#ffffff', 0), stop('#ffffff', 1)).opacity).toBe(0)
  })
})

describe('whether a user parameter is read', () => {
  const emitter = newEmitter('e', 'E')
  const reading = (enabled: boolean): ParticleEmitter => ({
    ...emitter,
    modules: emitter.modules.map(module =>
      module.type === 'spawnRate' ? { ...module, enabled, links: { rate: 'Rate' } } : module,
    ),
  })

  it('is yes when an input that plays is linked to it', () => {
    expect(isParameterRead(emptyParticleSystem([reading(true)]), 'Rate')).toBe(true)
  })

  it('is no when nothing is linked to it', () => {
    expect(isParameterRead(emptyParticleSystem([emitter]), 'Rate')).toBe(false)
  })

  it('is no when the only input linked to it is on a module turned off', () => {
    expect(isParameterRead(emptyParticleSystem([reading(false)]), 'Rate')).toBe(false)
  })

  it('is no when the only input linked to it is on an emitter turned off', () => {
    const off = { ...reading(true), enabled: false }
    expect(isParameterRead(emptyParticleSystem([off]), 'Rate')).toBe(false)
  })
})
