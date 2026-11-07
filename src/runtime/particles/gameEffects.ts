import type { EffectHandle, SpawnEffectOptions } from '@game'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ActorOf } from '@/model/level'
import { EFFECTS_FOLDER, PARTICLE_SYSTEM_EXTENSION, ParticleValue } from '@/model/particleSystem'
import type { AssetSource } from '../build'
import type { ScriptLog } from '../scripting'
import type { EffectInstance } from './effectInstance'
import { nameOf } from '@shared/domain/folder'
import { DEG } from '@shared/vec3'
import { createEffects, readSystems } from './effects'

/** A script's name for a system: a project path, or a file name of `Effects/`. */
export function systemPathOf(system: string): string {
  const name = system.trim()
  if (name.toLowerCase().endsWith(PARTICLE_SYSTEM_EXTENSION)) return name
  return name.includes('/')
    ? `${name}${PARTICLE_SYSTEM_EXTENSION}`
    : `${EFFECTS_FOLDER}/${name}${PARTICLE_SYSTEM_EXTENSION}`
}

const isValue = (value: unknown): value is ParticleValue => ParticleValue.safeParse(value).success

/**
 * `game.effect` and `game.spawnEffect`: the run's particle effects as scripts drive them — an
 * effect actor's, or one played at a place. The scene's effect actors play from the start (each as
 * its Auto Activate says); a spawned one lives at a node of its own.
 */
export function createGameEffects(deps: {
  engine: Engine
  world: World
  assets: AssetSource
  log: ScriptLog
  actors: readonly { actor: ActorOf<'particleEffect'>; object: Object3D }[]
  /** The scene's effect actor of that name, still in the game. */
  find(name: string): { actor: ActorOf<'particleEffect'>; object: Object3D } | null
}) {
  const effects = createEffects({
    world: deps.world,
    load: readSystems(deps.assets),
    warn: text => deps.log('warning', text),
  })
  effects.syncActors(deps.actors)
  const handles = new Map<string, EffectHandle>()

  function handle(
    name: string,
    system: string,
    instance: EffectInstance,
    object: Object3D,
    remove: () => void,
  ): EffectHandle {
    return {
      name,
      system,
      get active() {
        return instance.active
      },
      get finished() {
        return instance.finished
      },
      activate: reset => instance.activate(reset === true),
      deactivate: () => instance.deactivate(),
      setParameter(parameter, value) {
        if (!isValue(value))
          return deps.log(
            'warning',
            `${name}.setParameter('${parameter}'): a number, [x, y, z] or '#rrggbb'`,
          )
        instance.setParameter(String(parameter), value)
      },
      getParameter: parameter => instance.parameter(String(parameter)),
      burst: (count, emitter) => instance.burst(Number(count), emitter),
      getPosition: () => [object.position.x, object.position.y, object.position.z],
      setPosition: (x, y, z) => object.position.set(x, y, z),
      destroy: remove,
    }
  }

  return {
    effect(name: string): EffectHandle | null {
      const found = deps.find(name)
      const instance = found && effects.instanceOf(found.actor.id)
      if (!found || !instance) return null
      const held = handles.get(found.actor.id)
      if (held) return held
      const made = handle(found.actor.name, found.actor.system, instance, found.object, () =>
        found.object.removeFromParent(),
      )
      handles.set(found.actor.id, made)
      return made
    },
    spawn(system: string, options: SpawnEffectOptions = {}): EffectHandle {
      const path = systemPathOf(String(system))
      const object = deps.engine.object.group()
      const [px, py, pz] = options.position ?? [0, 0, 0]
      const [rx, ry, rz] = options.rotation ?? [0, 0, 0]
      object.position.set(px, py, pz)
      object.rotation.set(rx * DEG, ry * DEG, rz * DEG)
      deps.world.scene.add(object)
      const spawned = effects.spawn(path, object, {
        autoActivate: options.autoActivate !== false,
        autoDestroy: options.autoDestroy !== false,
      })
      const parameters = Object.fromEntries(
        Object.entries(options.parameters ?? {}).filter(([, value]) => isValue(value)),
      )
      spawned.instance.setValues(parameters)
      return handle(
        nameOf(path).slice(0, -PARTICLE_SYSTEM_EXTENSION.length),
        path,
        spawned.instance,
        object,
        spawned.remove,
      )
    },
    /** One frame of the run's effects: the game's step, which its pause stops. */
    step: effects.step,
    hold: effects.hold,
    dispose() {
      effects.clear()
      handles.clear()
    },
  }
}
