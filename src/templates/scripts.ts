import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import type { TemplateFamily } from '@/model/templateFamily'

/** The scripts the templates ship, as files of the new project. */

export const ROTATOR_SCRIPT = `import { defineScript } from '@game'

/** Spins the actor around its vertical axis. */
export default defineScript({
  props: { speed: 90 },
  onUpdate(self, game, dt) {
    self.rotate(0, self.props.speed * dt, 0)
  },
})
`

export const COIN_SCRIPT = `import { defineScript } from '@game'

/** A coin: it spins, and the player picks it up by walking through it. */
export default defineScript({
  props: { value: 1, radius: 1.2 },
  onStart(self, game) {
    game.state.score ??= 0
    game.state.coins = ((game.state.coins as number) ?? 0) + 1
    game.ui.text('score', \`Pièces : \${game.state.score} / \${game.state.coins}\`, 'top-left')
  },
  onUpdate(self, game, dt) {
    self.rotate(0, 180 * dt, 0)
    if (game.player.exists && self.distanceTo() < self.props.radius) {
      game.state.score = (game.state.score as number) + self.props.value
      game.ui.text('score', \`Pièces : \${game.state.score} / \${game.state.coins}\`, 'top-left')
      game.emit('coin', self.name)
      self.destroy()
    }
  },
})
`

export const GOAL_SCRIPT = `import { defineScript } from '@game'

/** The finish line: a trigger that congratulates the player and starts the level again. */
export default defineScript({
  props: { message: 'Bravo, niveau terminé !' },
  onTriggerEnter(self, game) {
    game.ui.message(\`\${self.props.message} (\${game.state.score ?? 0} pièces)\`, 3)
    game.after(3, () => game.restart())
  },
})
`

export const LAUNCHER_SCRIPT = `import { defineScript } from '@game'

/** Press E to throw a ball where you look; R puts the level back. */
export default defineScript({
  props: { force: 12 },
  onStart(self, game) {
    game.ui.text('help', 'E : lancer une balle · R : recommencer', 'bottom')
  },
  onUpdate(self, game) {
    if (game.input.pressed('KeyR')) game.restart()
    if (!game.input.pressed('KeyE') || !game.player.exists) return
    const [x, y, z] = game.player.getPosition()
    const ball = game.spawn('sphere', {
      position: [x, y + 1.4, z - 1],
      size: { radius: 0.25 },
      color: '#346ef2',
      physics: 'dynamic',
      tags: ['ball'],
    })
    ball.impulse(0, 2, -self.props.force)
    game.log('Balle lancée', ball.name)
  },
})
`

export const DOOR_SCRIPT = `import { defineScript } from '@game'

/** Slides an actor (by name) up while the player stands in this trigger. */
export default defineScript({
  props: { door: 'Door', height: 3, speed: 2 },
  onStart(self, game) {
    game.state.doorOpen = false
  },
  onTriggerEnter(self, game) {
    game.state.doorOpen = true
  },
  onTriggerLeave(self, game) {
    game.state.doorOpen = false
  },
  onUpdate(self, game, dt) {
    const door = game.find(String(self.props.door))
    if (!door) return
    const [x, y, z] = door.getPosition()
    const goal = game.state.doorOpen ? self.props.height : 1.5
    const step = Math.sign(goal - y) * Math.min(Math.abs(goal - y), self.props.speed * dt)
    door.setPosition(x, y + step, z)
  },
})
`

export const NEW_SCRIPT = `import { defineScript } from '@game'

export default defineScript({
  props: {},
  onStart(self, game) {
    game.log(\`\${self.name} commence\`)
  },
  onUpdate(self, game, dt) {
    // Chaque image : dt secondes depuis la précédente.
  },
})
`

/** Where a template script lives in a new project. */
export const scriptPath = (name: string): string => `${DEFAULT_ROLE_PATHS.code}/${name}.ts`

/*
 * The scripts AI Desktop Studio's templates lay down beside their levels (`templateScript.ts`),
 * word for word but the module's name: named ACTIONS, never a key code, so the same body answers
 * a keyboard and a gamepad alike, and rebinding is a line of `Controls/*.input.json`. Empty
 * of gameplay on purpose: walking, driving and flying are the runtime's.
 */

