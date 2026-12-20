import { describe, expect, it } from 'vitest'
import en from '@/i18n/en/documents.json'
import fr from '@/i18n/fr/documents.json'
import { emptyLevel } from '@/model/factory'
import { parseLevel, type Actor, type Level, type Vec3 } from '@/model/level'
import { worldTransformOf } from '@/model/playerGround'
import { armOfSeat } from '@/runtime/character'
import { compileScript } from '@/runtime/compile'
import schemaText from '../../public/engine/schema.json?raw'
import { aimed } from './build'
import { AvatarFile, withAvatarAt } from '@/model/avatar'
import { MAIN, SCENE_FAMILIES, templateById, TEMPLATES } from './templates'

/** ADS's `SCENE_TEMPLATE_IDS`: the groups general, character, machine, staging, in that order. */
const ADS_ORDER = [
  'empty',
  'basic',
  'firstPerson',
  'thirdPerson',
  'topDown',
  'car',
  'plane',
  'photoStudio',
  'cinematic',
  'archvis',
  'postProcessing',
]

const NEW_IDS = TEMPLATES.map(template => template.id).filter(id => !ADS_ORDER.includes(id))

const levelsOf = (id: string): Level[] => Object.values(templateById(id)?.levels() ?? {})
const mainOf = (id: string): Level => {
  const main = templateById(id)?.levels()[MAIN]
  if (!main) throw new Error(`${id} has no main level`)
  return main
}
/** The scene a template's avatar makes at play: its avatar file spawned at the start it begins at. */
const playedOf = (id: string): Level => {
  const level = mainOf(id)
  const path = level.settings.player.avatar
  const text = path ? templateById(id)?.files[path] : undefined
  const avatar = AvatarFile.parse(JSON.parse(text ?? 'null'))
  const start = level.actors.find(actor => actor.kind === 'playerStart')
  if (!start) throw new Error(`${id} has no Player Start`)
  return withAvatarAt(level, avatar, start.id)
}

const named = (level: Level, name: string): Actor => {
  const found = level.actors.find(actor => actor.name === name)
  if (!found) throw new Error(`no actor ${name}`)
  return found
}

type Schema = {
  families: { fields: Record<string, unknown> }[]
  world: Record<string, unknown>
  sky: Record<string, Record<string, unknown>>
  objects: { light: Record<string, unknown> }
}
const schema: Schema = JSON.parse(schemaText)
const isSetting = (field: string) =>
  field in schema.world || schema.families.some(family => field in family.fields)

