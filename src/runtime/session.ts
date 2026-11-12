import type { ActorHandle, Game, GameData, SavedData, SpawnOptions, Ui, Vec3 } from '@game'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { at, meshActor, uniqueName } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import type { ProjectAudio } from '@/model/sound'
import { createActorHandle, type ActorCore, type ActorWorld } from './actors'
import { makeBody } from './bodies'
import { createAnimators } from './animator'
import { createRagdolls, modelIn } from './ragdolls'
import { createGameEffects } from './particles/gameEffects'
import { createSessionSounds } from './audio/sessionSounds'
import { actorIdOf, buildActor, loadModel, type AssetSource } from './build'
import { dropLights, releaseObject } from './lightFiles'
import { createPlayerRig } from './character'
import { createIntents } from './intents'
import { makeJoints } from './joints'
import { makeVehicles } from './vehicle'
import { createPost } from './post'
import { createLevelSky } from './sky/levelSky'
import type { ScriptSource } from './contract'
import type { PlayedLevel } from './gameSettings'
import { createGameApi } from './gameApi'
import type { GameInput } from './input'
import { createLevelSync } from './levelSync'
import { releaseDetachedMaterials } from './materialFiles'
import { groundSurfaceAt, loadGroundFiles } from './groundLayers'
import { terrainFilesOf } from './terrainFiles'
import { infosOf } from '@/model/landscape'
import { createWorldLayersSync } from './terrainSync'
import { createFoliageSurface, DENSITY_GROUP, densityScaleOf } from './foliageSurface'
import { createGrassField } from './grassField'
import { messageOf } from '@shared/guards'
import type { ScriptLog } from './scripting'
import { attachScripts, type ScriptsOfActors } from './sessionScripts'
import { createMotion } from './sessionMotion'
import { createGameStreaming } from './gameStreaming'
import { createStreamingSources } from './sessionStreaming'
import { createGameSequences, type GameSequences, type SequenceModule } from './sequences'
import { worldPace } from './sequencePace'
import { createSequenceVoices } from './sequenceVoice'
import { pageContext, soundLoader } from './audio/pageContext'
import type { GuiLayer } from './ui/guiLayer'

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
  /** The game's Level Sequences, read once for every run. */
  sequences?: readonly SequenceModule[]
  /** `game.data`: the game's tables and JSON files, read once for every run. */
  data: GameData
  /** Project Settings › Audio: the sound classes' volumes and concurrency. */
  audio?: ProjectAudio
  /** `game.saved`: the game's, for every scene and visit (`gameSave.ts`). */
  saved: SavedData
  /** A script asked for the level from the start; the game does it between two frames. */
  restart(): void
  /** A script or a trigger asked for another scene (`game.loadScene`); between two frames too. */
  loadScene(scene: string, start?: string): void
  /** `game.newGame()`: the saved values forgotten, the start scene. */
  newGame(): void
  /** The game's pause (`game.paused`), which the game holds over every run. */
  paused(): boolean
  pause(paused: boolean): void
  /** Whether the game still wants this run: false once it was disposed while the run was made. */
  wanted(): boolean
}

export type Session = {
  readonly game: Game
  readonly time: number
  /** What its sounds play now, heard from its camera (`sound.status`). */
  sounds(): ReturnType<ReturnType<typeof createSessionSounds>['readings']>
  step(dt: number): void
  dispose(): void
}

/** A spawned body's default kilograms: the engine's density would make a 25 cm ball weigh 65 kg. */
const SPAWNED_MASS = 1

const vec3 = (object: Object3D): Vec3 => [object.position.x, object.position.y, object.position.z]

