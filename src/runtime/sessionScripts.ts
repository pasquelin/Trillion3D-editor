import type { ActorHandle, Game, ScriptDefinition, UiActionEvent } from '@game'
import type { Object3D } from 'trillion3d'
import type { SceneTravel } from '@/model/level'
import { bodyOf, componentsOf, createActorHandle, type ActorCore, type ActorWorld } from './actors'
import type { PlayerRig } from './character'
import { bodySamples, insideTrigger } from './components'
import type { ScriptSource } from './contract'
import { scriptProps, SCRIPT_SOURCE } from './scriptProps'
import { messageOf } from '@shared/guards'
import { callHook, definitionOf, hasHook, type ScriptInstance, type ScriptLog } from './scripting'

/** The scripts of a level's actors: loaded, attached, and their hooks called in step with the game. */
type ScriptsDeps = {
  cores: readonly ActorCore[]
  actorWorld: ActorWorld
  source: ScriptSource
  game: Game
  rig: PlayerRig
  log: ScriptLog
  handleOf(object: Object3D): ActorHandle | null
  /** The triggers a sequence player waits on, watched though no script hears them. */
  watched?: ReadonlySet<string>
  /** The player entered one of `watched`, after its scripts heard it. */
  entered?(id: string): void
  /** A volume's door takes the player to another scene: a step with no code, as a button's click. */
  openScene(travel: SceneTravel): void
}

export type ScriptsOfActors = {
  /** `onStart` of every script, once, before the first frame. */
  start(): void
  /** `onUpdate`, then the trigger and collision hooks of the frame. */
  step(dt: number): void
  /** An interface element was acted on: `onUiAction` of every living script. */
  uiAction(event: UiActionEvent): void
  /** An actor left the game: its scripts' `onDestroy`, and they are heard no more. */
  destroyed(core: ActorCore): void
  /** The game stops: `onDestroy` of every living script, if they started. */
  stop(): void
}

type Trigger = {
  core: ActorCore
  scripts: ScriptInstance[]
  inside: boolean
  /** The scene the volume takes the player to (`changeScene`), if any. */
  travel: SceneTravel | undefined
  /** Whether a sequence player waits on it (`watched`). */
  plays: boolean
  /**
   * Whether the player has stood outside it since the scene began: the door they arrive by is the
   * way back, and takes them nowhere until they have left it — else the two scenes would send
   * them to and fro. Its scripts keep their rule: `onTriggerEnter` is heard on the first frame.
   */
  armed: boolean
}