describe('project templates', () => {
  it('open on ADS’s eleven, in its order, the first family of the library', () => {
    expect(TEMPLATES.slice(0, ADS_ORDER.length).map(template => template.id)).toEqual(ADS_ORDER)
    expect(SCENE_FAMILIES[0]).toEqual({ id: 'essentials', templates: ADS_ORDER })
  })

  it('list every template in exactly one family, under an id of its own', () => {
    const ids = TEMPLATES.map(template => template.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(SCENE_FAMILIES.flatMap(family => family.templates)).toEqual(ids)
    expect(NEW_IDS.length).toBeGreaterThanOrEqual(25)
  })

  it('open a project made with a former id', () => {
    expect(templateById('blank')?.id).toBe('empty')
  })

  it.each(TEMPLATES.map(template => template.id))(
    '%s: every level is valid, its parents first',
    id => {
      const levels = levelsOf(id)
      expect(levels.length).toBeGreaterThan(0)
      for (const level of levels) {
        const parsed = parseLevel(JSON.parse(JSON.stringify(level)))
        expect(parsed.ok ? '' : parsed.error).toBe('')
        const seen = new Set<string>()
        for (const actor of level.actors) {
          if (actor.parentId) expect(seen.has(actor.parentId)).toBe(true)
          expect(seen.has(actor.id)).toBe(false)
          seen.add(actor.id)
        }
      }
    },
  )

  it.each(TEMPLATES.map(template => template.id))(
    '%s: every script compiles, and every script an actor names ships',
    id => {
      const template = templateById(id)
      for (const [path, source] of Object.entries(template?.scripts ?? {})) {
        const result = compileScript(source, path)
        expect(result.ok ? [] : result.errors).toEqual([])
      }
      for (const level of levelsOf(id))
        for (const actor of level.actors)
          for (const component of actor.components)
            if (component.type === 'script')
              expect(Object.keys(template?.scripts ?? {})).toContain(component.props.source)
    },
  )

  it.each(TEMPLATES.map(template => template.id))(
    '%s: its engine settings are the engine’s',
    id => {
      for (const level of levelsOf(id))
        for (const field of Object.keys(level.settings.engine?.values ?? {}))
          expect(isSetting(field), field).toBe(true)
    },
  )

  it.each(ADS_ORDER)('%s: has a title and a description in French and in English', id => {
    const template = templateById(id)
    for (const bundle of [fr, en]) {
      const titles: Record<string, string> = bundle.documents.templates
      const hints: Record<string, string> = bundle.documents.templateHints
      expect(titles[id]).toBeTruthy()
      expect(hints[id]).toBeTruthy()
    }
    expect(template?.title).toBe(`documents.templates.${id}`)
    expect(template?.description).toBe(`documents.templateHints.${id}`)
    expect(template?.icon).toMatch(/^M/)
  })

  it.each(NEW_IDS)('%s: is named by the keys the text is merged under', id => {
    const template = templateById(id)
    expect(template?.title).toBe(`documents.templates.${id}`)
    expect(template?.description).toBe(`documents.templateHints.${id}`)
    expect(template?.icon).toMatch(/^M/)
  })

  it('writes its other files as valid JSON', () => {
    for (const template of TEMPLATES)
      for (const text of Object.values(template.files)) expect(() => JSON.parse(text)).not.toThrow()
  })
})

describe('the moods and sets', () => {
  /** The law of a fog the schema's table leaves out: linear, and the height fog's nested parts. */
  const FOG_EXTRAS = ['near', 'far', 'directional', 'volumetric']
  const partsOf = (level: Level) =>
    typeof level.settings.sky === 'object' ? level.settings.sky : {}

  /** Half sizes of a mesh, by its shape and scale, turned about nothing: a broad check. */
  function halfSizes(actor: Extract<Actor, { kind: 'mesh' }>): Vec3 {
    const {
      width = 0,
      height = 0,
      depth = 0,
      radius = 0,
      tube = 0,
      radiusTop = 0,
      length = 0,
    } = actor.size
    const round = radius + tube || radiusTop
    const half: Vec3 =
      actor.shape === 'box'
        ? [width / 2, height / 2, depth / 2]
        : actor.shape === 'capsule'
          ? [round, length / 2 + round, round]
          : [round, actor.shape === 'sphere' ? round : height / 2, round]
    const [sx, sy, sz] = actor.transform.scale
    return [half[0] * Math.abs(sx), half[1] * Math.abs(sy), half[2] * Math.abs(sz)]
  }

  /** Where an actor stands, its parents' places added: no group here is turned or scaled. */
  function placeOf(level: Level, actor: Actor): Vec3 {
    const parent = level.actors.find(one => one.id === actor.parentId)
    const [x, y, z] = actor.transform.position
    if (!parent) return [x, y, z]
    const [px, py, pz] = placeOf(level, parent)
    return [x + px, y + py, z + pz]
  }

  it.each(NEW_IDS)('%s: a floor to stand on, one camera, a light, no script', id => {
    const template = templateById(id)
    const level = mainOf(id)
    expect(template?.scripts).toEqual({})
    expect(level.actors.filter(actor => actor.kind === 'camera')).toHaveLength(1)
    expect(level.actors.some(actor => actor.kind === 'light')).toBe(true)
    const floor = named(level, 'Floor')
    expect(floor.kind === 'mesh' && floor.physics).toBe('static')
    const top =
      floor.kind === 'mesh' ? floor.transform.position[1] + (floor.size.height ?? 0) / 2 : 1
    expect(top).toBeCloseTo(0)
    expect(level.actors.flatMap(actor => actor.components).map(one => one.type)).not.toContain(
      'script',
    )
  })

  it.each(NEW_IDS)('%s: the camera stands clear and sees what it frames', id => {
    const level = mainOf(id)
    const camera = named(level, 'Camera')
    const eye = camera.transform.position
    expect(eye[1]).toBeGreaterThan(0)
    const view = level.editorCamera
    if (!view) throw new Error(`${id} has no editor view`)
    for (const actor of level.actors) {
      if (actor.kind !== 'mesh' || actor.transform.rotation.some(angle => angle !== 0)) continue
      const place = placeOf(level, actor)
      const half = halfSizes(actor)
      // The first half of the view, sampled: what it frames may stand at its end.
      for (let share = 0; share <= 0.5; share += 0.02) {
        const seen = [0, 1, 2].map(
          axis => (eye[axis] ?? 0) + ((view.target[axis] ?? 0) - (eye[axis] ?? 0)) * share,
        )
        const inside = [0, 1, 2].every(
          axis => Math.abs((seen[axis] ?? 0) - (place[axis] ?? 0)) < (half[axis] ?? 0),
        )
        expect(inside, `${actor.name} stands in the view at ${share}`).toBe(false)
      }
    }
  })

  it.each(NEW_IDS)('%s: its sky and light fields are the engine’s', id => {
    const level = mainOf(id)
    for (const [part, fields] of Object.entries(partsOf(level)))
      if (typeof fields === 'object')
        for (const field of Object.keys(fields))
          if (!FOG_EXTRAS.includes(field))
            expect(schema.sky[part], `${part}.${field}`).toHaveProperty(field)
    for (const actor of level.actors)
      if (actor.kind === 'light')
        for (const field of Object.keys(actor.engine?.light ?? {}))
          expect(schema.objects.light, field).toHaveProperty(field)
  })

  it.each(NEW_IDS)('%s: every system an effect plays ships', id => {
    const template = templateById(id)
    for (const actor of mainOf(id).actors)
      if (actor.kind === 'particleEffect')
        expect(Object.keys(template?.files ?? {})).toContain(actor.system)
  })

  it('turns the product on its table, by the engine’s own component and no script', () => {
    const level = mainOf('productTurntable')
    const table = named(level, 'Turntable')
    expect(table.components[0]?.type).toBe('rotator')
    expect(named(level, 'Product').parentId).toBe(table.id)
  })

  it('draws the sky where the mood is outdoors, a plain colour where it is not', () => {
    expect(partsOf(mainOf('sunnyDay')).atmosphere).toBe(true)
    expect(partsOf(mainOf('partlyCloudy')).clouds).toBe(true)
    expect(partsOf(mainOf('studioBlack')).atmosphere).toBe(false)
    expect(mainOf('studioBlack').settings.background).toBe('#000000')
    expect(mainOf('moonSurface').settings.gravity).toBe(1.62)
    expect(mainOf('deepSpace').settings.gravity).toBe(0)
  })
})

describe('the levels', () => {
  // It drew the old air with no sun of its own, black under the horizon, beside three lights.
  it('opens the empty template on a new scene: the engine’s own sky and its sun, nothing else', () => {
    const { id: _id, ...fresh } = emptyLevel('Main')
    const { id: _made, ...made } = mainOf('empty')
    expect(made).toEqual(fresh)
  })

  it('puts the mascot in the player module, an avatar spawned on the start, facing the walk', () => {
    for (const [id, name] of [
      ['firstPerson', 'Player_FirstPerson'],
      ['thirdPerson', 'Player_ThirdPerson'],
    ]) {
      // The scene holds the start alone: a mark on the pad, its avatar a file of the project.
      const start = named(mainOf(id), 'PlayerStart')
      expect(start.kind).toBe('playerStart')
      expect(start.transform.position).toEqual([0, 0, 10])
      expect(mainOf(id).actors.some(actor => actor.parentId === start.id)).toBe(false)
      const level = playedOf(id)
      const module = named(level, name)
      const capsule = named(level, 'Capsule')
      const hero = named(level, 'Character')
      expect(module.kind).toBe('group')
      expect(module.parentId).toBe(start.id)
      expect(capsule.parentId).toBe(module.id)
      expect(hero.parentId).toBe(capsule.id)
      expect(hero.kind === 'model' && hero.animator?.body).toBe('Capsule')
      expect(hero.transform.rotation).toEqual([0, 180, 0])
    }
  })

  it('gives each view its own avatar file: one laid into a project keeps the files already there', () => {
    const avatars = ['firstPerson', 'thirdPerson', 'topDown'].map(
      id => mainOf(id).settings.player.avatar,
    )
    expect(new Set(avatars).size).toBe(avatars.length)
  })

  it('seats the third-person camera at its arm camera’s socket: 4 m back, 1.6 m up', () => {
    const level = playedOf('thirdPerson')
    const arm = named(level, 'ArmCamera')
    if (arm.kind !== 'armCamera') throw new Error('no arm camera')
    expect(arm.transform.position).toEqual([0, 1.6, 0])
    expect(arm.character).toMatchObject({ armLength: 4, armLagSpeed: 1 / 0.08 })
    expect(named(level, 'Camera').transform.position).toEqual([0, 0, 0])
    // The arm holds its numbers: the game mode says none of them.
    expect(mainOf('thirdPerson').settings.player.camera).toBeUndefined()
    expect(mainOf('thirdPerson').settings.player.character?.armLagSpeed).toBeUndefined()
    // The capsule holds Hero whole, feet to the top of its head (2.15 m): its centre halfway up.
    const body = named(level, 'Capsule')
    expect(body.kind === 'bodyCapsule' && body.character).toEqual({
      capsuleHeight: 2.15,
      capsuleRadius: 0.3,
    })
    expect(body.transform.position).toEqual([0, 1.075, 0])
    expect(named(level, 'Character').transform.position).toEqual([0, -1.075, 0])
  })

  it('stands the top-down camera in its avatar, on an arm turned down from the eye, above the walls', () => {
    const level = playedOf('topDown')
    const arm = named(level, 'ArmCamera')
    expect(arm.parentId).toBe(named(level, 'Character').id)
    if (arm.kind !== 'armCamera') throw new Error('no arm camera')
    expect(arm.character).toMatchObject({ armCollision: false })
    expect(named(level, 'Camera').transform.position).toEqual([0, 0, 0])
    // In the start's frame, as Play reads them: the arm's origin, and the camera at its end.
    const [sx, sy, sz] = named(level, 'PlayerStart').transform.position
    const inStart = (name: string): Vec3 => {
      const [x, y, z] = worldTransformOf(level, named(level, name)).position
      return [x - sx, y - sy, z - sz]
    }
    const pivot = inStart('ArmCamera')
    expect(pivot[1]).toBeCloseTo(1.7)
    const seat = inStart('Camera')
    expect(seat[1]).toBeCloseTo(12)
    expect(seat[2]).toBeCloseTo(4)
    // The view 12 m over the feet and 4 m back, looking down at eye height, as it always did.
    const played = armOfSeat('topDown', seat, pivot)
    expect(played.armPitch).toBeCloseTo(-Math.atan2(12 - 1.7, 4))
    expect(played.armLength).toBeCloseTo(Math.hypot(12 - 1.7, 4))
  })

  it('lays the playground of ADS: a court, a stair of eight, three jumps, six machines', () => {
    const level = mainOf('thirdPerson')
    const names = level.actors.map(actor => actor.name)
    expect(names.filter(name => name.startsWith('Court Step'))).toHaveLength(8)
    expect(names.filter(name => name.startsWith('Jump Block'))).toHaveLength(3)
    for (const machine of ['Lift', 'Ferry', 'Turnstile', 'Sentry', 'Beacon', 'Drone'])
      expect(names).toContain(machine)
    const step = named(level, 'Court Step 8')
    expect(step.kind === 'mesh' && step.size.height).toBeCloseTo(2.5)
  })

  it('stands the car on the grid, on its wheels, nose down the track', () => {
    const level = mainOf('car')
    const body = named(level, 'Car')
    expect(body.kind === 'mesh' && body.physics).toBe('dynamic')
    expect(body.transform.position[1]).toBeCloseTo(0.7)
    const wheels = level.actors.filter(
      actor => actor.parentId === body.id && actor.name.includes('Wheel'),
    )
    expect(wheels).toHaveLength(4)
    // The car is a vehicle of its own Details, its wheels those children.
    expect(body.engine?.vehicle).toMatchObject({ kind: 'car', wheels: wheels.map(w => w.name) })
  })

  it('closes the circuit: no band leaves a gap between two of its boxes', () => {
    const level = mainOf('car')
    const barrier = named(level, 'Barrier Left')
    const boxes = level.actors.filter(actor => actor.parentId === barrier.id)
    expect(boxes).toHaveLength(72)
    for (const [at, piece] of boxes.entries()) {
      const next = boxes[(at + 1) % boxes.length]
      if (piece.kind !== 'mesh' || next?.kind !== 'mesh') throw new Error('a band is boxes')
      const end = endOf(
        piece.transform.position,
        piece.transform.rotation[1],
        piece.size.depth ?? 0,
        1,
      )
      const start = endOf(
        next.transform.position,
        next.transform.rotation[1],
        next.size.depth ?? 0,
        -1,
      )
      expect(Math.hypot(end[0] - start[0], end[2] - start[2])).toBeLessThan(0.5)
    }
  })

  it('flies the plane at 120 m with the camera 30 m behind and 6 m up', () => {
    const level = mainOf('plane')
    expect(named(level, 'Aeroplane').transform.position).toEqual([0, 120, 60])
    expect(named(level, 'Camera').transform.position).toEqual([0, 126, 90])
  })

  it('gives the demonstration its stack and its shot', () => {
    const level = mainOf('postProcessing')
    expect(level.settings.post?.bloom).toEqual({ intensity: 0.35, threshold: 0.9 })
    expect(level.settings.post?.depthOfField?.focusDistance).toBe(15)
    const camera = named(level, 'Camera')
    expect(camera.components[0]?.props.source).toBe('Scripts/Shot.ts')
    expect(named(level, 'Path Point 2').transform.position).toEqual([0, 0, -5])
  })
})

describe('aimed', () => {
  /** Where XYZ angles in degrees point an actor's −Z: `Rx·Ry·Rz·(0, 0, −1)`. */
  function forward([x, y, z]: Vec3): Vec3 {
    const [a, b, c] = [x, y, z].map(angle => (angle * Math.PI) / 180)
    const v: Vec3 = [0, 0, -1]
    const rz: Vec3 = [
      v[0] * Math.cos(c ?? 0) - v[1] * Math.sin(c ?? 0),
      v[0] * Math.sin(c ?? 0) + v[1] * Math.cos(c ?? 0),
      v[2],
    ]
    const ry: Vec3 = [
      rz[0] * Math.cos(b ?? 0) + rz[2] * Math.sin(b ?? 0),
      rz[1],
      -rz[0] * Math.sin(b ?? 0) + rz[2] * Math.cos(b ?? 0),
    ]
    return [
      ry[0],
      ry[1] * Math.cos(a ?? 0) - ry[2] * Math.sin(a ?? 0),
      ry[1] * Math.sin(a ?? 0) + ry[2] * Math.cos(a ?? 0),
    ]
  }

  it.each<[Vec3, Vec3]>([
    [
      [5, 10, 7.5],
      [0, 0, 0],
    ],
    [
      [-30, 25, 15],
      [0, 0, 0],
    ],
    [
      [3, 5, -4],
      [0, 0, 0],
    ],
    [
      [0, 2, 0],
      [4, 2, 9],
    ],
  ])('points −Z from %j to %j', (from, to) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
    const looked = forward(aimed(from, to))
    for (const axis of [0, 1, 2])
      expect(looked[axis]).toBeCloseTo(((to[axis] ?? 0) - (from[axis] ?? 0)) / length, 4)
  })
})

