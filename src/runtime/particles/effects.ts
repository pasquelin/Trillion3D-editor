import type { Object3D } from 'trillion3d'
import { onceByKey } from '@/helpers/onceByKey'
import type { ActorOf } from '@/model/level'
import { particleSystemOf, type ParticleSystem } from '@/model/particleSystem'
import { messageOf } from '@shared/guards'
import type { AssetSource } from '../build'
import {
  createEffectInstance,
  type EffectAnchor,
  type EffectInstance,
  type ParticleSink,
} from './effectInstance'

/**
 * The particle effects of one world: one instance per « Effet de particules » actor, and those a
 * script spawned, each read from its system file, stepped by its host (`step`: the viewport's
 * frames, a game's own step, which a pause stops), and kept drawing while a loop waits for a burst.
 * Shared by the editor's viewport, the play mode and an exported game; no React, no editor store.
 */

type SystemLoader = (path: string) => Promise<ParticleSystem>

/** A system as the game's files say it: held in the editor, unsaved edits included; filed in a game. */
export function readSystems(assets: AssetSource): SystemLoader {
  return async path => particleSystemOf(await assets.read(path))
}

type EffectsWorld = {
  /** What an effect's node must hang under to play: one taken out of the scene stops. */
  scene: Object3D
  particles: ParticleSink
  invalidate(): void
}

type EffectsHost = {
  world: EffectsWorld
  load: SystemLoader
  warn(text: string): void
}

/**
 * An engine node's place in the world, and whether it plays: shown, as every parent is, and still
 * hanging under `scene` — a destroyed actor's node is taken out of it.
 */
export function anchorOf(object: Object3D, scene: Object3D): EffectAnchor {
  return {
    matrix: () => object.updateWorldMatrix(true, false).matrixWorld.elements,
    visible() {
      for (let node: Object3D | null = object; node; node = node.parent) {
        if (!node.visible) return false
        if (node === scene) return true
      }
      return false
    },
  }
}

/** The instance an effect actor's node plays, for what holds the node alone: a sequence. */
const playedAt = new WeakMap<Object3D, EffectInstance>()

/** The particle effect playing at an actor's node, or null. */
export const effectAt = (object: Object3D): EffectInstance | null => playedAt.get(object) ?? null

type Entry = {
  instance: EffectInstance
  path: string
  object: Object3D
  /** The actor's parameters as last applied, to tell an edit from a re-sync. */
  values: string
  autoActivate: boolean
  /** Spawned by a script: no actor sync touches it. */
  spawned: boolean
  /** Removed once finished (a spawned effect's auto-destroy). */
  transient: boolean
  /** Bumped at each load, so a slow read does not overwrite a newer one. */
  loading: number
  /** Its system was read and handed over. */
  ready: boolean
}

