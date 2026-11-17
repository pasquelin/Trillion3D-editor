import type { GuideHandle, World } from 'trillion3d'
import { cachedToken } from '@/engines/core/palette'
import { actorsById, isWithin, subtreeIds } from '@/model/hierarchy'
import { gameModeOf, type GameMode } from '@/model/gameMode'
import { CHASE_DEFAULTS, characterNumber, isOnFoot, type Level, type Vec3 } from '@/model/level'
import { defaultSeatOf, seatedEye } from '@/runtime/character'
import { conjugate, cross, DEG, normalize, rotate, type V3 } from '@shared/vec3'
import { aheadOf, lookOf } from '@/runtime/avatarRig'
import { isAvatarPath, avatarRootOf } from '@/model/avatar'
import { playerCameraOf, playerStartOf } from '@/model/playerStart'
import { CAMERA_BODY, CAMERA_FRONT } from './cameraBody'
import { accentInk, createGuideSet } from './viewAids'

/**
 * The two aids AI Desktop Studio draws off the player rather than off a geometry
 * (`engines/scene/viewportAids.ts`, `armCameraRigs.ts`): the capsule the walking body feels, in
 * the accent, and the arm the play camera hangs on, in red, from the pivot the game swings it
 * about to the camera where the first frame of play seats it, an arrowhead touching the camera.
 * Always drawn while editing, as ADS does: a volume nobody sees is one nobody tunes.
 *
 * Engine guides: never lit, never picked, left out of a capture. Hidden by the scene like any
 * object in front of them, the author's choice over ADS's always-on-top; drawn over everything only
 * while the actor carrying them, or something it holds, is selected.
 */

type Turn = { x: number; y: number; z: number; w: number }

/** Where the level's actors stand once placed: what the editor's world says, not the document. */
export type Placed = {
  positionOf(id: string): Vec3 | null
  turnOf(id: string): Turn | null
}

/** The character's body at the engine's defaults, which the level's player settings override. */
type BodyDefaults = { capsuleHeight: number; capsuleRadius: number; eyeHeight: number }

type RigAids = {
  cage: { centre: Vec3; height: number; radius: number } | null
  /**
   * From the body to where the arm meets the camera; `aim`, where a camera no actor draws looks
   * from `to`: the aid draws that camera.
   */
  arm: { from: Vec3; to: Vec3; aim?: Vec3 } | null
  /** The actor they belong to: the Player Start, or the avatar a machine is played from. */
  owner: string | null
}

/** CSS pixels: a beam that reads across a set, over the cage's hairlines. */
const ARM_WIDTH = 3
/** The camera drawn where no actor stands, against the arm's length, held between a hand's width
 *  and a car's: it reads from as far as the arm is long. */
const LENS = { share: 0.06, least: 0.15, most: 1.2 }

const within = (value: number, { least, most }: { least: number; most: number }) =>
  Math.min(most, Math.max(least, value))

const NONE: RigAids = { cage: null, arm: null, owner: null }

const add = (a: Vec3, b: Vec3, scale = 1): Vec3 => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
]

const asV3 = ([x, y, z]: Vec3): V3 => ({ x, y, z })
const asVec3 = ({ x, y, z }: V3): Vec3 => [x, y, z]

/**
 * How far from its centre a line leaving the camera actor along `out` (a unit vector) leaves the
 * body `cameraBody.ts` draws: through the hood when it leaves ahead close to the line of sight,
 * down −Z, else through the box.
 */
function cameraExit(out: Vec3, turn: Turn): number {
  const { x, y, z } = rotate(asV3(out), conjugate(turn))
  const half = [CAMERA_BODY.width / 2, CAMERA_BODY.height / 2, CAMERA_BODY.depth / 2]
  const box = Math.min(...[x, y, z].map((along, axis) => Math.abs(half[axis] / along)))
  const front = CAMERA_FRONT.reach / -z
  return z < 0 && Math.hypot(x, y) * front <= CAMERA_FRONT.radius ? front : box
}

/**
 * The arm from `pivot` to `camera`, stopped where it meets the body of a camera actor turned
 * `turn`; at the camera itself when none is drawn there. None when the body covers the pivot.
 */