export const PLAYER_SCRIPT = `import { defineScript } from '@game'

export default defineScript({
  onUpdate(self, ctx, dt) {
    // The runtime already walks, runs and jumps this body off the \`character\` context — you have
    // to write nothing at all for a keyboard and a gamepad to move it.
    const walking = ctx.input.axis2('move')

    // To DRIVE it yourself, ask the controller rather than placing the node: gravity, slopes and
    // walls still apply. It takes a DIRECTION — the pace is the CharacterController's — and what
    // you ask replaces the sticks for this step only.
    //   self.walk(walking.x, walking.y)
    //   if (ctx.input.button('jump')) self.jump()

    if (ctx.input.button('interact')) {
      // Whatever standing in front of something means in your game.
    }
  },
})
`

export const CAR_SCRIPT = `import { defineScript } from '@game'

export default defineScript({
  onUpdate(self, ctx, dt) {
    // The runtime drives, brakes and steers this body off the \`vehicle\` context.
    const throttle = ctx.input.axis('accelerate') - ctx.input.axis('brake')

    // To drive it yourself — this car alone, whatever the other cars of the scene are doing:
    //   self.drive(throttle, ctx.input.axis('steer'), ctx.input.button('handBrake'))

    if (ctx.input.button('exit')) {
      // Getting out is yours to write: the runtime holds the pedals, not the doors.
    }
  },
})
`

export const PLANE_SCRIPT = `import { defineScript } from '@game'

export default defineScript({
  onUpdate(self, ctx, dt) {
    // The runtime flies this body off the \`flight\` context — stick, rudder and throttle.
    const throttle = ctx.input.axis('throttle')

    // To fly it yourself, this aeroplane alone:
    //   self.fly(ctx.input.axis('pitch'), ctx.input.axis('roll'), ctx.input.axis('yaw'), throttle)
  },
})
`

/*
 * ADS's travelling components (Path, Patrol, Orbit, LookAt, Follow), which its playground's
 * machines wear, as scripts of the same name and the same fields. `target` names an actor;
 * `Player` names whoever is played.
 */

export const PATH_SCRIPT = `import { defineScript, type Vec3 } from '@game'

/**
 * Runs along a rail of POINTS at a steady pace — a cart, a lift, a platform on rails.
 * \`waypoints\`: \`x y z, x y z…\` in metres. \`mode\`: once, loop or pingPong.
 */
type Run = { at: number; forward: boolean; done: boolean }
const runs = new Map<string, Run>()

export default defineScript({
  props: { waypoints: '', speed: 2, mode: 'loop', orientToTangent: false },
  onStart(self) {
    runs.set(self.id, { at: 0, forward: true, done: false })
  },
  onUpdate(self, game, dt) {
    const rail = pointsOf(self.props.waypoints)
    const run = runs.get(self.id)
    const point = run ? rail[Math.min(run.at, rail.length - 1)] : undefined
    if (!run || run.done || !point) return
    if (self.props.orientToTangent) self.lookAt(...point)
    const [next, arrived] = stepTowards(self.getPosition(), point, self.props.speed * dt)
    self.setPosition(...next)
    if (arrived) advance(run, rail.length, self.props.mode)
  },
})

function pointsOf(said: string): Vec3[] {
  const points: Vec3[] = []
  for (const part of said.split(',')) {
    const [x, y, z, ...rest] = part.trim().split(/\\s+/).map(Number)
    if (x === undefined || y === undefined || z === undefined || rest.length) continue
    if ([x, y, z].every(Number.isFinite)) points.push([x, y, z])
  }
  return points
}

function stepTowards(at: Vec3, to: Vec3, most: number): [Vec3, boolean] {
  const d = [to[0] - at[0], to[1] - at[1], to[2] - at[2]]
  const distance = Math.hypot(d[0], d[1], d[2])
  if (distance <= most || distance === 0) return [to, true]
  const k = most / distance
  return [[at[0] + d[0] * k, at[1] + d[1] * k, at[2] + d[2] * k], false]
}

function advance(run: Run, count: number, mode: string) {
  if (mode === 'once') {
    if (run.at + 1 >= count) run.done = true
    else run.at += 1
    return
  }
  if (mode === 'loop') {
    run.at = (run.at + 1) % count
    return
  }
  if (run.forward && run.at + 1 >= count) run.forward = false
  else if (!run.forward && run.at === 0) run.forward = true
  run.at = Math.min(Math.max(run.at + (run.forward ? 1 : -1), 0), count - 1)
}
`

