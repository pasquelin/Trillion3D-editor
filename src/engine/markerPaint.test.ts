import type { Mesh, Object3D } from 'trillion3d'
import { describe, expect, it, vi } from 'vitest'
import { isUnder } from '@/runtime/actors'
import { isMesh } from '@/runtime/meshes'
import { holderOf } from '@/runtime/mounts'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { createActor } from '@/model/factory'
import type { ActorKind } from '@/model/level'
import { buildActor } from '@/runtime/build'
import { lightBody } from './lightBodies'
import { lit, MARKER_NAME, markerOutlines, markersIn, solid } from './markerPaint'

const FILL = '#808080'
const EDGE = '#101010'

/** Ported from AI Desktop Studio's `markerPaint.test.ts`, on the engine's meshes. */
const box = () => solid(engine, engine.geometry.box(1, 1, 1), FILL, EDGE)

/** The vertex shades of `part`, one per distinct face direction its normals name. */
function shadesByNormal(part: Mesh): Map<string, number> {
  const normals = part.geometry.getAttribute('normal')
  const colours = part.geometry.getAttribute('color')
  const shades = new Map<string, number>()
  for (let at = 0; normals && colours && at < normals.count; at += 1) {
    const key = [normals.getX(at), normals.getY(at), normals.getZ(at)].map(Math.round).join()
    shades.set(key, colours.getX(at) + colours.getY(at) + colours.getZ(at))
  }
  return shades
}

/** The sRGB channels of a colour, where it was picked and where the shades are worked out. */
const channelsOf = (hex: number) =>
  [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(c => c / 255)

function lightnessOf(hex: number): number {
  const channels = channelsOf(hex)
  return (Math.max(...channels) + Math.min(...channels)) / 2
}

function hueAndSaturationOf(hex: number): [number, number] {
  const [r = 0, g = 0, b = 0] = channelsOf(hex)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  const l = (max + min) / 2
  const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = d === 0 ? 0 : max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s]
}

const EDITING = { editor: true, world: NO_WORLD }
const PLAYING = { editor: false, world: NO_WORLD }

describe('solid', () => {
  /**
   * A marker has to survive a scene whose lamps are all off — which is exactly the scene somebody
   * is trying to light. Anything lit would go black there.
   */
  it('paints a part with a material no light can touch', () => {
    const part = box()

    expect(Array.isArray(part.material) ? null : part.material.kind).toBe('meshBasic')
  })

  it('shades a box by face so its volume reads without a lamp', () => {
    const shades = shadesByNormal(box())

    expect(shades.get('0,1,0')).toBeGreaterThan(shades.get('0,-1,0') ?? Infinity)
  })

  it('gives a box three shades of its six faces, and a cylinder its top, side and bottom', () => {
    const cube = new Set(shadesByNormal(box()).values())
    const can = solid(engine, engine.geometry.cylinder(1, 1, 1, 8), FILL, EDGE)
    const top = shadesByNormal(can)

    // Up, down, and the two the light falls on unequally: +X and +Z full, −X and −Z a side.
    expect(cube.size).toBe(4)
    expect(top.get('0,1,0')).toBeGreaterThan(top.get('0,-1,0') ?? Infinity)
  })

  it('outlines the part in the edge colour', () => {
    const outline = box().children.find(isMesh)

    expect(outline?.primitive).toBe('lineSegments')
    expect(Array.isArray(outline?.material) ? null : outline?.material.color.getHexString()).toBe(
      '101010',
    )
  })
})

describe('lit', () => {
  /**
   * An ambient light ships dark, and a bulb painted with it is a black ball on a dark viewport.
   * The colour still says which lamp this is; the lightness only says there is one.
   */
  it('brings a near-black lamp colour up to where it can be seen', () => {
    expect(lightnessOf(lit(engine, '#222222').getHex())).toBeGreaterThan(0.5)
  })

  /** Read where the colour was WRITTEN: in the working space, #ff8000 came back a salmon. */
  it('keeps the hue and saturation the lamp was given', () => {
    const before = hueAndSaturationOf(0xff8000)
    const after = hueAndSaturationOf(lit(engine, '#ff8000').getHex())

    expect(after[0]).toBeCloseTo(before[0], 2)
    expect(after[1]).toBeCloseTo(before[1], 2)
  })
})

/** The kinds the editor draws a marker for. */
const MARKED: ActorKind[] = [
  'camera',
  'trigger',
  'playerStart',
  'armCamera',
  'cameraRail',
  'cameraCrane',
  'bodyCapsule',
  'constraint',
  'particleEffect',
  'ambientSound',
  'audioVolume',
  'fogSphere',
  'planarReflection',
  'cubeCapture',
  'waterExclusion',
  'sequencePlayer',
]

