import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { createActorHandle, fall, type ActorCore, type ActorWorld } from './actors'
import type { AnimControl } from './animation/modelAnimator'
import { createIntents } from './intents'
import type { RagdollControl } from './ragdolls'

/** A model actor standing at the origin, playing `Walk`, its ragdoll on; destroyed as a run
 *  destroys one, its node going at once. */
function hero() {
  const actor = createActor('model', { name: 'Hero' })
  const object = engine.object.group()
  new engine.Scene().add(object)
  const core: ActorCore = {
    id: actor.id,
    name: actor.name,
    tags: ['hero'],
    actor,
    object,
    start: [0, 0, 0],
    alive: true,
  }
  const clip: AnimControl = {
    state: 'Walk',
    time: 1.5,
    playing: true,
    clips: ['Walk', 'Run'],
    speed: 1,
    play: vi.fn(),
    crossfade: vi.fn(),
    stop: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    seek: vi.fn(),
    set: vi.fn(),
  }
  const act = vi.fn()
  // `as`: only what a script asks of the ragdoll here.
  const ragdoll = { act } as unknown as RagdollControl
  const intents = createIntents()
  const world: ActorWorld = {
    engine,
    playerDistance: () => 0,
    destroy(gone) {
      fall(gone, world)
      gone.object.destroy()
    },
    warn: () => {},
    intents,
    animation: () => clip,
    ragdoll: () => ragdoll,
  }
  return { core, self: createActorHandle(core, world, {}), clip, act, intents }
}

describe("a destroyed actor's handle", () => {
  // Each member checked by hand: a destroyed model was still animated, driven and its ragdoll
  // acted, as `game.d.ts` and the scripts' guide say it is not.
  it('drives nothing: no clip, no ragdoll act, no wheel, no step', () => {
    const { core, self, clip, act, intents } = hero()
    self.destroy()

    self.anim.play('Run')
    self.anim.crossfade('Run', 0.2)
    self.anim.speed = 2
    self.ragdoll?.act('lean')
    self.drive(1, 0.5)
    self.walk(0, -1)
    self.jump()
    self.fly(0, 0, 0, 1)

    expect(clip.play).not.toHaveBeenCalled()
    expect(clip.crossfade).not.toHaveBeenCalled()
    expect(clip.speed).toBe(1)
    expect(act).not.toHaveBeenCalled()
    expect(intents.driveOf(core.id)).toBeNull()
    expect(intents.walkOf(core.id)).toBeNull()
    expect(intents.jumped(core.id)).toBe(false)
    expect(intents.flyOf(core.id)).toBeNull()
  })

  it('reads what it was as it fell, its node gone', () => {
    const { core, self } = hero()
    self.setPosition(1, 2, 3)
    self.setRotation(0, 90, 0)
    self.setScale(2, 2, 2)
    self.visible = false
    self.destroy()
    expect(core.object._alive).toBe(false)

    self.setPosition(9, 9, 9)
    self.visible = true
    expect(self.alive).toBe(false)
    expect(self.name).toBe('Hero')
    expect(self.hasTag('hero')).toBe(true)
    expect(self.getPosition()).toEqual([1, 2, 3])
    self.getRotation().forEach((angle, axis) => expect(angle).toBeCloseTo([0, 90, 0][axis] ?? 0))
    expect(self.getScale()).toEqual([2, 2, 2])
    expect(self.visible).toBe(false)
    expect(self.getVelocity()).toEqual([0, 0, 0])
    expect(self.material).toBeNull()
    expect(self.ragdoll).toBeNull()
    expect(self.anim).toMatchObject({ state: 'Walk', time: 1.5, clips: ['Walk', 'Run'] })
  })

  it("keeps a script's own field on it", () => {
    const { self } = hero()
    Reflect.set(self, 'hits', 3)
    self.destroy()
    expect(Reflect.get(self, 'hits')).toBe(3)
  })
})