export const PATROL_SCRIPT = `import { defineScript, type Vec3 } from '@game'

/**
 * Walks from one NAMED actor to the next, waiting at each — a sentry. \`waypoints\`: actor
 * names, comma separated: move a mark in the level and the round follows it.
 */
type Round = { at: number; forward: boolean; done: boolean; waited: number }
const rounds = new Map<string, Round>()

export default defineScript({
  props: { waypoints: '', speed: 2, waitSeconds: 1, mode: 'pingPong' },
  onStart(self) {
    rounds.set(self.id, { at: 0, forward: true, done: false, waited: 0 })
  },
  onUpdate(self, game, dt) {
    const marks = self.props.waypoints
      .split(',')
      .map(name => name.trim())
      .flatMap(name => {
        const mark = name ? game.find(name) : null
        return mark && mark.id !== self.id ? [mark] : []
      })
    const round = rounds.get(self.id)
    if (!round || round.done || marks.length === 0) return
    if (round.waited > 0) {
      round.waited = Math.max(0, round.waited - dt)
      return
    }
    const mark = marks[Math.min(round.at, marks.length - 1)]
    if (!mark) return
    const [next, arrived] = stepTowards(self.getPosition(), mark.getPosition(), self.props.speed * dt)
    self.setPosition(...next)
    if (!arrived) return
    round.waited = self.props.waitSeconds
    advance(round, marks.length, self.props.mode)
  },
})

function stepTowards(at: Vec3, to: Vec3, most: number): [Vec3, boolean] {
  const d = [to[0] - at[0], to[1] - at[1], to[2] - at[2]]
  const distance = Math.hypot(d[0], d[1], d[2])
  if (distance <= most || distance === 0) return [to, true]
  const k = most / distance
  return [[at[0] + d[0] * k, at[1] + d[1] * k, at[2] + d[2] * k], false]
}

function advance(round: Round, count: number, mode: string) {
  if (mode === 'once') {
    if (round.at + 1 >= count) round.done = true
    else round.at += 1
    return
  }
  if (mode === 'loop') {
    round.at = (round.at + 1) % count
    return
  }
  if (round.forward && round.at + 1 >= count) round.forward = false
  else if (!round.forward && round.at === 0) round.forward = true
  round.at = Math.min(Math.max(round.at + (round.forward ? 1 : -1), 0), count - 1)
}
`

export const ORBIT_SCRIPT = `import { defineScript } from '@game'

/**
 * Circles an actor (\`target\`; none: the level's origin) at \`radius\` metres and \`height\`
 * above it, \`speed\` degrees a second — a negative one turns the other way.
 */
const angles = new Map<string, number>()

export default defineScript({
  props: { target: '', radius: 5, speed: 45, height: 0 },
  onStart(self) {
    angles.set(self.id, 0)
  },
  onUpdate(self, game, dt) {
    const angle = ((angles.get(self.id) ?? 0) + self.props.speed * (Math.PI / 180) * dt) % (2 * Math.PI)
    angles.set(self.id, angle)
    const target = self.props.target ? game.find(self.props.target) : null
    const [x, y, z] = target && target.id !== self.id ? target.getPosition() : [0, 0, 0]
    const { radius, height } = self.props
    self.setPosition(x + Math.cos(angle) * radius, y + height, z + Math.sin(angle) * radius)
  },
})
`

export const LOOK_AT_SCRIPT = `import { defineScript, type Game, type Vec3 } from '@game'

/**
 * Keeps facing \`target\` (an actor, or \`Player\`), turning at most \`turnSpeed\` degrees a
 * second — zero turns at once.
 */
export default defineScript({
  props: { target: 'Player', turnSpeed: 0 },
  onUpdate(self, game, dt) {
    const to = targetOf(game, self.props.target, self.id)
    if (!to) return
    const from = self.getPosition()
    const wanted = unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]])
    if (!wanted) return
    const most = self.props.turnSpeed * (Math.PI / 180) * dt
    const facing = forwardOf(self.getRotation())
    const angle = Math.acos(Math.min(1, Math.max(-1, dot(facing, wanted))))
    if (most <= 0 || angle <= most || angle === 0) return self.lookAt(...to)
    const t = most / angle
    const a = Math.sin((1 - t) * angle) / Math.sin(angle)
    const b = Math.sin(t * angle) / Math.sin(angle)
    self.lookAt(
      from[0] + a * facing[0] + b * wanted[0],
      from[1] + a * facing[1] + b * wanted[1],
      from[2] + a * facing[2] + b * wanted[2],
    )
  },
})

/** Half the walker's 1.8 m: the player is watched at its middle, as ADS aims at its capsule. */
const MIDDLE = 0.9

function targetOf(game: Game, name: string, self: string): Vec3 | null {
  const actor = name ? game.find(name) : null
  if (actor) return actor.id === self ? null : actor.getPosition()
  if (name !== 'Player' || !game.player.exists) return null
  const [x, y, z] = game.player.getPosition()
  return [x, y + MIDDLE, z]
}

/** Where an actor turned by XYZ angles (degrees) looks: its −Z. */
function forwardOf([x, y]: Vec3): Vec3 {
  const a = (x * Math.PI) / 180
  const b = (y * Math.PI) / 180
  return [-Math.sin(b), Math.cos(b) * Math.sin(a), -Math.cos(b) * Math.cos(a)]
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function unit(v: Vec3): Vec3 | null {
  const length = Math.hypot(v[0], v[1], v[2])
  return length > 0 ? [v[0] / length, v[1] / length, v[2] / length] : null
}
`