/** Where a box laid along its yaw ends, ahead (1) or behind (−1). */
function endOf(centre: Vec3, yawDegrees: number, length: number, side: number): Vec3 {
  const yaw = (yawDegrees * Math.PI) / 180
  return [
    centre[0] + Math.sin(yaw) * (length / 2) * side,
    centre[1],
    centre[2] + Math.cos(yaw) * (length / 2) * side,
  ]
}

describe('the behaviour scripts', () => {
  type Hooks = {
    props?: Record<string, unknown>
    onStart?(self: unknown, game: unknown): void
    onUpdate?(self: unknown, game: unknown, dt: number): void
  }

  /** A compiled script's definition, its module run to the end as the runtime runs it. */
  function definitionOf(source: string): Hooks {
    const result = compileScript(source, 'Scripts/Test.ts')
    if (!result.ok) throw new Error(result.errors.map(error => error.message).join('; '))
    Object.assign(globalThis, { __t3dGame: { defineScript: (definition: Hooks) => definition } })
    const body = `let __default;\n${result.code.replace('export default', '__default =')}\nreturn __default`
    const made: unknown = new Function(body)()
    if (typeof made !== 'object' || made === null) throw new Error('no definition')
    return made
  }

  /** An actor as a script drives it: where it stands, and nothing else. */
  function actor(position: Vec3, props: Record<string, unknown>) {
    let at: Vec3 = [...position]
    return {
      id: 'a1',
      props,
      getPosition: (): Vec3 => [...at],
      setPosition: (x: number, y: number, z: number) => void (at = [x, y, z]),
      lookAt: () => undefined,
      getRotation: (): Vec3 => [0, 0, 0],
    }
  }

  const noGame = { find: () => null, player: { exists: false }, time: 0 }

  it('runs the lift up its rail and back down, at its pace', () => {
    const lift = definitionOf(templateById('thirdPerson')?.scripts['Scripts/Path.ts'] ?? '')
    const self = actor([-4, -2.35, 2], {
      waypoints: '-4 -2.35 2, -4 0.15 2',
      speed: 1.5,
      mode: 'pingPong',
      orientToTangent: false,
    })
    lift.onStart?.(self, noGame)
    const heights: number[] = []
    for (let frame = 0; frame < 300; frame++) {
      lift.onUpdate?.(self, noGame, 1 / 60)
      heights.push(self.getPosition()[1])
    }
    expect(Math.max(...heights)).toBeCloseTo(0.15, 5)
    // 2.5 m at 1.5 m/s: at the top after 100 frames, back at the bottom 100 frames later.
    expect(heights.findIndex(height => height > 0.1499)).toBeGreaterThanOrEqual(98)
    expect(heights.findIndex(height => height > 0.1499)).toBeLessThanOrEqual(101)
    expect(Math.min(...heights.slice(150, 250))).toBeCloseTo(-2.35, 5)
  })

  it('circles the beacon round its mark at its radius and height', () => {
    const orbit = definitionOf(templateById('thirdPerson')?.scripts['Scripts/Orbit.ts'] ?? '')
    const turnstile = { id: 't', getPosition: (): Vec3 => [0, 0.6, 6] }
    const game = { ...noGame, find: (name: string) => (name === 'Turnstile' ? turnstile : null) }
    const self = actor([3, 1.8, 6], { target: 'Turnstile', radius: 3, speed: 60, height: 1.2 })
    orbit.onStart?.(self, game)
    orbit.onUpdate?.(self, game, 1.5)
    const [x, y, z] = self.getPosition()
    expect(Math.hypot(x, z - 6)).toBeCloseTo(3)
    expect(y).toBeCloseTo(1.8)
    expect(x).toBeCloseTo(0)
  })
})