export function createEffects(host: EffectsHost) {
  const entries = new Map<string, Entry>()
  const systems = onceByKey(path => host.load(path))
  let spawnedCount = 0

  /** Reads the entry's system, then hands it over and starts it if it should run. */
  function load(entry: Entry, startActive: boolean) {
    const ticket = ++entry.loading
    entry.ready = false
    entry.instance.setSystem(null)
    if (!entry.path) return
    systems
      .get(entry.path)
      .then(system => {
        if (entry.loading !== ticket) return
        entry.ready = true
        entry.instance.setSystem(system)
        if (startActive) entry.instance.activate(true)
        host.world.invalidate()
      })
      .catch(error => host.warn(`Particle system ${entry.path}: ${messageOf(error)}`))
  }

  let held = false

  function make(object: Object3D): EffectInstance {
    const instance = createEffectInstance({
      sink: host.world.particles,
      anchor: anchorOf(object, host.world.scene),
      warn: host.warn,
    })
    instance.hold(held)
    return instance
  }

  return {
    /** One frame of the effects, `delta` seconds long: their loops, bursts and auto-destroy. */
    step(delta: number) {
      let running = false
      for (const [id, entry] of entries) {
        entry.instance.step(delta)
        if (entry.transient && entry.instance.finished) {
          entry.instance.dispose()
          entry.object.removeFromParent()
          entries.delete(id)
          continue
        }
        running ||= entry.instance.running
      }
      // A loop waiting out its delay or a burst has no particle moving to keep the image coming.
      if (running) host.world.invalidate()
    },
    /** A paused game's effects spawn nothing until it runs again, those started meanwhile too. */
    hold(next: boolean) {
      held = next
      for (const entry of entries.values()) entry.instance.hold(next)
    },
    /**
     * The effect actors as they are now, each with the engine node it stands at: added ones start,
     * changed ones follow (a new system resets, new parameters apply live), gone ones stop.
     */
    syncActors(actors: readonly { actor: ActorOf<'particleEffect'>; object: Object3D }[]) {
      const alive = new Set(actors.map(({ actor }) => actor.id))
      for (const [id, entry] of entries)
        if (!entry.spawned && !alive.has(id)) {
          entry.instance.dispose()
          entries.delete(id)
        }
      for (const { actor, object } of actors) {
        const values = JSON.stringify(actor.parameters ?? {})
        const autoActivate = actor.autoActivate ?? true
        const held = entries.get(actor.id)
        if (!held) {
          const entry: Entry = {
            instance: make(object),
            path: actor.system,
            object,
            values,
            autoActivate,
            spawned: false,
            transient: false,
            loading: 0,
            ready: false,
          }
          entry.instance.setValues(actor.parameters ?? {})
          entries.set(actor.id, entry)
          playedAt.set(object, entry.instance)
          load(entry, autoActivate)
          continue
        }
        if (held.object !== object) {
          held.object = object
          held.instance.setAnchor(anchorOf(object, host.world.scene))
          playedAt.set(object, held.instance)
        }
        if (held.values !== values) {
          held.values = values
          held.instance.setValues(actor.parameters ?? {})
        }
        if (held.path !== actor.system || held.autoActivate !== autoActivate) {
          held.path = actor.system
          held.autoActivate = autoActivate
          load(held, autoActivate)
        }
      }
      host.world.invalidate()
    },
    /** The instance an actor plays, or null. */
    instanceOf(id: string): EffectInstance | null {
      return entries.get(id)?.instance ?? null
    },
    /**
     * A system played at `object`. Active once read unless `autoActivate` is false; with
     * `autoDestroy`, removed once nothing spawns and every particle died.
     */
    spawn(
      path: string,
      object: Object3D,
      options: { autoActivate: boolean; autoDestroy: boolean },
    ) {
      const id = `spawned:${++spawnedCount}`
      const entry: Entry = {
        instance: make(object),
        path,
        object,
        values: '{}',
        autoActivate: options.autoActivate,
        spawned: true,
        transient: options.autoDestroy,
        loading: 0,
        ready: false,
      }
      entries.set(id, entry)
      playedAt.set(object, entry.instance)
      load(entry, options.autoActivate)
      return {
        instance: entry.instance,
        remove() {
          entry.instance.dispose()
          entry.object.removeFromParent()
          entries.delete(id)
        },
      }
    },
    /**
     * A system edited in its tab, played as it is held: its players keep running and take the
     * change live. Without `system`, its file is read again and its players start over.
     */
    reload(path: string, system?: ParticleSystem) {
      if (system) systems.set(path, system)
      else systems.forget(path)
      for (const entry of entries.values()) {
        if (entry.path !== path) continue
        if (system && entry.ready) entry.instance.update(system)
        else load(entry, entry.instance.active || entry.autoActivate)
      }
    },
    /** Every instance stopped and given back; the host may sync again later. */
    clear() {
      for (const entry of entries.values()) {
        entry.instance.dispose()
        if (entry.spawned) entry.object.removeFromParent()
      }
      entries.clear()
    },
  }
}