export const FOLLOW_SCRIPT = `import { defineScript, type Game, type Vec3 } from '@game'

/**
 * Goes after \`target\` (an actor, or \`Player\`) and stops \`stopDistance\` metres short of it,
 * gathering and losing pace at \`acceleration\` m/s².
 */
const paces = new Map<string, number>()

export default defineScript({
  props: { target: 'Player', speed: 3, stopDistance: 1.5, acceleration: 8 },
  onStart(self) {
    paces.set(self.id, 0)
  },
  onUpdate(self, game, dt) {
    const to = targetOf(game, self.props.target, self.id)
    if (!to) return
    const at = self.getPosition()
    const d = [to[0] - at[0], to[1] - at[1], to[2] - at[2]]
    const distance = Math.hypot(d[0], d[1], d[2])
    const { speed, stopDistance, acceleration } = self.props
    const asked = distance > stopDistance ? speed : 0
    const held = paces.get(self.id) ?? 0
    const change = acceleration * dt
    const pace = held < asked ? Math.min(asked, held + change) : Math.max(asked, held - change)
    paces.set(self.id, pace)
    if (pace === 0 || distance === 0) return
    const step = Math.min(pace * dt, Math.max(0, distance - stopDistance)) / distance
    self.setPosition(at[0] + d[0] * step, at[1] + d[1] * step, at[2] + d[2] * step)
  },
})

/** Half the walker's 1.8 m: the player is followed at its middle, as ADS aims at its capsule. */
const MIDDLE = 0.9

function targetOf(game: Game, name: string, self: string): Vec3 | null {
  const actor = name ? game.find(name) : null
  if (actor) return actor.id === self ? null : actor.getPosition()
  if (name !== 'Player' || !game.player.exists) return null
  const [x, y, z] = game.player.getPosition()
  return [x, y + MIDDLE, z]
}
`