function armTo(pivot: Vec3, camera: Vec3, turn: Turn | null): RigAids['arm'] {
  const reach = add(camera, pivot, -1)
  const full = Math.hypot(...reach)
  const short = turn && full > 0 ? cameraExit(add([0, 0, 0], reach, -1 / full), turn) : 0
  return full > short ? { from: pivot, to: add(pivot, reach, (full - short) / full) } : null
}

/**
 * What the player rig of `runtime/character.ts` will stand and seat on the first frame: the avatar
 * in vehicle and aircraft modes, else the character on the Player Start. Same reading, same
 * defaults, so the arm drawn is the arm the game rides.
 */
export function rigAidsOf(
  level: Level,
  placed: Placed,
  defaults: BodyDefaults,
  /** The project's: a scene that names no mode plays its project's, and its aids follow. */
  game: GameMode | undefined,
  /** The view is an avatar's own tab (its document's, whichever tab is in front). */
  avatarTab: boolean,
): RigAids {
  const player = gameModeOf(game, level.settings).player
  const { mode } = player

  if (!isOnFoot(mode)) {
    const avatar = level.actors.find(actor => actor.name === player.avatar)
    const at = avatar && placed.positionOf(avatar.id)
    const turn = avatar && placed.turnOf(avatar.id)
    if (at && turn) {
      const arm = { ...CHASE_DEFAULTS, ...player.camera }
      const nose = lookOf(turn)
      const pitch = arm.pitch !== undefined ? arm.pitch * DEG : nose.pitch
      const pivot = add(at, [0, arm.height, 0])
      const camera = add(pivot, aheadOf({ yaw: nose.yaw, pitch }), -arm.distance)
      // Out of the machine's body, to the camera that looks at the pivot above it.
      const reach = armTo(at, camera, null)
      return { cage: null, arm: reach && { ...reach, aim: pivot }, owner: avatar.id }
    }
  }

  // In an avatar's own tab, its root stands where the Player Start it spawns at will: the aids are
  // drawn off it, as the game will stand it.
  const start = playerStartOf(level) ?? (avatarTab ? avatarRootOf(level.actors) : undefined)
  const feet = start && placed.positionOf(start.id)
  if (!start || !feet) return NONE
  const owner = start.id
  // An avatar's capsule and arm camera are drawn as themselves (`build.ts`): no second cage, no
  // second arm. Without a capsule the body is the engine's: a game mode's sizes are no avatar's.
  const under = new Set(subtreeIds(level, start.id))
  const own = playerCameraOf(level, under)
  const byId = actorsById(level)
  const hasCapsule = [...under].some(id => byId.get(id)?.kind === 'bodyCapsule')
  const onArm = byId.get(own?.parentId ?? '')?.kind === 'armCamera'
  const { capsuleHeight: height, capsuleRadius: radius } = defaults
  const cage = hasCapsule ? null : { centre: add(feet, [0, height / 2, 0]), height, radius }

  // With no arm camera, the arm swings about the eye in every mode on foot (the engine's
  // `characterArm.ts`), to where the start's camera actor sits; an arm camera draws its own.
  const eyeHeight = characterNumber(player.character, 'eyeHeight') ?? defaults.eyeHeight
  const eye = add(feet, [0, eyeHeight, 0])
  const seated = own && placed.positionOf(own.id)
  if (seated) return { cage, arm: onArm ? null : armTo(eye, seated, placed.turnOf(own.id)), owner }
  // An avatar file spawned here carries its own camera, drawn in its own tab: the mark shows the body.
  if (isAvatarPath(player.avatar)) return { cage, arm: null, owner }
  // Without one: where the mode's default seats it, the start's way; through the eyes, no arm.
  const seat = defaultSeatOf(mode)
  const camera = seat && seatedEye(feet, start.transform.rotation[1] * DEG, seat, 0)
  const reach = camera && armTo(eye, camera, null)
  return { cage, arm: reach && { ...reach, aim: eye }, owner }
}

/** Two ways across `forward`: off the vertical, unless it runs along it. */
function across(forward: V3): [V3, V3] {
  const up = Math.abs(forward.y) > 0.99 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }
  const side = normalize(cross(forward, up))
  return [side, cross(side, forward)]
}

