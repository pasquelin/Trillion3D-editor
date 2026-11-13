import type { ActorHandle, Game, GameData, SavedData, SpawnOptions, Ui } from '@game'
import type { Material, Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { at, meshActor, uniqueName } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import type { ProjectAudio } from '@/model/sound'
import {
  actorCore,
  createActorHandle,
  fall,
  modelIn,
  ownOf,
  unbornHandle,
  type ActorCore,
  type ActorWorld,
} from './actors'
import { makeBody } from './bodies'
import { createAnimators } from './animator'
import { createRagdolls } from './ragdolls'
import { createGameEffects } from './particles/gameEffects'
import { createSessionSounds } from './audio/sessionSounds'
import { actorIdOf, buildActor, type AssetSource } from './build'
import { releaseObject } from './lightFiles'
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
import { createLevelSync, leaveForGood } from './levelSync'
import { unwearMaterialFile } from './materialFiles'
import { groundSurfaceAt, loadGroundFiles } from './groundLayers'
import { terrainFilesOf } from './terrainFiles'
import { infosOf } from '@/model/landscape'
import { createWorldLayersSync } from './terrainSync'
import { createFoliageSurface, DENSITY_GROUP, densityScaleOf } from './foliageSurface'
import { createGrassField } from './grassField'
import { runEach } from '@shared/collections'
import { messageOf } from '@shared/guards'
import type { ScriptLog } from './scripting'
import { attachScripts, type ScriptsOfActors } from './sessionScripts'
import { createMotion } from './sessionMotion'
import { createGameStreaming } from './gameStreaming'
import { createStreamingSources } from './sessionStreaming'
import { createGameSequences, type SequenceModule } from './sequences'
import { standIn } from './standIns'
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

/** A part of the run not made yet: nothing to let go. */
const NONE = () => {}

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
  let scripts: ScriptsOfActors | null = null
  /**
   * What `dispose` lets go of before the level's objects, in this order — not the order they are
   * made in: the sequences go before the animators and ragdolls that pose what they spawned —, each
   * part once it is made.
   */
  const undo = {
    // First: models still streaming must not land in a level that is going (a restart).
    syncStop: () => sync.stop(),
    post: () => post.undo(),
    sky: () => levelSky.dispose(),
    landscape: () => landscape.dispose(),
    gui: NONE,
    cinematics: NONE,
    scripts: () => scripts?.stop(),
    gameStreaming: NONE,
    streaming: NONE,
    animators: NONE,
    ragdolls: NONE,
    effects: NONE,
    sounds: NONE,
    rig: NONE,
    vehicles: NONE,
    joints: NONE,
    api: NONE,
    frames: NONE,
    burial: NONE,
    scatter: NONE,
    foliage: NONE,
  }
  /** The scripts' spawns standing — the run's alone, mesh and all —, each with the own material it
   *  was built in, which a script may have swapped for another on its mesh since. */
  const spawns = new Map<Object3D, Material | null>()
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
      Object.entries(undo),
      ([, letGo]) => letGo(),
      (error, [part]) => refused(part)(error),
    )
    // Each level object is taken off the root (`clear`) with what it read and wore for itself —
    // its model, its own materials, its lights' files, a material file —, then destroyed below.
    const placed = Array.from(sync.entries(), entry => entry.object)
    runEach([sync], level => level.clear(), refused('level'))
    runEach(spawns, ([object, own]) => leaveForGood(object, world, [own]), refused('a spawn'))
    // None under another now, but one a failure left hung, gone with what held it. What they
    // loaded stays held by the world until they are destroyed.
    runEach(
      [root, ...placed, ...spawns.keys()],
      object => {
        if (object._alive) object.destroy()
      },
      refused('a node'),
    )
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
    dispose()
    return null
  }
  // The world outlives a start that fails, and the game enters the scene before it again there:
  // what this run made goes with it, its sounds, its sources and its scripts' listeners too.
  try {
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
      densityScale: () => densityScaleOf(world.quality.get(DENSITY_GROUP)),
    })
    undo.foliage = () => foliage.dispose()
    foliage.sync(level.foliage)
    undo.scatter = landscape.scatter.onPlaced(sets => foliage.draw('scatter', sets))
    const grass = createGrassField(terrainFiles, () => {})
    grass.sync(level)
    undo.frames = world.onFrame(() => {
      const sets = grass.update(eyeAt())
      if (sets) foliage.draw('grass', sets)
      foliage.frame()
    })
    root.updateMatrixWorld(true)

    const cores = new Map<string, ActorCore>()
    /** The objects that are an actor's own, for the sounds' rays to tell an actor by. */
    const actorObjects = new Set<Object3D>()
    /** The handles `game.find` gives out, with no props. */
    const handles = new Map<string, ActorHandle>()
    const handleOf = (id: string | null) => (id ? (handles.get(id) ?? null) : null)
    const streaming = createStreamingSources(world, text => log('warning', text))
    undo.streaming = () => streaming.dispose()
    let time = 0
    /** The actors destroyed in this frame, their nodes whole until the world ends it (`bury`): a
     *  contact heard earlier in it may still name one, a script read it. */
    const fallenInFrame: ActorCore[] = []
    const intents = createIntents(
      text => log('warning', text),
      id => cores.get(id)?.name ?? id,
    )

    const actorWorld: ActorWorld = {
      engine,
      playerDistance: point => rig.distanceTo(point),
      destroy: core => destroy(core),
      warn: text => log('warning', text),
      intents,
      animation: id => animators.control(id),
      ragdoll: id => ragdolls.control(id),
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
    undo.joints = () => runEach(joints, joint => world.physics.remove(joint), refused('joint'))
    // The vehicles, standing on bodies made: the pawn's driven, the others parked.
    const vehicles = makeVehicles(
      engine,
      world,
      level.actors,
      id => cores.get(id)?.object ?? null,
      text => log('warning', text),
    )
    undo.vehicles = () => vehicles.dispose()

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
      // Out of the scene now; what it wears and read goes once its frame ends (`bury`), which a
      // world drawing on demand — the game paused — is asked for.
      core.object.removeFromParent()
      fallenInFrame.push(core)
      world.invalidate()
    }
    /**
     * An actor destroyed, once its frame ends: its handles give its node out no more, and the
     * material file it wears and its lights' files are let go — freed after the next frame, which
     * draws it no more. A spawn's node goes, the run's alone, with its own material, and no core,
     * handle or name of it is kept. A level actor's node, its model and its own materials go with
     * the run: its animator, its ragdoll or a sequence may still pose its model.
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
      // Its node goes though what it holds refused to.
      try {
        leaveForGood(object, world, [own])
      } finally {
        object.destroy()
      }
    }
    /** At the end of every frame the world draws, the game paused or not: each actor fallen in it
     *  buried on its own, one that throws said and the others still buried. */
    undo.burial = world.onFrame(() =>
      runEach(fallenInFrame.splice(0), bury, (error, core) =>
        log('warning', `${core.name} could not be let go: ${messageOf(error)}`),
      ),
    )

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
        leaveForGood(object, undefined, [own])
        object.destroy()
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
    const rig = createPlayerRig(engine, world, level, id => cores.get(id)?.object ?? null, {
      input: host.input,
      intents,
      warn: text => log('warning', text),
      info: text => log('info', text),
      vehicles,
    })
    undo.rig = () => rig.dispose()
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
    undo.effects = () => effects.dispose()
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
    undo.sounds = () => sounds.dispose()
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
    undo.gameStreaming = () => gameStreaming.dispose()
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
      effects,
      sounds: sounds.api,
      streaming: gameStreaming,
      surfaceAt: (x, z) =>
        groundSurfaceAt(level.world?.layers ?? [], terrainFiles, infosOf(level), x, z),
    })
    undo.api = () => api.clear()
    const cinematics = createGameSequences(host.sequences ?? [], level.id, {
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
        const made = standIn(
          { engine, scene, parent: scene, assets: host.assets, options: { editor: false, world } },
          actor,
        )
        const { object } = made
        // A spawned model plays its own animation and the sequence's track, as a placed one does;
        // not an actor of the scene's (no handle, no script), but a source as the start gives one.
        const drops = [
          streaming.adopt(actor, object),
          ...(actor.kind === 'model'
            ? [animators.adopt(actor, object), ragdolls.adopt(actor, object)]
            : []),
        ]
        return {
          actor,
          object,
          remove: () => {
            for (const drop of drops) drop()
            made.remove()
          },
        }
      },
    })
    undo.cinematics = () => cinematics.dispose()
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
    undo.animators = () => animators.dispose()
    const ragdolls = createRagdolls({
      log,
      read: path => host.assets.read(path),
      emit: (event, data) => api.game.emit(event, data),
      objectOf: objectOfActor,
      models,
    })
    undo.ragdolls = () => ragdolls.dispose()
    // Side by side: the sources' code is fetched while the scripts compile. Held as soon as they
    // stand, so an actor destroyed meanwhile takes its own away; a refusal is said where awaited.
    const added = Promise.all([...cores.values()].map(core => streaming.attach(core)))
    added.catch(() => undefined)
    scripts = await attachScripts({
      cores: [...cores.values()],
      actorWorld,
      source: host.scripts,
      game: api.game,
      rig,
      log,
      handleOf: object => handleOf(actorIdOf(object)),
    })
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
    // Before `onStart`: a script that sets an interface's text there finds it open.
    undo.gui = () => host.gui.end()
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
        cinematics.step()
        animators.step(dt, object => rig.readingOf(object))
        ragdolls.step()
        rig.posed?.()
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
