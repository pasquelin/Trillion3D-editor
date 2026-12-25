import type { ActorHandle, Game, GameData, SavedData, SpawnOptions, Ui, WheelState } from '@game'
import type { Material, Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { at, meshActor, uniqueName } from '@/model/factory'
import type { Actor, ActorOf, Level } from '@/model/level'
import type { ProjectAudio } from '@/model/sound'
import {
  actorCore,
  createActorHandle,
  fall,
  modelIn,
  nothing,
  ownOf,
  unbornHandle,
  type ActorCore,
  type ActorWorld,
} from './actors'
import { makeBody } from './bodies'
import { createAnimators, stillAnimators } from './animator'
import { createRagdolls } from './ragdolls'
import { createGameEffects } from './particles/gameEffects'
import { createSessionSounds } from './audio/sessionSounds'
import { actorIdOf, buildActor, type AssetSource } from './build'
import { freeAfterFrame } from './afterFrame'
import { releaseObject } from './lightFiles'
import { createPlayerRig } from './character'
import { createIntents } from './intents'
import { makeJoints } from './joints'
import { makeVehicles } from './vehicle'
import { kernelFailure } from './bloomKernel'
import { createPost } from './post'
import { createCameraFocus } from './cameraFocus'
import { createLevelSky } from './sky/levelSky'
import type { ScriptSource } from './contract'
import type { PlayedLevel } from './gameSettings'
import { createGameApi } from './gameApi'
import type { GameInput } from './input'
import { createLevelSync } from './levelSync'
import { destroyForGood } from './objectGone'
import { unwearMaterialFile } from './materialFiles'
import { ownedMaterials } from './ownedMaterials'
import { groundSurfaceAt, loadGroundFiles } from './groundLayers'
import { terrainFilesOf } from './terrainFiles'
import { infosOf } from '@/model/landscape'
import { createWorldLayersSync } from './terrainSync'
import { createFoliageSurface } from './foliageSurface'
import { createGrassField } from './grassField'
import { runEach } from '@shared/collections'
import { messageOf } from '@shared/guards'
import type { ScriptLog } from './scripting'
import { attachScripts, type ScriptsOfActors } from './sessionScripts'
import { createMotion } from './sessionMotion'
import { createGameStreaming } from './gameStreaming'
import { createStreamingSources } from './sessionStreaming'
import {
  createGameSequences,
  stillSequences,
  type SequenceCarry,
  type SequenceModule,
  type SequenceStage,
} from './sequences'
import type { SequencePlayerHost } from './sequencePlayer'
import { avatarFrameOf } from './sequenceAvatarFrame'
import { lockableActions } from './lockableActions'
import { subtreeIds } from '@/model/hierarchy'
import { holderOf } from './mounts'
import { standIn } from './standIns'
import { worldPace } from './sequencePace'
import { createSequenceVoices } from './sequenceVoice'
import { soundLoader } from './audio/pageContext'
import type { WorldAudio } from './audio/worldAudio'
import type { GuiLayer } from './ui/guiLayer'

/**
 * An actor a sequence carries, as the run streams round it: in the world while its own switch is
 * on and the one it hangs under stands (`stands`); its source standing while it does.
 */
type Carried = {
  stands(): boolean
  /** What hangs under it, carried too: told again whenever this one is. */
  below: Set<Carried>
  /** Its source stood or taken down as `stands` says now, then the same for what hangs under it. */
  restand(): void
}

/**
 * One run of a level: its actors built, its bodies made, its scripts started; then a step per
 * frame, until the game stops or restarts it. Everything it adds to the world, it takes away.
 */
export type SessionHost = {
  engine: Engine
  world: World
  assets: AssetSource
  scripts: ScriptSource
  input: GameInput
  /** `game.ui`: the HUD's texts and the interfaces. */
  ui: Ui
  /** The interfaces this run opens, binds and hears gestures from. */
  gui: GuiLayer
  log: ScriptLog
  /**
   * The game's Level Sequences, read once for every run; null while the project switches the
   * animation off: none plays, and whatever is asked of one answers a still handle
   * (`stillSequences`); no model plays either, `self.anim` still (`stillAnimators`).
   */
  sequences?: readonly SequenceModule[] | null
  /**
   * What the game holds of its sequences from one run to the next: its start sequence, the plays
   * carrying over a change of scene (`SequenceCarry`). Absent, none.
   */
  carry?: SequenceCarry
  /**
   * The scene the run plays, as the game knows it — its project path, null for the level given
   * without one —: a play carried back into the scene it was begun in plays its actors there.
   */
  scene?: string | null
  /** `game.data`: the game's tables and JSON files, read once for every run. */
  data: GameData
  /** Project Settings › Audio: the sound classes' volumes and concurrency. */
  audio?: ProjectAudio
  /**
   * The page's sound as the game reaches it (`worldAudio`): its Ambient Sounds, its scripts' and
   * its sequences' sounds play through it, and none is made while the project switches the audio
   * off.
   */
  sound: WorldAudio
  /** `game.saved`: the game's, for every scene and visit (`gameSave.ts`). */
  saved: SavedData
  /** A script asked for the level from the start; the game does it between two frames. */
  restart(): void
  /** A script asked for another scene (`game.loadScene`); between two frames too. */
  loadScene(scene: string, start?: string): void
  /**
   * A step the scene takes with no code — an event's « then », a play's end, a button's click, a
   * trigger's door — asked for another scene: as `loadScene`, unless the game is changing scene.
   */
  openScene(scene: string, start?: string): void
  /** `game.newGame()`: the saved values forgotten, the start scene. */
  newGame(): void
  /** The game's pause (`game.paused`), which the game holds over every run. */
  paused(): boolean
  pause(paused: boolean): void
  /** The HUD's texts and messages shown over the game, or hidden while a sequence player hides
   *  them — the interfaces stay —; absent, nothing is drawn over the game. */
  showHud?(shown: boolean): void
  /** Whether the game still wants this run: false once it was disposed while the run was made. */
  wanted(): boolean
}

export type Session = {
  readonly game: Game
  readonly time: number
  /** What its sounds play now, heard from its camera (`sound.status`). */
  sounds(): ReturnType<ReturnType<typeof createSessionSounds>['readings']>
  /** The level's actors as edited while it plays: its vehicles and its ragdolls tuned to them
   *  (`makeVehicles`, `createRagdolls`). */
  tune(actors: readonly Actor[]): void
  /** Each wheel of the vehicle the player drives, after the last step; none on foot. */
  wheels(): WheelState[]
  step(dt: number): void
  dispose(): void
}

/** A spawned body's default kilograms: the engine's density would make a 25 cm ball weigh 65 kg. */
const SPAWNED_MASS = 1

/** The model at or under the actor `id`: an avatar's look, under its Player Start. */
function modelUnder(level: Level, id: string): string | null {
  const under = new Set(subtreeIds(level, id))
  return level.actors.find(one => one.kind === 'model' && under.has(one.id))?.id ?? null
}

/** `level` as `playedLevel` settled it: the game mode its project gives it is in it already. */
export async function startSession(host: SessionHost, level: PlayedLevel): Promise<Session | null> {
  const { engine, world, log } = host
  const { scene } = world
  /** Whether the project leaves the animation on: its models and its sequences play. */
  const animated = host.sequences !== null
  /**
   * What the run made, each part listed with what lets it go as soon as it is made: `dispose` lets
   * them go the last made first — the interface and the scripts, the sequences before the ragdolls
   * and animators that pose what they spawned, every handle's last reading before the nodes go, the
   * level's root last —, so a start that fails anywhere lets go of exactly what it made.
   */
  const parts: [part: string, letGo: () => void][] = []
  const made = (part: string, letGo: () => void) => void parts.push([part, letGo])
  /** How a step of letting the run go that throws — a joint whose body went first, a part of a
   *  world that is gone — is said: each goes on its own (`runEach`), the others still let go. */
  const refused = (what: string) => (error: unknown) =>
    log('warning', `Ending the run, ${what}: ${messageOf(error)}`)
  let ended = false
  /** Once, whichever comes first: the game ends the run, its start fails, or the game went while
   *  the run was made. Never throws: a start that failed is told its own error. */
  const dispose = () => {
    if (ended) return
    ended = true
    runEach(
      parts.toReversed(),
      ([, letGo]) => letGo(),
      (error, [part]) => refused(part)(error),
    )
  }
  // The world outlives a start that fails, and the game enters the scene before it again there:
  // what this run made goes with it, its sounds, its sources and its scripts' listeners too.
  try {
    const root = engine.object.group()
    // Last: what a failure left hung under it goes with it.
    made('root', () => root.destroy())
    root.name = level.name
    scene.add(root)
    const levelSky = createLevelSky(engine, world, {
      assets: host.assets,
      warn: text => log('warning', text),
    })
    made('sky', () => levelSky.dispose())
    levelSky.apply(level.settings)
    const post = createPost(engine, world, host.assets, (path, reading, why = '') => {
      if (reading === 'failed') log('warning', kernelFailure(path, why))
    })
    made('post', () => post.undo())
    for (const reason of post.apply(level.settings.post))
      log('warning', `Level post setting refused: ${reason}`)
    // The camera on air lays its focus over the level's depth of field, given back by `post.undo`.
    const focus = createCameraFocus(engine, post)
    world.physics.gravity = { x: 0, y: -level.settings.gravity, z: 0 }
    const sync = createLevelSync(engine, scene, root, host.assets, { editor: false, world })
    made('level', () => {
      // A model still streaming lands in a level that is going no more (a restart).
      sync.stop()
      // Each level object is taken off the root (`clear`) with what it read and wore for itself —
      // its model, its own materials, its lights' files, a material file —, then destroyed, every
      // one though `clear` refused one: what they loaded stays held by the world until they are.
      const placed = Array.from(sync.entries(), entry => entry.object)
      try {
        sync.clear()
      } finally {
        runEach(
          placed,
          object => {
            if (object._alive) object.destroy()
          },
          refused('a node'),
        )
      }
    })
    sync.sync(level)
    // The terrains and scatters, walked on: each terrain's components height fields once it is made.
    const terrainFiles = terrainFilesOf(host.assets)
    const landscape = createWorldLayersSync(root, {
      engine,
      world,
      scene,
      assets: host.assets,
      files: terrainFiles,
      editor: false,
      onChange: () => {},
      warn: text => log('warning', text),
    })
    made('landscape', () => landscape.dispose())
    landscape.sync(level)
    // Read together: the level's lights with their files on, the terrains solid underfoot and what
    // `game.surfaceAt` reads at once (the weights pictures). Play starts once they are — not once
    // every model has streamed.
    await Promise.all([
      sync.lightsReady(),
      landscape.ready(level).catch(error => log('warning', `Terrain: ${messageOf(error)}`)),
      loadGroundFiles(level.world?.layers ?? [], terrainFiles),
    ])
    // The game was disposed while the files were read: what was made goes, and nothing more is built
    // on a world that is going.
    if (!host.wanted()) {
      dispose()
      return null
    }

    // The painted foliage, streamed round the camera as the editor draws it.
    const eye = engine.math.vector3()
    const eyeAt = () => world.camera.getWorldPosition(eye)
    const foliage = createFoliageSurface(root, {
      engine,
      scene,
      assets: host.assets,
      eye: eyeAt,
      onChange: () => {},
      warn: text => log('warning', text),
      density: () => world.foliage,
    })
    made('foliage', () => foliage.dispose())
    foliage.sync(level.foliage)
    made(
      'scatter',
      landscape.scatter.onPlaced(sets => foliage.draw('scatter', sets)),
    )
    const grass = createGrassField(
      terrainFiles,
      () => {},
      () => world.foliage.grassDensityScale,
    )
    grass.sync(level)
    made(
      'frames',
      world.onFrame(() => {
        const sets = grass.update(eyeAt())
        if (sets) foliage.draw('grass', sets)
        foliage.frame()
      }),
    )
    root.updateMatrixWorld(true)

    const cores = new Map<string, ActorCore>()
    /** The objects that are an actor's own, for the sounds' rays to tell an actor by. */
    const actorObjects = new Set<Object3D>()
    /** The handles `game.find` gives out, with no props. */
    const handles = new Map<string, ActorHandle>()
    const handleOf = (id: string | null) => (id ? (handles.get(id) ?? null) : null)
    const streaming = createStreamingSources(world, text => log('warning', text))
    made('streaming', () => streaming.dispose())
    let time = 0
    /** The actors destroyed and not buried yet, their nodes whole until the world drew a frame
     *  without them (`buryFallen`): a contact heard earlier in theirs may still name one, a script
     *  read it. */
    const unburied: ActorCore[] = []
    const intents = createIntents(
      text => log('warning', text),
      id => cores.get(id)?.name ?? id,
    )
    let scripts: ScriptsOfActors | null = null
    /** The materials of their own a script's colour gave meshes wearing a shared material file,
     *  given back with the run — before its nodes go, the shared build worn again. */
    const owned = ownedMaterials()
    made('owned materials', () => owned.release())

    const actorWorld: ActorWorld = {
      engine,
      // The rig goes with the run: once it ended no player stands, and none is near.
      playerDistance: point => (ended ? Infinity : rig.distanceTo(point)),
      destroy: core => destroy(core),
      warn: text => log('warning', text),
      intents,
      animation: id => animators.control(id),
      ragdoll: id => ragdolls.control(id),
      // Read by a script once the run has begun: its vehicles are made by then.
      wheels: id => vehicles.of(id)?.wheels() ?? [],
      ownMaterial: owned.own,
    }
    /** How many actors of the run bear each name: a level actor's for the whole run, as a script
     *  may hold its handle once destroyed, a spawn's while it stands. */
    const named = new Map<string, number>()
    const tally = (name: string, by: number) => {
      const bearers = (named.get(name) ?? 0) + by
      if (bearers > 0) named.set(name, bearers)
      else named.delete(name)
    }
    const addCore = (actor: Actor, object: Object3D) => {
      const core = actorCore(actor, object)
      const handle = createActorHandle(core, actorWorld, {})
      cores.set(actor.id, core)
      tally(actor.name, 1)
      actorObjects.add(object)
      handles.set(actor.id, handle)
      return handle
    }
    for (const { actor, object } of [...sync.entries()]) {
      try {
        makeBody(scene, object, actor)
      } catch (error) {
        log('warning', `${actor.name}: the engine refused its physics (${messageOf(error)})`)
      }
      addCore(actor, object)
    }
    // The Physics constraints, once every body they hold is made; the world keeps each until it is
    // taken out.
    const joints = makeJoints(
      engine,
      world,
      level.actors.filter((actor): actor is ActorOf<'constraint'> => actor.kind === 'constraint'),
      id => cores.get(id)?.object ?? null,
      text => log('warning', text),
    )
    // One by one: a joint whose body a script destroyed may be refused.
    made('joints', () => runEach(joints, joint => world.physics.remove(joint), refused('joint')))
    // The vehicles, standing on bodies made: the avatar's driven, the others parked.
    const vehicles = makeVehicles(
      engine,
      world,
      level.actors,
      id => cores.get(id)?.object ?? null,
      text => log('warning', text),
    )
    made('vehicles', () => vehicles.dispose())
    /** The scripts' spawns standing — the run's alone, mesh and all —, each with the own material it
     *  was built in, which a script may have swapped for another on its mesh since. */
    const spawns = new Map<Object3D, Material | null>()
    made('spawns', () =>
      runEach(spawns, ([object, own]) => destroyForGood(object, world, own), refused('a spawn')),
    )

    /**
     * An actor destroyed, once a frame drew the world without it: its handles give its node out no
     * more, and the material file it wears and its lights' files are let go — freed after the next
     * frame, which draws it no more. A spawn's node goes, the run's alone, with its own material,
     * and no core, handle or name of it is kept. A level actor's node, its model and its own
     * materials go with the run: its animator, its ragdoll or a sequence may still pose its model.
     */
    const bury = (core: ActorCore) => {
      if (core.fallen) core.fallen.object = null
      const { object } = core
      // A level actor's: none kept (`undefined`); a spawn built in no own material: null.
      const own = spawns.get(object)
      if (own === undefined) {
        unwearMaterialFile(object, world)
        releaseObject(object, world)
        return
      }
      spawns.delete(object)
      cores.delete(core.id)
      handles.delete(core.id)
      tally(core.name, -1)
      destroyForGood(object, world, own)
    }
    /** After the next frame the world draws, the game paused or not, or a second at the latest
     *  (`freeAfterFrame`): each actor fallen since buried on its own, one that throws said and the
     *  others still buried. None once the run ended, which let them go with itself. */
    const buryFallen = () => {
      if (ended) return
      runEach(unburied.splice(0), bury, (error, core) =>
        log('warning', `${core.name} could not be let go: ${messageOf(error)}`),
      )
    }
    const destroy = (core: ActorCore) => {
      // Ended, its node may be destroyed: a script's late call does nothing.
      if (!core.alive || ended) return
      // Its handles answer what is read now, its node read for the last time.
      fall(core, actorWorld)
      actorObjects.delete(core.object)
      scripts?.destroyed(core)
      vehicles.remove(core.id)
      streaming.remove(core)
      // A car's wheels, as all its children, go through here with it.
      for (const child of cores.values()) if (child.actor.parentId === core.id) destroy(child)
      // Out of the scene now; buried once a frame drew the world without it, which a world drawing
      // on demand — the game paused — is asked for: one burial for all that fall before it.
      core.object.removeFromParent()
      if (unburied.push(core) === 1) freeAfterFrame([{ dispose: buryFallen }], world)
    }

    /** The number each spawned shape's names go on from: none given twice in the run, and no
     *  spawn reads every name given before it. Named as the editor names a copy (`uniqueName`):
     *  the shape's name itself first (`Box`, never ending in a number), then numbered on. */
    const counts = new Map<string, number>()
    const spawnName = (shape: string) => {
      const next = counts.get(shape)
      // Worn: an actor's name now, or one a spawn was given — the shape's own, every number below.
      const name = uniqueName(
        shape,
        tried => named.has(tried) || (next !== undefined && tried === shape),
        { from: next ?? 2 },
      )
      counts.set(shape, name === shape ? 2 : Number(name.slice(shape.length + 1)) + 1)
      return name
    }
    const spawn = (shape: Parameters<Game['spawn']>[0], options: SpawnOptions): ActorHandle => {
      const name = options.name ?? spawnName(shape.charAt(0).toUpperCase() + shape.slice(1))
      const base = meshActor(
        shape,
        name,
        at(options.position ?? [0, 0.5, 0], {
          rotation: options.rotation ?? [0, 0, 0],
          scale: options.scale ?? [1, 1, 1],
        }),
      )
      const size = Object.fromEntries(
        Object.entries(options.size ?? {}).filter(([, value]) => Number.isFinite(value)),
      )
      const actor: Actor = {
        ...base,
        size: { ...base.size, ...size },
        material: { ...base.material, color: options.color ?? base.material.color },
        physics: options.physics ?? 'none',
        mass: options.mass !== undefined && options.mass > 0 ? options.mass : SPAWNED_MASS,
        tags: options.tags ?? [],
      }
      // Asked once the run ended (a script's late timer): built in no world, fallen from the start.
      if (ended) return unbornHandle(actor, actorWorld)
      const object = buildActor(engine, actor, host.assets, { editor: false, world })
      // Read as it is built: the one it wears when it goes may be a script's.
      const own = ownOf(object)
      try {
        scene.add(object)
        makeBody(scene, object, actor)
      } catch (error) {
        // Its body refused: nothing of it stays, never drawn, and the script hears why.
        destroyForGood(object, undefined, own)
        throw error
      }
      spawns.set(object, own)
      return addCore(actor, object)
    }

    const alive = () => [...cores.values()].filter(core => core.alive)
    /** The actor standing that a script names, by name (the first) or by handle. */
    const coreNamed = (actor: unknown): ActorCore | null => {
      if (typeof actor === 'string') {
        for (const core of cores.values()) if (core.alive && core.name === actor) return core
        return null
      }
      if (typeof actor !== 'object' || actor === null || !('id' in actor)) return null
      const core = typeof actor.id === 'string' ? cores.get(actor.id) : undefined
      return core?.alive ? core : null
    }
    /** Whether a sequence player playing locks the player's controls. */
    let controlsLocked = false
    const rig = createPlayerRig(engine, world, level, id => cores.get(id)?.object ?? null, {
      input: lockableActions(host.input, () => controlsLocked),
      intents,
      warn: text => log('warning', text),
      info: text => log('info', text),
      vehicles,
    })
    made('rig', () => rig.dispose())
    // The scene's particle effects, each as its Auto Activate says; scripts reach them by name.
    const effectOf = (core: ActorCore | undefined) =>
      core?.alive && core.actor.kind === 'particleEffect'
        ? { actor: core.actor, object: core.object }
        : null
    const effects = createGameEffects({
      engine,
      world,
      assets: host.assets,
      log,
      actors: [...cores.values()].flatMap(core => effectOf(core) ?? []),
      find: name => effectOf(coreNamed(name) ?? undefined),
    })
    made('effects', () => effects.dispose())
    const objectOfActor = (actor: unknown) => coreNamed(actor)?.object ?? null
    // The scene's Ambient Sounds and Audio Volumes, heard from the game's camera.
    const sounds = createSessionSounds({
      engine,
      world,
      assets: host.assets,
      log,
      audio: host.audio,
      sound: host.sound,
      actors: () => cores.values(),
      actorObjects,
      avatar: () => rig.avatar,
      objectOf: objectOfActor,
    })
    made('sounds', () => sounds.dispose())
    const gameStreaming = createGameStreaming({
      streaming,
      log,
      coreNamed,
      modelOf: core => (core.actor.kind === 'model' ? modelIn(core.object) : null),
      // Up its parents to the actor's group: no walk of every actor at each cell.
      actorOfModel: model => {
        const id = actorIdOf(model)
        return id && cores.get(id)?.alive ? handleOf(id) : null
      },
    })
    made('gameStreaming', () => gameStreaming.dispose())
    const api = createGameApi({
      engine,
      world,
      input: host.input,
      ui: host.ui,
      data: host.data,
      player: rig.handle,
      post: post.handle,
      log,
      clock: () => time,
      find: name => handleOf(coreNamed(name)?.id ?? null),
      findAll: tag =>
        alive().flatMap(core => (core.tags.includes(tag) ? (handles.get(core.id) ?? []) : [])),
      spawn,
      restart: host.restart,
      loadScene: host.loadScene,
      newGame: host.newGame,
      saved: host.saved,
      paused: host.paused,
      pause: host.pause,
      sequence: name => cinematics.find(name),
      playSequence: (name, options) => cinematics.launch(name, options),
      effects,
      sounds: sounds.api,
      streaming: gameStreaming,
      surfaceAt: (x, z) =>
        groundSurfaceAt(level.world?.layers ?? [], terrainFiles, infosOf(level), x, z),
    })
    made('api', () => api.clear())
    const motion = createMotion(cores.values())
    const models = [...cores.values()].flatMap(core =>
      core.actor.kind === 'model' ? [{ actor: core.actor, object: core.object }] : [],
    )
    const emit = (event: string, data: Record<string, unknown>) => api.game.emit(event, data)
    // With the animation off, no model asks the engine for a mixer nor reads a clip or a graph:
    // `self.anim` answers a still control.
    const animators = animated
      ? createAnimators({ engine, assets: host.assets, log, emit, models })
      : stillAnimators({ emit, models })
    made('animators', () => animators.dispose())
    // Before the animators go, each reading its clip as it stands, and before the nodes: from now on
    // every handle answers where its actor stood as the run ended, and gives out no node — one
    // still waiting for its burial too, let go with the run.
    made('handles', () => {
      unburied.length = 0
      runEach(cores.values(), core => {
        fall(core, actorWorld)
        if (core.fallen) core.fallen.object = null
      })
    })
    const ragdolls = createRagdolls({
      log,
      events: engine.RAGDOLL_EVENTS,
      read: path => host.assets.read(path),
      clipOf: (id, clip) => animators.clipOf(id, clip),
      emit: (event, data) => api.game.emit(event, data),
      listened: api.listened,
      actorNameOf: object => handleOf(actorIdOf(object))?.name ?? null,
      objectOf: objectOfActor,
      models,
    })
    made('ragdolls', () => ragdolls.dispose())
    // The actor the player plays, which a sequence's Player binding drives, and the model under it
    // its Skeletal Animation track plays on (the avatar's look, under its Player Start).
    const avatar = rig.avatar ? actorIdOf(rig.avatar) : null
    // Out of this scope's closures: the subtree's set is not kept for the whole run.
    const avatarModel = avatar ? modelUnder(level, avatar) : null
    /**
     * What a sequence player does to the game while it plays, each given back as it ends — unless
     * a script changed it meanwhile (a settings menu's look speed, an avatar shown): that stands.
     */
    let avatarShown = true
    let lookSpeed: number | null = null
    const stage: SequenceStage = {
      // The engine's controller runs on — the pointer stays locked, the body falls and lands but
      // under a cut camera (`PlayerRig.viewed`) —: the rig reads the control map at rest, and the
      // pointer turns the look by nothing. The engine has no switch for that alone
      // (docs/fr/ecarts-moteur.md).
      lockControls: locked => {
        controlsLocked = locked
        if (locked) {
          lookSpeed = world.controls.lookSpeed
          world.controls.lookSpeed = 0
        } else if (world.controls.lookSpeed === 0) world.controls.lookSpeed = lookSpeed
      },
      hideAvatar: hidden => {
        const body = rig.avatar
        if (!body) return
        if (hidden) {
          avatarShown = body.visible
          body.visible = false
        } else if (!body.visible) body.visible = avatarShown
      },
      hideHud: hidden => host.showHud?.(!hidden),
      driveAvatar: driven => rig.hold?.(driven),
      pressed: key => host.input.pressed(key),
      on: (event, listener) => api.game.on(event, () => listener()),
      // A step with no code, as a button's click and a trigger's door take it.
      loadScene: ({ scene, start }) => host.openScene(scene, start),
      blendReads: camera => rig.underBlend?.(camera),
    }
    /** The scene's Sequence Players, and the avatar a sequence's Player binding plays. */
    const players = {
      scene: host.scene,
      players: level.actors.filter(
        (actor): actor is ActorOf<'sequencePlayer'> => actor.kind === 'sequencePlayer',
      ),
      avatar:
        avatar === null
          ? null
          : { id: avatar, frameOf: (standInId: string) => avatarFrameOf(level, standInId, avatar) },
    }
    /** What the sequences carry, by node: each stands in the world while its own switch is on and
     *  the one it hangs under stands, told again as either changes (`restand`). */
    const carried = new Map<Object3D, Carried>()
    /** What the run lends its sequences' plays: its actors, its models, its view, its sounds. */
    const lent: SequencePlayerHost = {
      engine,
      world,
      bound: id => {
        const core = cores.get(id)
        if (!core?.alive) return null
        return {
          actor: core.actor,
          object: core.object,
        }
      },
      model: id =>
        animators.sequenceModel(id) ??
        (id === avatar && avatarModel ? animators.sequenceModel(avatarModel) : null),
      // The cuts lend the world their cameras, each heard by the rig: the controller is stepped
      // only while the game's own camera is on air (`PlayerRig.viewed`).
      view: {
        get camera() {
          return world.camera
        },
        set camera(next) {
          world.camera = next
          rig.viewed?.()
        },
      },
      emit: (event, data) => api.game.emit(event, data),
      log,
      voices: () =>
        createSequenceVoices(
          host.sound.context,
          soundLoader(host.assets),
          text => log('warning', text),
          group => sounds.bus(group),
          // The sounds of a sequence keep its pace: the world's clock, and its ears.
          worldPace(world),
          // Cut while the audio is off, started again where the clock says once it is back.
          host.sound.onSwitch,
        ),
      // A spawnable is drawn and animated; scripts and physics know the scene's actors only. One
      // hung under another rides its mount, a camera rig's.
      spawn: (actor, parent) => {
        const built = standIn(
          {
            engine,
            scene,
            parent: parent ? holderOf(parent) : scene,
            assets: host.assets,
            options: { editor: false, world },
          },
          actor,
        )
        const { object, presence } = built
        // A spawned model plays its own animation and the sequence's track, as a placed one does;
        // not an actor of the scene's (no handle, no script), but a source as the start gives one,
        // standing while the actor does.
        let source: () => void = nothing
        let streams = false
        const above = parent ? (carried.get(parent) ?? null) : null
        const node: Carried = {
          stands: () => presence.spawned && (above?.stands() ?? true),
          below: new Set(),
          restand() {
            const on = node.stands()
            if (on !== streams) {
              streams = on
              source()
              source = on ? streaming.adopt(actor, object) : nothing
            }
            for (const one of node.below) one.restand()
          },
        }
        above?.below.add(node)
        carried.set(object, node)
        node.restand()
        const drops = [
          sync.standFor(actor.id, object),
          () => {
            carried.delete(object)
            above?.below.delete(node)
            source()
          },
          ...(actor.kind === 'model'
            ? [animators.adopt(actor, object), ragdolls.adopt(actor, object)]
            : []),
        ]
        return {
          actor,
          object,
          // Out of the world (its Spawned track, its section), its node is off the scene — its
          // ragdoll out of the physics with it, and what hangs under it too —, and neither streams
          // round itself until it is back (`restand`).
          presence: {
            get spawned() {
              return presence.spawned
            },
            set spawned(on: boolean) {
              if (on === presence.spawned) return
              presence.spawned = on
              node.restand()
            },
          },
          // Each part on its own, then the stand-in, though one refuses: the first refusal said after.
          remove: () => runEach([...drops, () => built.remove()], step => step()),
        }
      },
    }
    // After the ragdolls and animators: it goes before them, which pose what it spawned.
    const cinematics = animated
      ? createGameSequences(host.sequences ?? [], players, stage, lent, host.carry)
      : stillSequences(players, stage, log, host.carry)
    made('cinematics', () => cinematics.dispose())
    // Side by side: the sources' code is fetched while the scripts compile. Held as soon as they
    // stand, so an actor destroyed meanwhile takes its own away; a refusal is said where awaited.
    const added = Promise.all([...cores.values()].map(core => streaming.attach(core)))
    added.catch(() => undefined)
    const attached = await attachScripts({
      cores: [...cores.values()],
      actorWorld,
      source: host.scripts,
      game: api.game,
      rig,
      log,
      handleOf: object => handleOf(actorIdOf(object)),
      watched: cinematics.triggers,
      entered: id => cinematics.entered(id),
      openScene: stage.loadScene,
    })
    scripts = attached
    made('scripts', () => attached.stop())
    // The game went while the scripts compiled, or their sources were fetched: no interface opens
    // and no script starts on a game and a world that are gone.
    if (!host.wanted()) {
      dispose()
      return null
    }
    await added
    if (!host.wanted()) {
      dispose()
      return null
    }
    // Before `onStart`: a script that sets an interface's text there finds it open. Ended though it
    // refused to begin halfway.
    made('gui', () => host.gui.end())
    host.gui.begin(level.settings.gui, {
      state: api.game.state,
      component: (entity, component, field) => {
        const core = cores.get(entity) ?? [...cores.values()].find(one => one.name === entity)
        const found = core?.actor.components.find(
          one => one.id === component || one.type === component,
        )
        return found?.props[field]
      },
      action: event => {
        attached.uiAction(event)
        api.game.emit('UiAction', event)
      },
      // A button's own click, no script needed: a sequence played anew as game.playSequence plays
      // it, a scene opened as a trigger's door opens it. None once the run is over: the run ends
      // the interfaces (`gui.end`), which let go of this bridge. Its interface the interfaces
      // close themselves (`closeInterface`).
      click: (click, from) => {
        if (click.kind === 'openScene') {
          if (click.travel) stage.loadScene(click.travel)
          return
        }
        const { kind: _kind, sequence, closeInterface: _close, ...settings } = click
        if (sequence)
          cinematics.launch(sequence, settings, `button '${from.name}' of interface ${from.gui}`)
      },
      emit: (event, data) => api.game.emit(event, data),
    })
    // The game begins: its sequences first, which its scripts' onStart finds playing — never
    // while the scene loaded, the world's frames running, which would have played them unseen.
    cinematics.start()
    attached.start()

    return {
      game: api.game,
      get time() {
        return time
      },
      sounds: () => sounds.readings(),
      tune: actors => {
        vehicles.tune(actors)
        ragdolls.tune(actors)
      },
      wheels() {
        const driven = rig.avatar ? actorIdOf(rig.avatar) : null
        return (driven && vehicles.of(driven)?.wheels()) || []
      },
      step(dt) {
        time += dt
        api.tick(time)
        rig.move?.(dt)
        motion.step(dt, time)
        intents.release()
        attached.step(dt)
        rig.step(dt)
        // After the scripts and the rig: a bound actor and the cut camera are the sequence's.
        cinematics.step(dt)
        // What the scripts and the sequence made of the waters, before the bodies float in them.
        sync.followWaters(dt)
        animators.step(dt, object => rig.readingOf(object))
        ragdolls.step()
        rig.posed?.()
        // The camera on air where the frame left it, a tracked focus measured from there.
        focus.step(world.camera, dt)
        // An effect spawns where its actor ended the frame, a sequence's Active track applied.
        effects.step(dt)
        // Last: the listener stands where the camera ended the frame.
        sounds.step()
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