/**
 * The arm as segments: its shaft from the body to the camera, and where no actor draws the camera,
 * a camera — a pyramid from its lens opening toward what it looks at, which says the way it looks.
 */
export function armSegments({ from, to, aim }: NonNullable<RigAids['arm']>): number[] {
  const full = Math.hypot(...add(to, from, -1))
  return [...from, ...to, ...(aim ? lensSegments(to, aim, full) : [])]
}

/** A camera at `at` looking at `aim`, sized against an arm `full` metres long. */
function lensSegments(at: Vec3, aim: Vec3, full: number): number[] {
  const size = within(full * LENS.share, LENS)
  const forward = normalize(asV3(add(aim, at, -1)))
  const [side, up] = across(forward)
  const centre = add(at, asVec3(forward), size * 1.2)
  // The picture's corners, wider than high, and the lens they all meet at.
  const corners = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ].map(([x = 0, y = 0]) =>
    add(add(centre, asVec3(side), x * size * 0.8), asVec3(up), y * size * 0.6),
  )
  return corners.flatMap((corner, index) => [
    ...at,
    ...corner,
    ...corner,
    ...(corners[(index + 1) % corners.length] ?? corner),
  ])
}

/**
 * ADS's cage, `WireframeGeometry(new CapsuleGeometry(radius, cylinder, 4, 8))` of three r185 as
 * segments: every row's ring, every column's meridian, and each quad's diagonal.
 */
export function capsuleCage({ centre, height, radius }: NonNullable<RigAids['cage']>): number[] {
  const CAP = 4
  const AROUND = 8
  const half = Math.max(0, height - 2 * radius) / 2
  const rows: { y: number; r: number }[] = []
  for (let i = 0; i <= CAP; i++) {
    const angle = (i / CAP) * (Math.PI / 2)
    rows.push({ y: -half - radius * Math.cos(angle), r: radius * Math.sin(angle) })
  }
  for (let i = 1; i <= CAP; i++) {
    const angle = (i / CAP) * (Math.PI / 2)
    rows.push({ y: half + radius * Math.sin(angle), r: radius * Math.cos(angle) })
  }
  const point = (row: number, column: number): Vec3 => {
    const { y, r } = rows[row]
    const theta = (column / AROUND) * Math.PI * 2
    return [centre[0] - r * Math.cos(theta), centre[1] + y, centre[2] + r * Math.sin(theta)]
  }
  const segments: number[] = []
  const edge = (a: Vec3, b: Vec3) => {
    if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) segments.push(...a, ...b)
  }
  for (let row = 0; row < rows.length; row++)
    for (let column = 0; column < AROUND; column++) {
      edge(point(row, column), point(row, column + 1))
      if (row === 0) continue
      edge(point(row - 1, column), point(row, column))
      edge(point(row - 1, column + 1), point(row, column))
    }
  return segments
}

/** Whether the selection holds the actor the aids belong to, or something under it. */
export function rigAidsSelected(
  level: Level,
  aids: RigAids,
  selection: readonly string[],
): boolean {
  const { owner } = aids
  return owner !== null && selection.some(id => isWithin(level, id, owner))
}

/** The aids in a world, redrawn only when what they show moved. */
export function createRigAids(world: World) {
  const guides = createGuideSet(world)
  return {
    /** `selected`: the owner or something under it is selected, so the aids show through walls. */
    show(aids: RigAids, selected: boolean) {
      guides.draw(JSON.stringify([aids, selected]), () => {
        const drawn: GuideHandle[] = []
        // ADS's palette: the cage in the accent, the arm in the one colour of its own.
        if (aids.cage)
          drawn.push(
            world.guides.lines({
              positions: capsuleCage(aids.cage),
              color: accentInk(),
              foreground: selected,
            }),
          )
        if (aids.arm)
          drawn.push(
            world.guides.lines({
              positions: armSegments(aids.arm),
              color: cachedToken('--color-danger') || '#ff715b',
              width: ARM_WIDTH,
              foreground: selected,
            }),
          )
        return drawn
      })
    },
    setVisible: guides.setVisible,
    dispose: guides.dispose,
  }
}