export async function attachScripts(deps: ScriptsDeps): Promise<ScriptsOfActors> {
  const { game, rig, log } = deps
  const definitions = await loadAll(deps)
  const instances: ScriptInstance[] = []
  const byActor = new Map<string, ScriptInstance[]>()
  const unhear: (() => void)[] = []
  const contacts: { instance: ScriptInstance; other: Object3D | null }[] = []

  for (const core of deps.cores)
    for (const component of componentsOf(core, 'script')) {
      const path = component.props[SCRIPT_SOURCE]
      const definition = typeof path === 'string' ? definitions.get(path) : undefined
      if (typeof path !== 'string' || !definition) continue
      const self = createActorHandle(
        core,
        deps.actorWorld,
        scriptProps(definition, component.props),
      )
      const instance: ScriptInstance = {
        path,
        actor: core.name,
        definition,
        self,
        faults: 0,
        armed: true,
      }
      instances.push(instance)
      byActor.set(core.id, [...(byActor.get(core.id) ?? []), instance])
      if (hasHook(instance, 'onCollision')) hearContacts(core, instance)
    }

  function hearContacts(core: ActorCore, instance: ScriptInstance) {
    const body = bodyOf(core.object)
    if (!body)
      return log(
        'warning',
        `${instance.path} on ${core.name}: onCollision needs the actor to have physics`,
      )
    unhear.push(body.on('contact', event => void contacts.push({ instance, other: event.other })))
  }

  // A volume is watched for its scripts' trigger hooks, for the scene it takes the player to, and
  // for the sequence players waiting on it.
  const triggers: Trigger[] = deps.cores.flatMap(core => {
    const scripts = (byActor.get(core.id) ?? []).filter(
      i => hasHook(i, 'onTriggerEnter') || hasHook(i, 'onTriggerLeave'),
    )
    if (core.actor.kind !== 'trigger') return []
    const travel = core.actor.changeScene
    const plays = deps.watched?.has(core.id) ?? false
    return scripts.length || travel || plays
      ? [{ core, scripts, inside: false, travel, plays, armed: false }]
      : []
  })
  const scratch = deps.actorWorld.engine.math.vector3()

  const touches = (trigger: Trigger, feet: [number, number, number]) => {
    if (trigger.core.actor.kind !== 'trigger') return false
    const { object } = trigger.core
    const volume = trigger.core.actor
    object.updateWorldMatrix(true, false)
    return bodySamples(feet, rig.height).some(([x, y, z]) => {
      const local = object.worldToLocal(scratch.set(x, y, z))
      return insideTrigger([local.x, local.y, local.z], volume)
    })
  }

  const checkTriggers = () => {
    const feet = rig.feet()
    if (!feet) return
    for (const trigger of triggers) {
      if (!trigger.core.alive) continue
      const inside = touches(trigger, feet)
      const armed = trigger.armed
      if (!inside) trigger.armed = true
      if (inside === trigger.inside) continue
      trigger.inside = inside
      for (const instance of trigger.scripts)
        callHook(
          instance,
          inside ? 'onTriggerEnter' : 'onTriggerLeave',
          [instance.self, game, rig.handle],
          log,
        )
      // As its scripts do, from the first frame; before a change of scene, which ends the run.
      if (inside && trigger.plays) deps.entered?.(trigger.core.id)
      // After its scripts: one saving the score as the player walks out sees it saved in time.
      if (inside && armed && trigger.travel) deps.openScene(trigger.travel)
    }
  }

  const flushContacts = () => {
    for (const { instance, other } of contacts.splice(0))
      if (instance.self.alive)
        callHook(
          instance,
          'onCollision',
          [instance.self, game, other ? deps.handleOf(other) : null],
          log,
        )
  }

  /** Whether `onStart` ran: a run that never began tells no script it ends. */
  let started = false
  return {
    start() {
      started = true
      for (const instance of instances)
        if (instance.self.alive) callHook(instance, 'onStart', [instance.self, game], log)
    },
    step(dt) {
      for (const instance of instances)
        if (instance.self.alive) callHook(instance, 'onUpdate', [instance.self, game, dt], log)
      checkTriggers()
      flushContacts()
    },
    uiAction(event) {
      for (const instance of instances)
        if (instance.self.alive) callHook(instance, 'onUiAction', [instance.self, game, event], log)
    },
    destroyed(core) {
      for (const instance of byActor.get(core.id) ?? [])
        callHook(instance, 'onDestroy', [instance.self, game], log)
    },
    stop() {
      if (started)
        for (const instance of instances)
          if (instance.self.alive) callHook(instance, 'onDestroy', [instance.self, game], log)
      for (const off of unhear) off()
      contacts.length = 0
    },
  }
}

/** Every script the actors name, each loaded once; one that fails is logged and left out. */
async function loadAll({
  cores,
  source,
  log,
}: ScriptsDeps): Promise<Map<string, ScriptDefinition>> {
  const paths = new Set<string>()
  for (const core of cores)
    for (const component of componentsOf(core, 'script')) {
      const path = component.props[SCRIPT_SOURCE]
      if (typeof path === 'string' && path) paths.add(path)
      else log('warning', `${core.name} has a script component with no script file`)
    }
  const loaded = new Map<string, ScriptDefinition>()
  await Promise.all(
    [...paths].map(async path => {
      try {
        loaded.set(path, definitionOf(await source.load(path), path))
      } catch (error) {
        const message = messageOf(error)
        log('error', message.includes(path) ? message : `${path}: ${message}`)
      }
    }),
  )
  return loaded
}