/** `level` as `playedLevel` settled it: the game mode its project gives it is in it already. */
export async function startSession(host: SessionHost, level: PlayedLevel): Promise<Session | null> {
  const { engine, world, log } = host
  const { scene } = world
  const root = engine.object.group()
  root.name = level.name
  scene.add(root)
  const levelSky = createLevelSky(engine, world, {
    assets: host.assets,
    warn: text => log('warning', text),
  })
  levelSky.apply(level.settings)
  const post = createPost(engine, world, host.assets)
  for (const reason of post.apply(level.settings.post))
    log('warning', `Level post setting refused: ${reason}`)
  world.physics.gravity = { x: 0, y: -level.settings.gravity, z: 0 }
  const sync = createLevelSync(engine, scene, root, host.assets, { editor: false, world })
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
  landscape.sync(level)
  /** What the run built on the world before its first wait, undone by its dispose or by a run let
   *  go during that wait: one list, whatever is added before it. */
  const unbuild = () => {
    sync.stop()
    post.undo()
    levelSky.dispose()
    landscape.dispose()
  }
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
    unbuild()
    sync.clear()
    root.destroy()
    return null
  }
  // The painted foliage, streamed round the camera as the editor draws it.
  const foliage = createFoliageSurface(root, {
    engine,
    scene,
    assets: host.assets,
    eye: () => world.camera.getWorldPosition(),
    onChange: () => {},
    warn: text => log('warning', text),
    densityScale: () => densityScaleOf(world.quality.get(DENSITY_GROUP)),
  })
  foliage.sync(level.foliage)
  const stopScatter = landscape.scatter.onPlaced(sets => foliage.draw('scatter', sets))
  const grass = createGrassField(terrainFiles, () => {})
  grass.sync(level)
  const stopFoliage = world.onFrame(() => {
    const sets = grass.update(world.camera.getWorldPosition())
    if (sets) foliage.draw('grass', sets)
    foliage.frame()
  })
  root.updateMatrixWorld(true)

  const owned: Object3D[] = [root]
  const cores = new Map<string, ActorCore>()
  /** The objects that are an actor's own, for the sounds' rays to tell an actor by. */
  const actorObjects = new Set<Object3D>()
  /** The handles `game.find` gives out, with no props. */
  const handles = new Map<string, ActorHandle>()
  const handleOf = (id: string | null) => (id ? (handles.get(id) ?? null) : null)
  let scripts: ScriptsOfActors | null = null
  const streaming = createStreamingSources(world, text => log('warning', text))
  let cinematics: GameSequences | null = null
  let time = 0
  /** An actor left since the material files last let go of what no scene holds. */
  let left = false
  const intents = createIntents(
    text => log('warning', text),
    id => cores.get(id)?.name ?? id,
  )

  const actorWorld: ActorWorld = {
    engine,
    playerDistance: point => rig.distanceTo(point),
    destroy: core => {
      destroy(core)
      left = true
    },
    warn: text => log('warning', text),
    intents,
    animation: id => animators.control(id),
    ragdoll: id => ragdolls.control(id),
  }
  const coreOf = (actor: Actor, object: Object3D): ActorCore => ({
    id: actor.id,
    name: actor.name,
    tags: actor.tags,
    actor,
    object,
    start: vec3(object),
    alive: true,
  })
  /** A source for an actor that appears during play, as the start gives the scene's. */
  const attachStreaming = (core: ActorCore) =>
    streaming
      .attach(core)
      .catch((error: unknown) =>
        log('warning', `${core.name}, streaming source: ${messageOf(error)}`),
      )
  const addCore = (actor: Actor, object: Object3D) => {
    const core = coreOf(actor, object)
    const handle = createActorHandle(core, actorWorld, {})
    cores.set(actor.id, core)
    actorObjects.add(object)
    handles.set(actor.id, handle)
    return handle
  }
  for (const { actor, object } of [...sync.entries()]) {
    try {
      if (makeBody(scene, object, actor)) owned.push(object)
    } catch (error) {
      log('warning', `${actor.name}: the engine refused its physics (${messageOf(error)})`)
    }
    addCore(actor, object)
  }
  // The Physics constraints, once every body they hold is made.
  makeJoints(
    engine,
    world,
    level.actors.filter((actor): actor is ActorOf<'constraint'> => actor.kind === 'constraint'),
    id => cores.get(id)?.object ?? null,
    text => log('warning', text),
  )
  // The vehicles, standing on bodies made: the pawn's driven, the others parked.
  const vehicles = makeVehicles(
    engine,
    world,
    level.actors,
    id => cores.get(id)?.object ?? null,
    text => log('warning', text),
  )

  const destroy = (core: ActorCore) => {
    if (!core.alive) return
    core.alive = false
    actorObjects.delete(core.object)
    scripts?.destroyed(core)
    vehicles.remove(core.id)
    streaming.remove(core)
    for (const child of cores.values()) if (child.actor.parentId === core.id) destroy(child)
    releaseObject(core.object, world)
  }

  const spawn = (shape: Parameters<Game['spawn']>[0], options: SpawnOptions): ActorHandle => {
    const name =
      options.name ??
      uniqueName(
        shape.charAt(0).toUpperCase() + shape.slice(1),
        [...cores.values()].map(core => core.name),
      )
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
    const object = buildActor(engine, actor, host.assets, { editor: false, world })
    scene.add(object)
    makeBody(scene, object, actor)
    owned.push(object)
    const handle = addCore(actor, object)
    const core = cores.get(actor.id)
    if (core) void attachStreaming(core)
    return handle
  }

  const alive = () => [...cores.values()].filter(core => core.alive)
  const rig = createPlayerRig(engine, world, level, id => cores.get(id)?.object ?? null, {
    input: host.input,
    intents,
    warn: text => log('warning', text),
    info: text => log('info', text),
    vehicles,
  })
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
    find: name => effectOf(alive().find(core => core.name === name)),
  })
  /** The actor standing that a script names, by name or by handle. */
  const coreNamed = (actor: unknown): ActorCore | null => {
    if (typeof actor === 'string') return alive().find(core => core.name === actor) ?? null
    if (typeof actor !== 'object' || actor === null || !('id' in actor)) return null
    return alive().find(core => core.id === actor.id) ?? null
  }
  const objectOfActor = (actor: unknown) => coreNamed(actor)?.object ?? null
  // The scene's Ambient Sounds and Audio Volumes, heard from the game's camera.
  const sounds = createSessionSounds({
    engine,
    world,
    assets: host.assets,
    log,
    audio: host.audio,
    actors: () => cores.values(),
    actorObjects,
    pawn: () => rig.pawn,
    objectOf: objectOfActor,
  })
  const gameStreaming = createGameStreaming({
    streaming,
    log,
    coreOf: coreNamed,
    modelOf: core => (core.actor.kind === 'model' ? modelIn(core.object) : null),
    actorOfModel: model => {
      for (const core of alive())
        if (core.actor.kind === 'model' && modelIn(core.object) === model)
          return handles.get(core.id) ?? null
      return null
    },
  })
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
    find: name => handleOf(alive().find(core => core.name === name)?.id ?? null),
    findAll: tag =>
      alive().flatMap(core => (core.tags.includes(tag) ? (handles.get(core.id) ?? []) : [])),
    spawn,
    restart: host.restart,
    loadScene: host.loadScene,
    newGame: host.newGame,
    saved: host.saved,
    paused: host.paused,
    pause: host.pause,
    sequence: name => cinematics?.find(name) ?? null,
    effects,
    sounds: sounds.api,
    streaming: gameStreaming,
    surfaceAt: (x, z) =>
      groundSurfaceAt(level.world?.layers ?? [], terrainFiles, infosOf(level), x, z),
  })
  cinematics = createGameSequences(host.sequences ?? [], level.id, {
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
    model: id => animators.sequenceModel(id),
    emit: (event, data) => api.game.emit(event, data),
    log,
    voices: () =>
      createSequenceVoices(
        pageContext,
        soundLoader(host.assets),
        text => log('warning', text),
        group => sounds.bus(group),
        // The sounds of a sequence keep its pace: the world's clock, and its ears.
        worldPace(world),
      ),
    // A spawnable is drawn and animated; scripts and physics know the scene's actors only.
    spawn: actor => {
      const object = buildActor(engine, actor, host.assets, { editor: false, world })
      scene.add(object)
      void loadModel(scene, object, host.assets)
      // A spawned model plays its own animation and the sequence's track, as a placed one does.
      const drops =
        actor.kind === 'model'
          ? [animators.adopt(actor, object), ragdolls.adopt(actor, object)]
          : []
      // Not an actor of the scene's (no handle, no script), but a source as the start gives one.
      const core = coreOf(actor, object)
      void attachStreaming(core)
      return {
        actor,
        object,
        remove: () => {
          core.alive = false
          streaming.remove(core)
          for (const drop of drops) drop()
          releaseObject(object, world)
        },
      }
    },
  })
  const motion = createMotion(cores.values())
  const models = [...cores.values()].flatMap(core =>
    core.actor.kind === 'model' ? [{ actor: core.actor, object: core.object }] : [],
  )
  const animators = createAnimators({
    engine,
    assets: host.assets,
    log,
    emit: (event, data) => api.game.emit(event, data),
    models,
  })
  const ragdolls = createRagdolls({
    log,
    read: path => host.assets.read(path),
    emit: (event, data) => api.game.emit(event, data),
    objectOf: objectOfActor,
    models,
  })
  // Side by side: the sources' code is fetched while the scripts compile. Held as soon as they
  // stand, so an actor destroyed meanwhile takes its own away; a refusal is said where awaited.
  const added = Promise.all([...cores.values()].map(core => streaming.attach(core)))
  added.catch(() => undefined)
  try {
    scripts = await attachScripts({
      cores: [...cores.values()],
      actorWorld,
      source: host.scripts,
      game: api.game,
      rig,
      log,
      handleOf: object => handleOf(actorIdOf(object)),
    })
    await added
    // Before `onStart`: a script that sets an interface's text there finds it open.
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
        scripts?.uiAction(event)
        api.game.emit('UiAction', event)
      },
      emit: (event, data) => api.game.emit(event, data),
    })
    scripts.start()
  } catch (error) {
    // The world outlives a start that fails: the sources it stood there leave with it.
    void added.then(streaming.dispose, streaming.dispose)
    throw error
  }

  return {
    game: api.game,
    get time() {
      return time
    },
    sounds: () => sounds.readings(),
    step(dt) {
      time += dt
      api.tick(time)
      rig.move?.(dt)
      motion.step(dt, time)
      intents.release()
      scripts?.step(dt)
      rig.step(dt)
      // After the scripts and the rig: a bound actor and the cut camera are the sequence's.
      cinematics?.step()
      animators.step(dt, object => rig.readingOf(object))
      ragdolls.step()
      rig.posed?.()
      // An effect spawns where its actor ended the frame, a sequence's Active track applied.
      effects.step(dt)
      // Last: the listener stands where the camera ended the frame.
      sounds.step()
      // Once a frame, however many actors the scripts destroyed in it.
      if (left) releaseDetachedMaterials()
      left = false
    },
    dispose() {
      // First: models still streaming must not land in a level that is going (a restart).
      unbuild()
      host.gui.end()
      cinematics?.dispose()
      scripts?.stop()
      gameStreaming.dispose()
      streaming.dispose()
      animators.dispose()
      ragdolls.dispose()
      effects.dispose()
      sounds.dispose()
      rig.dispose()
      vehicles.dispose()
      api.clear()
      stopFoliage()
      stopScatter()
      foliage.dispose()
      // The files are taken before `destroy()`, and freed after the world's next frame (it may go
      // on drawing, on a restart): `disposeWorldLights` frees them at once if it is going.
      for (const object of owned) {
        dropLights(object, world)
        object.destroy()
      }
      // A game never edits a material file: nothing else would let this run's wearers go.
      releaseDetachedMaterials()
    },
  }
}