/** The editor's own: which nodes a drop and a click pass by. */
describe('markers in a level', () => {
  const built = (kind: 'camera' | 'trigger' | 'playerStart') => {
    const root = engine.object.group()
    root.add(buildActor(engine, createActor(kind), NO_ASSETS, EDITING))
    return root
  }

  // ADS's `isScenery` refuses a camera's body; the editor's trigger box and player start are the
  // same kind of furniture, drawn only while editing.
  it('finds the body of every editor-only actor, for a drop to land past it', () => {
    const kinds: ('camera' | 'trigger' | 'playerStart')[] = ['camera', 'trigger', 'playerStart']
    for (const kind of kinds) {
      expect(markersIn(built(kind)).length).toBeGreaterThan(0)
    }
  })

  it('passes a click by the outlines of a body, never by its faces', () => {
    const lines = markerOutlines(built('camera'))

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.every(line => isMesh(line) && line.primitive === 'lineSegments')).toBe(true)
  })

  // Its lines are all a trigger is: passed by, it could never be clicked again.
  it('keeps a trigger box, which is nothing but lines, under the pointer', () => {
    expect(markerOutlines(built('trigger'))).toEqual([])
  })

  /** What a walk of every node under `root` finds: the answer `markersIn` must keep giving. */
  const walked = (root: Object3D) => {
    const found: Object3D[] = []
    root.traverse(node => node.name === MARKER_NAME && found.push(node))
    return new Set(found)
  }

  // A pointer move of the surface snap and a sound's occlusion ask many times a second, in a
  // level of thousands of nodes.
  it('finds the markers without walking the scene', () => {
    const root = built('camera')
    for (let at = 0; at < 50; at += 1) root.add(engine.object.group())
    const traverse = vi.spyOn(root, 'traverse')

    expect(markersIn(root).length).toBeGreaterThan(0)
    expect(traverse).not.toHaveBeenCalled()
  })

  // What hides a marker hides all under it. Read with the markers' own name on the actor: its name
  // must not be what tells its object from its marks.
  it('leaves what hangs on an actor out of its marker', () => {
    for (const kind of MARKED) {
      const actor = createActor(kind, { name: MARKER_NAME })
      const object = buildActor(engine, actor, NO_ASSETS, EDITING)
      const hung = engine.object.group()
      holderOf(object).add(hung)
      const above = markersIn(object).filter(marker => isUnder(hung, marker))
      expect(above, kind).toEqual([])
    }
  })

  // The engine's captures, traced rays and shadows draw a marker as any object, unless told so.
  it('keeps every part of every marker out of what lights the scene', () => {
    for (const kind of MARKED) {
      const marked = markersIn(buildActor(engine, createActor(kind), NO_ASSETS, EDITING))
      expect(marked, kind).not.toEqual([])
      for (const marker of marked)
        marker.traverse(part => expect(part.editorHelper, kind).toBe(true))
    }
  })

  it('answers what a walk finds as actors come, go and are built again', () => {
    const root = engine.object.group()
    const other = engine.object.group()
    const camera = buildActor(engine, createActor('camera'), NO_ASSETS, EDITING)
    const trigger = buildActor(engine, createActor('trigger'), NO_ASSETS, EDITING)
    const lamp = engine.object.group()
    lamp.add(lightBody(engine, { kind: 'point', color: '#ffcc00' }, FILL, EDGE))
    root.add(camera, trigger, lamp)
    other.add(buildActor(engine, createActor('playerStart'), NO_ASSETS, EDITING))
    expect(new Set(markersIn(root))).toEqual(walked(root))

    trigger.removeFromParent()
    expect(new Set(markersIn(root))).toEqual(walked(root))

    camera.removeFromParent()
    root.add(buildActor(engine, createActor('camera'), NO_ASSETS, EDITING))
    expect(new Set(markersIn(root))).toEqual(walked(root))
    expect(markersIn(root)).toHaveLength(walked(root).size)
    expect(new Set(markersIn(other))).toEqual(walked(other))
  })

  // Play and every exported game build the level with `editor: false`: nothing of this is drawn.
  it('builds no marker at all for a game', () => {
    const kinds: ('camera' | 'trigger' | 'playerStart')[] = ['camera', 'trigger', 'playerStart']
    for (const kind of kinds) {
      const object = buildActor(engine, createActor(kind), NO_ASSETS, PLAYING)

      expect(markersIn(object)).toEqual([])
      expect(object.children).toEqual([])
    }
  })
})