export const SHOT_SCRIPT = `import { defineScript, type Game, type Vec3 } from '@game'

/**
 * A camera shot, as ADS's timeline plays its demonstration: the camera runs the points of
 * \`rail\` (\`<rail> Point 1\`, \`<rail> Point 2\`…) over \`duration\` seconds, eased, aimed at
 * \`target\`, while the depth of field racks focus, the bloom flares and the exposure falls.
 */

/** [second, value] keys, each value ADDED to the level's own setting, as ADS keys its post. */
const FOCUS: [number, number][] = [[0, 0], [3, -13]]
const BLOOM: [number, number][] = [[0, 0], [1.5, 1.15], [3, 0]]
/** Stops. */
const EXPOSURE: [number, number][] = [[0, 0], [5, -1.32]]

type Rest = { bloom?: number; focus?: number; exposure?: number }
const rests = new Map<string, Rest>()

export default defineScript({
  props: { rail: 'Path', duration: 5, easing: 'easeInOut', from: 0, to: 1, target: [0, 1, 0] },
  onStart(self, game) {
    const { post } = game
    rests.set(self.id, {
      bloom: post.bloom?.intensity,
      focus: post.depthOfField?.focusDistance,
      exposure: typeof post.exposure === 'number' ? post.exposure : undefined,
    })
  },
  onUpdate(self, game) {
    const t = Math.min(Math.max(game.time / self.props.duration, 0), 1)
    const { from, to } = self.props
    const along = from + (to - from) * ease(self.props.easing, t)
    const rail = railOf(game, self.props.rail)
    const at = pointAlong(rail, along)
    if (at) self.setPosition(...at)
    const [x, y, z] = self.props.target
    self.lookAt(x, y, z)

    const rest = rests.get(self.id)
    const { post } = game
    if (post.bloom && rest?.bloom !== undefined) post.bloom.intensity = Math.max(0, rest.bloom + keyed(BLOOM, game.time))
    if (post.depthOfField && rest?.focus !== undefined) post.depthOfField.focusDistance = Math.max(0.01, rest.focus + keyed(FOCUS, game.time))
    if (rest?.exposure !== undefined) post.exposure = rest.exposure * 2 ** keyed(EXPOSURE, game.time)
  },
})

function railOf(game: Game, name: string): Vec3[] {
  const points: Vec3[] = []
  for (let n = 1; ; n++) {
    const point = game.find(\`\${name} Point \${n}\`)
    if (!point) return points
    points.push(point.getPosition())
  }
}

/** The point a share \`u\` of the way along the rail, by length. */
function pointAlong(rail: Vec3[], u: number): Vec3 | null {
  const first = rail[0]
  if (!first) return null
  const spans = rail.slice(1).map((to, i) => {
    const from = rail[i] ?? to
    return { from, to, length: Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) }
  })
  let left = u * spans.reduce((sum, span) => sum + span.length, 0)
  for (const span of spans) {
    if (left <= span.length && span.length > 0) {
      const k = left / span.length
      const [ax, ay, az] = span.from
      const [bx, by, bz] = span.to
      return [ax + (bx - ax) * k, ay + (by - ay) * k, az + (bz - az) * k]
    }
    left -= span.length
  }
  return spans.at(-1)?.to ?? first
}

function ease(easing: string, at: number): number {
  if (easing === 'easeIn') return at * at
  if (easing === 'easeOut') return 1 - (1 - at) * (1 - at)
  if (easing === 'easeInOut') return at < 0.5 ? 2 * at * at : 1 - 2 * (1 - at) * (1 - at)
  return at
}

/** The value of linear keys at \`time\`, held past the last. */
function keyed(keys: [number, number][], time: number): number {
  let before = keys[0]
  for (const key of keys) {
    if (key[0] > time && before) {
      const span = key[0] - before[0]
      return span > 0 ? before[1] + ((key[1] - before[1]) * (time - before[0])) / span : key[1]
    }
    before = key
  }
  return before ? before[1] : 0
}
`

/**
 * What a new script starts from: `script.create { template }` and the « Nouveau document » window
 * read this one table, so an agent and a person are offered the same list: the six gameplay
 * pieces, then the scripts the templates lay beside their levels, unchanged.
 */
export const SCRIPT_TEMPLATES = {
  empty: NEW_SCRIPT,
  rotator: ROTATOR_SCRIPT,
  coin: COIN_SCRIPT,
  goal: GOAL_SCRIPT,
  launcher: LAUNCHER_SCRIPT,
  door: DOOR_SCRIPT,
  player: PLAYER_SCRIPT,
  car: CAR_SCRIPT,
  plane: PLANE_SCRIPT,
  path: PATH_SCRIPT,
  patrol: PATROL_SCRIPT,
  orbit: ORBIT_SCRIPT,
  lookAt: LOOK_AT_SCRIPT,
  follow: FOLLOW_SCRIPT,
  shot: SHOT_SCRIPT,
}

export type ScriptTemplateId = keyof typeof SCRIPT_TEMPLATES

/** As the library lists them: the blank one and the gameplay pieces, then what plays, moves, aims. */
export const SCRIPT_FAMILIES: readonly TemplateFamily<ScriptTemplateId>[] = [
  { id: 'essentials', templates: ['empty', 'rotator', 'coin', 'goal', 'launcher', 'door'] },
  { id: 'control', templates: ['player', 'car', 'plane'] },
  { id: 'motion', templates: ['path', 'patrol', 'orbit', 'follow'] },
  { id: 'aim', templates: ['lookAt', 'shot'] },
]

export const SCRIPT_TEMPLATE_IDS: readonly ScriptTemplateId[] = SCRIPT_FAMILIES.flatMap(
  family => family.templates,
)

export const DEFAULT_SCRIPT_TEMPLATE: ScriptTemplateId = 'empty'
