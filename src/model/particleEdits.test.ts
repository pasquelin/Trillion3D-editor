import { describe, expect, it } from 'vitest'
import {
  addModule,
  duplicateEmitter,
  emitterOf,
  linkInput,
  patchEmitter,
  patchModule,
  removeModule,
  removeParameter,
  setParameter,
} from './particleEdits'
import { emptyParticleSystem, newEmitter, newModule, type ParticleSystem } from './particleSystem'

const system = (): ParticleSystem => ({
  ...emptyParticleSystem([newEmitter('e', 'Emitter')]),
  parameters: [
    { name: 'Rate', type: 'float', value: 10 },
    { name: 'Tint', type: 'color', value: '#ff0000' },
  ],
})

/** The index of the first module of a type in emitter `e`. */
const at = (held: ParticleSystem, type: string) =>
  emitterOf(held, 'e').modules.findIndex(module => module.type === type)

describe('particle system edits', () => {
  it('adds a module at its stage', () => {
    const next = addModule(system(), 'e', newModule('gravityForce'))
    const types = emitterOf(next, 'e').modules.map(module => module.type)
    expect(types.indexOf('gravityForce')).toBeLessThan(types.indexOf('spriteRenderer'))
    expect(types.indexOf('gravityForce')).toBeGreaterThan(types.indexOf('initializeParticle'))
  })

  it('refuses a second module of a type held once', () => {
    expect(() => addModule(system(), 'e', newModule('spawnRate'))).toThrow('holds one at most')
  })

  it('refuses to remove a module every emitter needs', () => {
    const held = system()
    expect(() => removeModule(held, 'e', at(held, 'emitterState'))).toThrow('required')
  })

  it('refuses to turn a required module off', () => {
    const held = system()
    expect(() => patchModule(held, 'e', at(held, 'spriteRenderer'), { enabled: false })).toThrow(
      'required',
    )
  })

  it('checks a patched field against the module type', () => {
    const held = system()
    expect(() => patchModule(held, 'e', at(held, 'spawnRate'), { rate: -1 })).toThrow()
    expect(() => patchModule(held, 'e', at(held, 'spawnRate'), { speed: 2 })).toThrow('no speed')
  })

  it('clears a field patched to null', () => {
    const held = system()
    const index = at(held, 'spawnRate')
    const curved = patchModule(held, 'e', index, { curve: [{ t: 0, value: 1 }] })
    const flat = patchModule(curved, 'e', index, { curve: null })
    expect(emitterOf(flat, 'e').modules[index]).not.toHaveProperty('curve')
  })

  it('links an input to a parameter of its type, and refuses another type', () => {
    const held = system()
    const index = at(held, 'spawnRate')
    const linked = linkInput(held, 'e', index, 'rate', 'Rate')
    expect(emitterOf(linked, 'e').modules[index]?.links).toEqual({ rate: 'Rate' })
    expect(() => linkInput(held, 'e', index, 'rate', 'Tint')).toThrow('reads a float')
  })

  it('refuses a link on an input that takes none', () => {
    const held = system()
    expect(() => linkInput(held, 'e', at(held, 'emitterState'), 'loop', 'Rate')).toThrow(
      'takes no link',
    )
  })

  it('renames a parameter and its links follow', () => {
    const held = system()
    const index = at(held, 'spawnRate')
    const linked = linkInput(held, 'e', index, 'rate', 'Rate')
    const renamed = setParameter(linked, { name: 'Flow', type: 'float', value: 10 }, 'Rate')
    expect(emitterOf(renamed, 'e').modules[index]?.links).toEqual({ rate: 'Flow' })
  })

  it('drops the links of a parameter whose type changed', () => {
    const held = system()
    const index = at(held, 'spawnRate')
    const linked = linkInput(held, 'e', index, 'rate', 'Rate')
    const retyped = setParameter(linked, { name: 'Rate', type: 'vector', value: [0, 1, 0] }, 'Rate')
    expect(emitterOf(retyped, 'e').modules[index]).not.toHaveProperty('links')
  })

  it('unlinks the inputs of a removed parameter', () => {
    const held = system()
    const index = at(held, 'spawnRate')
    const gone = removeParameter(linkInput(held, 'e', index, 'rate', 'Rate'), 'Rate')
    expect(gone.parameters.map(one => one.name)).toEqual(['Tint'])
    expect(emitterOf(gone, 'e').modules[index]).not.toHaveProperty('links')
  })

  it('gives the capacity back to automatic with null', () => {
    const fixed = patchEmitter(system(), 'e', { capacity: 500 })
    expect(emitterOf(fixed, 'e').capacity).toBe(500)
    expect(emitterOf(patchEmitter(fixed, 'e', { capacity: null }), 'e')).not.toHaveProperty(
      'capacity',
    )
  })

  it('duplicates an emitter right after it, under a new id', () => {
    const copied = duplicateEmitter(system(), 'e', 'copy', 'Copy')
    expect(copied.emitters.map(one => one.id)).toEqual(['e', 'copy'])
    expect(emitterOf(copied, 'copy').modules).toEqual(emitterOf(copied, 'e').modules)
  })
})
