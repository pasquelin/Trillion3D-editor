import { describe, expect, it } from 'vitest'
import { at, createActor, createComponent, emptyLevel, meshActor } from './factory'
import type { Actor, ActorOf, Level } from './level'
import { isProjectPath, mapCheck, wornMaterials, type MapCheckFacts } from './mapCheck'

const HERO = 'Models/Hero/native/full/manifest.json'

const facts = (files: string[], materials: Record<string, string[]> = {}): MapCheckFacts => ({
  files: new Set(files),
  materials: new Map(Object.entries(materials)),
})

const scene = (...actors: Actor[]): Level => ({ ...emptyLevel('Main'), actors })

function ofKind<K extends Actor['kind']>(kind: K, patch: Partial<ActorOf<K>> = {}): ActorOf<K> {
  const made = createActor(kind)
  // `as`: `createActor` answers the union, and `kind` picked the member it made.
  return { ...(made as ActorOf<K>), ...patch }
}

describe('Map Check', () => {
  it('says nothing of a scene whose actors cite files that are there', () => {
    const crate = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Wood.mtlx' }
    const hero = ofKind('model', { name: 'Hero', source: HERO })
    expect(mapCheck(scene(crate, hero), facts(['Materials/Wood.mtlx', HERO]))).toEqual([])
  })

  it('names an actor citing a file the project no longer holds, and where it cites it', () => {
    const crate = meshActor('box', 'Crate')
    crate.material.map = 'Images/wood.png'
    const spinner = { ...meshActor('box', 'Spinner'), id: 'spin' }
    spinner.components = [createComponent('script', { source: 'Scripts/Spin.ts' })]
    expect(mapCheck(scene(crate, spinner), facts([]))).toEqual([
      expect.objectContaining({
        kind: 'missingFile',
        severity: 'error',
        actorName: 'Crate',
        path: 'Images/wood.png',
        field: 'material.map',
      }),
      expect.objectContaining({ kind: 'missingFile', path: 'Scripts/Spin.ts' }),
    ])
  })

  it('never takes a name, a tag, a colour or a library clip for a path', () => {
    const crate = { ...meshActor('box', 'Props/Crate.001'), tags: ['Level/Two.b'] }
    const hero = ofKind('model', {
      source: HERO,
      animation: { mode: 'asset', clip: 'bundled:Walk.glb' },
    })
    expect(mapCheck(scene(crate, hero), facts([HERO]))).toEqual([])
    expect(isProjectPath('#ff0000')).toBe(false)
    expect(isProjectPath('https://example.com/a.png')).toBe(false)
    expect(isProjectPath('/Images/a b.png')).toBe(true)
  })

  it('says a model draws nothing when it has no source, or one that is no compiled model', () => {
    const empty = ofKind('model', { name: 'Empty' })
    const glb = ofKind('model', { name: 'Raw', source: 'Models/Hero.glb' })
    expect(mapCheck(scene(empty, glb), facts(['Models/Hero.glb']))).toEqual([
      expect.objectContaining({ kind: 'modelSource', reason: 'notManifest', severity: 'error' }),
      expect.objectContaining({ kind: 'modelSource', reason: 'empty', severity: 'warning' }),
    ])
  })

  it('warns of a sound or an effect left with nothing to play', () => {
    const issues = mapCheck(scene(ofKind('ambientSound'), ofKind('particleEffect')), facts([]))
    expect(issues.map(issue => issue.kind === 'nothingToPlay' && issue.what)).toEqual([
      'sound',
      'effect',
    ])
  })

  it('warns of two Player Starts whose capsules cross, never of two set apart', () => {
    const one = ofKind('playerStart', { id: 'a', name: 'A', transform: at([0, 0, 0]) })
    const twin = ofKind('playerStart', { id: 'b', name: 'B', transform: at([0.3, 0, 0]) })
    const far = ofKind('playerStart', { id: 'c', name: 'C', transform: at([5, 0, 0]) })
    expect(mapCheck(scene(one, twin, far), facts([]))).toEqual([
      expect.objectContaining({ kind: 'startsOverlap', actorId: 'a', otherId: 'b' }),
    ])
  })

  it('reads the capsule of the pawn the scene spawns, never its game mode’s', () => {
    const one = ofKind('playerStart', { id: 'a', transform: at([0, 0, 0]) })
    const twin = ofKind('playerStart', { id: 'b', transform: at([1.5, 0, 0]) })
    const wide = scene(one, twin)
    wide.settings.player.character = { capsuleRadius: 1 }
    expect(mapCheck(wide, facts([]))).toHaveLength(0)
    const pawn = { ...facts([]), capsule: { radius: 1, height: 1.76 } }
    expect(mapCheck(wide, pawn)).toHaveLength(1)
  })

  it('says a constraint holds nothing: no body, a body gone, a body the simulation leaves still', () => {
    const floor: ActorOf<'mesh'> = { ...meshActor('box', 'Floor'), id: 'floor', physics: 'none' }
    const none = ofKind('constraint', { id: 'k1', name: 'Hinge' })
    const gone = ofKind('constraint', { id: 'k2', name: 'Door', actorA: 'nobody' })
    const still = ofKind('constraint', { id: 'k3', name: 'Gate', actorA: 'floor' })
    const reasons = mapCheck(scene(floor, none, gone, still), facts([])).map(issue =>
      issue.kind === 'constraintBody' ? [issue.reason, issue.severity] : null,
    )
    expect(reasons).toEqual([
      ['missing', 'error'],
      ['noPhysics', 'error'],
      ['none', 'warning'],
    ])
  })

  it('names an image a worn material cites that the project no longer holds', () => {
    const crate = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Wood.mtlx' }
    const known = facts(['Materials/Wood.mtlx'], { 'Materials/Wood.mtlx': ['Images/grain.png'] })
    expect(mapCheck(scene(crate), known)).toEqual([
      expect.objectContaining({
        kind: 'materialFile',
        material: 'Materials/Wood.mtlx',
        path: 'Images/grain.png',
      }),
    ])
    expect(wornMaterials(scene(crate))).toEqual(['Materials/Wood.mtlx'])
  })

  it('names what the scene itself cites and lacks, by the place it is set', () => {
    const level = scene()
    level.settings.gui = ['GUI/HUD.ui.json']
    expect(mapCheck(level, facts([]))).toEqual([
      expect.objectContaining({ kind: 'sceneFile', place: 'settings', path: 'GUI/HUD.ui.json' }),
    ])
  })

  it('puts every error before the warnings', () => {
    const quiet = ofKind('ambientSound')
    const broken = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Gone.mtlx' }
    const issues = mapCheck(scene(quiet, broken), facts([]))
    expect(issues.map(issue => issue.severity)).toEqual(['error', 'warning'])
  })

  it('judges an actor again once it changes, or once the files are read again', () => {
    const crate = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Wood.mtlx' }
    const known = facts(['Materials/Wood.mtlx'])
    expect(mapCheck(scene(crate), known)).toEqual([])

    const moved = { ...crate, materialFile: 'Materials/Gone.mtlx' }
    expect(mapCheck(scene(moved), known)).toEqual([
      expect.objectContaining({ kind: 'missingFile', path: 'Materials/Gone.mtlx' }),
    ])
    expect(wornMaterials(scene(moved))).toEqual(['Materials/Gone.mtlx'])
    expect(mapCheck(scene(crate), facts([]))).toEqual([
      expect.objectContaining({ kind: 'missingFile', path: 'Materials/Wood.mtlx' }),
    ])
  })
})
