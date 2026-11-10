import type { GuideHandle, World } from 'trillion3d'
import { cachedToken } from '@/engines/core/palette'
import { isWithin } from '@/model/hierarchy'
import { gameModeOf, type GameMode } from '@/model/gameMode'
import { isOnFoot, type Level, type PlayCamera, type Vec3 } from '@/model/level'
import { THIRD_PERSON, TOP_DOWN_PITCH } from '@/runtime/character'
import { DEG } from '@shared/vec3'
import { aheadOf, DEFAULT_ARM, lookOf } from '@/runtime/pawnRig'
import { playerStartOf } from '@/model/playerStart'
import { accentInk, createGuideSet } from './viewAids'

/**
 * The two aids AI Desktop Studio draws off the player rather than off a geometry
 * (`engines/scene/viewportAids.ts`, `springArmRigs.ts`): the capsule the walking body feels, in
 * the accent, and the arm the play camera hangs on, in red, from the body to the lens of the
 * camera where the first frame of play seats it. Always drawn while editing, as ADS does: a volume
 * nobody sees is one nobody tunes.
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
  arm: { from: Vec3; to: Vec3 } | null
  /** The actor they belong to: the Player Start, or the pawn a machine is played from. */
  owner: string | null
}

/** ADS's `CAMERA_LENS_REACH`: half the camera's body, its lens and its hood. */
const LENS_REACH = 0.18 + 0.16 + 0.025
/** CSS pixels: ADS's 22 mm beam, as it reads across a set. */
const ARM_WIDTH = 2

const NONE: RigAids = { cage: null, arm: null, owner: null }

const add = (a: Vec3, b: Vec3, scale = 1): Vec3 => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
]

/** The arm from the body to the seat, stopped at the lens; none when the lens covers it. */
function armTo(from: Vec3, seat: Vec3): RigAids['arm'] {
  const reach: Vec3 = [seat[0] - from[0], seat[1] - from[1], seat[2] - from[2]]
  const full = Math.hypot(...reach)
  const length = full - LENS_REACH
  return length > 0 ? { from, to: add(from, reach, length / full) } : null
}

/**
 * What the player rig of `runtime/character.ts` will stand and seat on the first frame: the pawn
 * in vehicle and aircraft modes, else the character on the Player Start. Same reading, same
 * defaults, so the arm drawn is the arm the game rides.
 */
export function rigAidsOf(
  level: Level,
  placed: Placed,
  defaults: BodyDefaults,
  /** The project's: a scene that names no mode plays its project's, and its aids follow. */
  game: GameMode | undefined,
): RigAids {
  const player = gameModeOf(game, level.settings).player
  const { mode } = player

  if (!isOnFoot(mode)) {
    const pawn = level.actors.find(actor => actor.name === player.pawn)
    const at = pawn && placed.positionOf(pawn.id)
    const turn = pawn && placed.turnOf(pawn.id)
    if (at && turn) {
      const arm = { ...DEFAULT_ARM, ...player.camera }
      const nose = lookOf(turn)
      const pitch = arm.pitch !== undefined ? arm.pitch * DEG : nose.pitch
      const pivot = add(at, [0, arm.height, 0])
      return {
        cage: null,
        arm: armTo(at, add(pivot, aheadOf({ yaw: nose.yaw, pitch }), -arm.distance)),
        owner: pawn.id,
      }
    }
  }

  const start = playerStartOf(level)
  const feet = start && placed.positionOf(start.id)
  if (!start || !feet) return NONE
  const height = player.capsuleHeight ?? defaults.capsuleHeight
  const radius = player.capsuleRadius ?? defaults.capsuleRadius
  const centre = add(feet, [0, height / 2, 0])
  const cage = { centre, height, radius }

  const owner = start.id
  if (mode === 'firstPerson' || mode === 'vehicle' || mode === 'aircraft')
    return {
      cage,
      arm: armTo(centre, add(feet, [0, player.eyeHeight ?? defaults.eyeHeight, 0])),
      owner,
    }
  const seated = (arm: PlayCamera, ahead: Vec3): RigAids => ({
    cage,
    arm: armTo(centre, add(add(feet, [0, arm.height, 0]), ahead, -arm.distance)),
    owner,
  })
  if (mode === 'thirdPerson')
    // Play starts looking the Player Start's way, level.
    return seated(
      { ...THIRD_PERSON, ...player.camera },
      aheadOf({ yaw: start.transform.rotation[1] * DEG, pitch: 0 }),
    )
  const arm = { distance: 0, height: 0, ...player.camera }
  return seated(arm, aheadOf({ yaw: 0, pitch: (arm.pitch ?? TOP_DOWN_PITCH) * DEG }))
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
              positions: [...aids.arm.from, ...aids.arm.to],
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
