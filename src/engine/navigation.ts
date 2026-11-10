import type { Object3D, ViewRect, World } from 'trillion3d'
import type { MotionId } from '@shared/domain/shortcut'
import { takesKey } from '@/helpers/typing'
import { modalOpen } from '@/hooks/useEscapeClose'
import { currentScheme, FLY_SPEED, flySpeedNow, motionFor, useBindings } from '@/stores/bindings'
import { useEditorStore } from '@/stores/editor'
import { add, dot, length, normalize, rotate, scale, sub, type V3 } from '@shared/vec3'
import type { Engine } from './loadEngine'
import { withinClick } from './marqueeSelection'
import {
  anglesFromDirection,
  directionFromAngles,
  dollyTo,
  dragNotchesOf,
  flightStep,
  gazeOf,
  gazeTargetOf,
  gestureOf,
  groundDistance,
  lookRotation,
  maskOf,
  notchesOf,
  onScreen,
  orbitAround,
  panBy,
  pinchReading,
  PIVOT_AHEAD,
  pivotFor,
  cameraPoseOf,
  speedAfterWheel,
  turnBy,
  walkBy,
  type CameraPose,
  type Gesture,
  type SphericalAngles,
} from './navigationMath'
import { inRect } from './panes'

/**
 * The level viewport's camera, driven the way the chosen navigation preset says (AI Desktop
 * Studio's `ViewportNavigation` and `SceneRenderer` flight, on the Trillion3D camera).
 *
 * The engine's orbit controller binds its gestures for good — primary drag turns, any other pans,
 * the wheel zooms — and no preset can be spelled with it. So the world's controller is set to
 * `none`, which the engine reserves for « a page that poses the camera itself », and every gesture
 * is written here on `world.camera`. `world.controls.target` stays the point the view looks at,
 * on the line of sight, which is what `cameraPose`, `placeCamera` and `frame` read.
 */

type NavigationHost = {
  /** What a pointer ray may meet: the level, never the grid or the handles. */
  root: Object3D
  /** The rectangle of the canvas the editor's eye is drawn over — the first pane of the quad
   *  layout —, CSS pixels from its top left; the whole canvas when null. A press or a wheel outside
   *  it belongs to another view. */
  area(): ViewRect | null
  objectOf(id: string): Object3D | null
  selection(): readonly string[]
}

type Navigation = {
  /** The persistent walk mode: pointer captured, the mouse is the head, the keys fly. */
  readonly navigating: boolean
  /** How many times a gesture of the person's moved the camera: a click or a rectangle during
   *  which it grew moved the view, and selects nothing. A camera moved by the editor — a focus, a
   *  follow — is not counted. */
  readonly moves: number
  setNavigating(on: boolean): void
  /** The session speed, as the snap bar's speed menu sets it: the one the wheel writes in flight. */
  setFlySpeed(speed: number): void
  dispose(): void
}

let current: Navigation | null = null

/** The navigation of the viewport mounted now, for the commands that drive it. */
export const currentNavigation = (): Navigation | null => current

type Point = { clientX: number; clientY: number }

type Drag = {
  kind: Gesture
  pointerId: number
  button: number
  x: number
  y: number
  /** Where it was pressed, in canvas pixels: what an orbit decides its pivot from. */
  pressedAt: { x: number; y: number }
  pivot: V3 | null
  /** The pivot was a fallback, and the ray query still on its way may replace it. */
  provisional: boolean
  moved: boolean
}

type Flight = { pointerId: number; button: number; x: number; y: number; look: SphericalAngles }

/** The wheel's aim, held for a burst of notches so a trackpad does not re-aim at every event. */
type WheelAim = { aim: V3; aimed: V3 }

const WHEEL_SETTLES_MS = 250
const DEFAULT_REACH = 10
const LEVEL: SphericalAngles = { elevation: 0, azimuth: 0 }

export function attachNavigation(
  engine: Engine,
  world: World,
  canvas: HTMLCanvasElement,
  host: NavigationHost,
): Navigation {
  world.controls.kind = 'none'
  const camera = world.camera

  let drag: Drag | null = null
  let flight: Flight | null = null
  let navigating = false
  let captured = false
  let look: SphericalAngles = LEVEL
  const held = new Set<MotionId>()
  let wheelAim: WheelAim | null = null
  let wheelSettling: ReturnType<typeof setTimeout> | null = null
  const touches = new Map<number, Point>()
  let pinch: { gap: number; middleX: number; middleY: number } | null = null
  let frame = 0
  let lastTick = 0
  /** The pivot the view last settled on — off the line of sight after a zoom to the pointer —
   *  and the pose it belongs to: once something else moves the camera, it no longer holds. */
  let settled: { pivot: V3; position: V3 } | null = null

  const pose = (): CameraPose => cameraPoseOf(camera)
  let moves = 0
  const write = ({ position, quaternion }: CameraPose): void => {
    moves += 1
    camera.position.set(position.x, position.y, position.z)
    camera.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w)
    camera.updateMatrixWorld()
    world.invalidate()
  }
  const target = (): V3 => {
    const t = world.controls.target
    return { x: t.x, y: t.y, z: t.z }
  }
  const setTarget = (point: V3): void => {
    world.controls.target.set(point.x, point.y, point.z)
  }
  /** The target put back on the line of sight, and the camera told what it frames. A pivot the
   *  camera went past is not one to turn around: the point ahead of it is. */
  const settle = (pivot: V3): void => {
    const now = pose()
    const gaze = gazeOf(now.quaternion)
    const onSight = gazeTargetOf(now.position, gaze, pivot)
    setTarget(onSight)
    settled = {
      pivot: dot(sub(pivot, now.position), gaze) > 0 ? pivot : onSight,
      position: now.position,
    }
    camera.setViewTarget(onSight)
  }
  const settledPivot = (): V3 => {
    const { position } = pose()
    return settled && length(sub(settled.position, position)) < 1e-6 ? settled.pivot : target()
  }

  /** Where the editor's eye is drawn on the page: the whole canvas, or its pane of the quad. */
  const box = (): { left: number; top: number; width: number; height: number } => {
    const bounds = canvas.getBoundingClientRect()
    const area = host.area()
    return area
      ? {
          left: bounds.left + area.x,
          top: bounds.top + area.y,
          width: area.width,
          height: area.height,
        }
      : { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }
  }
  /** Whether a pointer is over the editor's eye, not over another view of the canvas. */
  const inView = (event: MouseEvent): boolean => {
    const { left, top, width, height } = box()
    return inRect({ x: 0, y: 0, width, height }, event.clientX - left, event.clientY - top)
  }
  const width = (): number => box().width || 1
  const height = (): number => box().height || 1
  /** A game running, or the first pane of the quad layout looking through a side, whose own
   *  gestures then drive it (`paneNavigation.ts`): either way the editor's eye is not on screen. */
  const playing = (): boolean =>
    useEditorStore.getState().play === 'playing' || world.camera !== camera

  /** The world ray through a canvas point, from the camera's own optics. */
  const rayAt = (x: number, y: number): { origin: V3; direction: V3 } => {
    const now = pose()
    const half = Math.tan((camera.fov * Math.PI) / 360)
    const aspect = width() / height()
    const ndcX = (x / width()) * 2 - 1
    const ndcY = 1 - (y / height()) * 2
    const local = { x: ndcX * half * aspect, y: ndcY * half, z: -1 }
    return { origin: now.position, direction: normalize(rotate(local, now.quaternion)) }
  }

  /** Where a ray meets the ground, within `reach`. */
  const groundAt = (ray: { origin: V3; direction: V3 }, reach: number): V3 | null => {
    const t = groundDistance(ray)
    return t !== null && t <= reach ? add(ray.origin, scale(ray.direction, t)) : null
  }

  /** The point a world position lands on, in device coordinates, z 0 in front, 2 behind. */
  const projected = (point: V3): V3 => {
    const now = pose()
    const inverse = {
      ...now.quaternion,
      x: -now.quaternion.x,
      y: -now.quaternion.y,
      z: -now.quaternion.z,
    }
    const local = rotate(sub(point, now.position), inverse)
    if (local.z >= 0) return { x: 0, y: 0, z: 2 }
    const half = Math.tan((camera.fov * Math.PI) / 360)
    const aspect = width() / height()
    return { x: local.x / -local.z / (half * aspect), y: local.y / -local.z / half, z: 0 }
  }

  const selectionCentre = (): V3 | null => {
    const box = engine.math.box3()
    for (const id of host.selection()) {
      const object = host.objectOf(id)
      if (object) box.union(engine.math.box3().setFromObject(object))
    }
    if (box.isEmpty()) return null
    const { x, y, z } = box.getCenter()
    const centre = { x, y, z }
    // Off screen it must not: selecting something distant then orbiting would yank the view.
    return onScreen(projected(centre)) ? centre : null
  }

  /** What the pointer's ray meets, an object first: the engine answers a frame or so later. */
  const metUnder = async (x: number, y: number): Promise<V3 | null> => {
    try {
      const hit = await world.raycast({ x, y }, { objects: [host.root] })
      return hit ? { x: hit.point.x, y: hit.point.y, z: hit.point.z } : null
    } catch {
      // A canvas with no size yet answers nothing worth turning around.
      return null
    }
  }

  // —— Gestures ——————————————————————————————————————————————————————————————————————

  const decidePivot = (current: Drag): void => {
    const { orbitAroundSelection, orbitUnderCursor } = useBindings.getState()
    const reach = length(sub(target(), pose().position)) || DEFAULT_REACH
    const ground = (): V3 | null =>
      groundAt(rayAt(current.pressedAt.x, current.pressedAt.y), reach * 4)
    const fromSelection = orbitAroundSelection ? selectionCentre() : null
    current.pivot = pivotFor(
      { selection: () => fromSelection, underCursor: ground, settled: settledPivot() },
      { aroundSelection: orbitAroundSelection, underCursor: orbitUnderCursor },
    )
    // The ground is the floor the cascade stood on while the ray query flies: what it meets,
    // when it lands, is a better point — and swapping the pivot of a rigid turn never jumps.
    current.provisional = orbitUnderCursor && !fromSelection
    if (!current.provisional) return
    void metUnder(current.pressedAt.x, current.pressedAt.y).then(point => {
      if (point && drag === current && current.provisional) current.pivot = point
    })
  }

  const applyGesture = (kind: Gesture, deltaX: number, deltaY: number, pivot: V3 | null): void => {
    const now = pose()
    if (kind === 'orbit')
      return write(orbitAround(now, pivot ?? target(), deltaX, deltaY, height()))
    if (kind === 'pan') {
      const moved = panBy(now, target(), deltaX, deltaY, height(), camera.fov)
      write({ position: moved.position, quaternion: now.quaternion })
      return setTarget(moved.pivot)
    }
    if (kind === 'walk') {
      const walked = walkBy(now, target(), deltaX, deltaY, flySpeedNow())
      write(walked.pose)
      return setTarget(walked.pivot)
    }
    // The chord dolly: along the line of sight, towards what the view looks at.
    const gaze = gazeOf(now.quaternion)
    const move = dollyTo(now.position, gaze, target(), dragNotchesOf(deltaX, deltaY))
    write({ position: move.position, quaternion: now.quaternion })
    setTarget(gazeTargetOf(move.position, gaze, move.pivot ?? target()))
  }

  const startDrag = (kind: Gesture, event: PointerEvent): void => {
    const bounds = box()
    drag = {
      kind,
      pointerId: event.pointerId,
      button: event.button,
      x: event.clientX,
      y: event.clientY,
      pressedAt: { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
      pivot: null,
      provisional: false,
      moved: false,
    }
    // Asked at the press so the answer is likelier there at the first move.
    if (kind === 'orbit' && useBindings.getState().orbitUnderCursor) decidePivot(drag)
  }

  const dragBy = (event: PointerEvent): void => {
    const current = drag
    if (!current || event.pointerId !== current.pointerId) return
    // `buttons` is the reading that cannot lie: a release swallowed elsewhere ends it here.
    if ((event.buttons & maskOf(current.button)) === 0) return endDrag()
    const deltaX = event.clientX - current.x
    const deltaY = event.clientY - current.y
    // A walk waits for the pointer to leave a click's reach: a hand that shakes on a click still
    // selects. The first step then covers the whole way from the press.
    if (current.kind === 'walk' && !current.moved && withinClick(deltaX, deltaY)) return
    current.x = event.clientX
    current.y = event.clientY
    if (deltaX === 0 && deltaY === 0) return
    current.moved = true
    if (current.kind === 'orbit' && !current.pivot) decidePivot(current)
    applyGesture(current.kind, deltaX, deltaY, current.pivot)
  }

  const endDrag = (): void => {
    const ended = drag
    drag = null
    if (!ended?.moved) return
    settle(ended.kind === 'orbit' && ended.pivot ? ended.pivot : target())
  }

  // —— Flight ————————————————————————————————————————————————————————————————————————

  /** Whether the camera owns the movement keys: a button held, the mode armed, or always. */
  const flying = (): boolean => currentScheme().fly === 'always' || flight !== null || navigating
  /** Whether a GESTURE holds them: only then are the arrows the camera's too. */
  const flightHeld = (): boolean => flight !== null || navigating

  const startFlight = (event: PointerEvent): void => {
    flight = {
      pointerId: event.pointerId,
      button: event.button,
      x: event.clientX,
      y: event.clientY,
      look: anglesFromDirection(gazeOf(pose().quaternion), LEVEL),
    }
  }

  const endFlight = (button: number, buttons: number): void => {
    if (!flight || (flight.button !== button && buttons !== 0)) return
    const turned = flight.button === 2
    flight = null
    // Not while the letters are the camera's anyway: a still-held key would stop for nothing.
    if (!navigating && currentScheme().fly !== 'always') held.clear()
    // The head turned: what the view looks at is ahead of it again.
    if (turned) settle(target())
  }

  const lookBy = (deltaX: number, deltaY: number, from: SphericalAngles): SphericalAngles => {
    const next = turnBy(from, -deltaX, -deltaY)
    write({ position: pose().position, quaternion: lookRotation(directionFromAngles(next)) })
    return next
  }

  const tick = (now: number): void => {
    frame = 0
    if (!flying() || held.size === 0) return
    const seconds = Math.min(Math.max(now - lastTick, 0) / 1000, 0.1)
    lastTick = now
    const { boostFactor } = useBindings.getState()
    const speed = flySpeedNow() * (held.has('boost') ? boostFactor : 1)
    const current = pose()
    const step = flightStep(held, current.quaternion, seconds, speed)
    if (length(step) > 0) {
      write({ position: add(current.position, step), quaternion: current.quaternion })
      setTarget(add(target(), step))
    }
    frame = requestAnimationFrame(tick)
  }
  const fly = (): void => {
    if (frame) return
    // The clock starts now, or the first step spans everything since the last flight.
    lastTick = performance.now()
    frame = requestAnimationFrame(tick)
  }

  /** A modal, a field using the key, a running game: the keyboard is theirs. */
  const keyboardElsewhere = (event: KeyboardEvent): boolean =>
    playing() || takesKey(event) || modalOpen()

  const onFlightKeyDown = (event: KeyboardEvent): void => {
    if (!flying() || keyboardElsewhere(event)) return
    // On the CODE, never the signature: Shift is boost, and would sign every direction `Shift+…`.
    const motion = motionFor(event.code, event)
    if (!motion) return
    // An arrow belongs to the interface unless a GESTURE holds the flight.
    if (event.code.startsWith('Arrow') && !flightHeld()) return
    held.add(motion)
    fly()
    // The flight owns the key: `S` does not reach `scene.scale` while it means "back".
    event.preventDefault()
    event.stopPropagation()
  }

  // Never consumed: the flight may be over when the key comes up.
  const onFlightKeyUp = (event: KeyboardEvent): void => {
    const motion = motionFor(event.code)
    if (motion) held.delete(motion)
  }

  const onBlur = (): void => held.clear()

  // —— Walk mode ——————————————————————————————————————————————————————————————————————

  const onLockChange = (): void => {
    if (document.pointerLockElement === canvas) captured = true
    else navigation.setNavigating(false)
  }
  const onLookMove = (event: PointerEvent): void => {
    if (navigating && captured) look = lookBy(event.movementX, event.movementY, look)
  }

  // —— Pointer ———————————————————————————————————————————————————————————————————————

  const press = (event: PointerEvent): void => {
    const scheme = currentScheme()
    const kind = gestureOf(event, scheme, camera.projection === 'orthographic')
    // The rectangle is the viewport's to draw (`viewport.ts`).
    if (kind && kind !== 'marquee') {
      endDrag()
      startDrag(kind, event)
      try {
        canvas.setPointerCapture(event.pointerId)
      } catch {
        // A pointer already gone: the window's listeners still end the drag.
      }
    }
    // The right button flies with the mouse as the head, unless the scheme spends it on a gesture;
    // the left one only arms the keys, and only where the scheme flies under any button.
    if (event.button === 2 && kind === null) startFlight(event)
    else if (event.button === 0 && scheme.fly === 'anyButton' && !flight) startFlight(event)
  }

  const release = (event: PointerEvent): void => {
    if (drag && event.pointerId === drag.pointerId) {
      // The button that NAMED the gesture ends it, even with another still down.
      if (event.buttons === 0 || event.button === drag.button) endDrag()
    }
    endFlight(event.button, event.buttons)
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (playing() || navigating) return
    // A gesture starts over the editor's eye; a pinch's second finger may land beside it.
    if (event.pointerType === 'touch') {
      if (touches.size > 0 || inView(event)) addFinger(event)
      return
    }
    if (!inView(event)) return
    // The middle button would start the browser's autoscroll.
    if (event.button === 1) event.preventDefault()
    press(event)
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return moveFinger(event)
    // A second button pressed or let go while one is down reports as a MOVE, never a down or up.
    if (event.button >= 0 && event.target === canvas) {
      if ((event.buttons & maskOf(event.button)) !== 0) press(event)
      else release(event)
    }
    if (flight?.button === 2 && event.pointerId === flight.pointerId) {
      if ((event.buttons & maskOf(2)) === 0) return endFlight(2, event.buttons)
      const deltaX = event.clientX - flight.x
      const deltaY = event.clientY - flight.y
      flight.x = event.clientX
      flight.y = event.clientY
      if (deltaX !== 0 || deltaY !== 0) flight.look = lookBy(deltaX, deltaY, flight.look)
    }
    dragBy(event)
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return liftFinger(event)
    release(event)
  }

  const onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return liftFinger(event)
    endDrag()
    endFlight(flight?.button ?? event.button, 0)
  }

  // No menu drawn over the view: the right button belongs to the flight.
  const onContextMenu = (event: Event): void => event.preventDefault()
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button === 1) event.preventDefault()
  }

  // —— Wheel —————————————————————————————————————————————————————————————————————————

  const aimWheel = (event: WheelEvent): WheelAim => {
    const bounds = box()
    const x = event.clientX - bounds.left
    const y = event.clientY - bounds.top
    const ray = rayAt(x, y)
    const reach = length(sub(target(), ray.origin)) || DEFAULT_REACH
    const aim: WheelAim = {
      aim: ray.direction,
      aimed: groundAt(ray, reach) ?? add(ray.origin, scale(ray.direction, reach)),
    }
    // What the pointer meets lands a frame later: the notches after it close in on it.
    void metUnder(x, y).then(point => {
      if (point && wheelAim === aim) aim.aimed = point
    })
    return aim
  }

  const onWheel = (event: WheelEvent): void => {
    // In flight the wheel sets the speed wherever the pointer rests; otherwise it zooms the view
    // under it, the editor's eye only over its own rectangle.
    if (playing() || !(navigating || flight || inView(event))) return
    event.preventDefault()
    const notches = notchesOf(event.deltaY, event.deltaMode)
    // The wheel means speed in the walk mode and under the flying right button.
    if (navigating || flight?.button === 2) {
      navigation.setFlySpeed(speedAfterWheel(flySpeedNow(), notches, FLY_SPEED.min, FLY_SPEED.max))
      return
    }
    const held = wheelAim ?? aimWheel(event)
    wheelAim = held
    const now = pose()
    const move = dollyTo(now.position, held.aim, held.aimed, notches)
    write({ position: move.position, quaternion: now.quaternion })
    // The pivot lands ON what the pointer met; the target stays on the line of sight.
    settle(move.pivot ?? target())
    if (move.crossed) wheelAim = null
    if (wheelSettling !== null) clearTimeout(wheelSettling)
    wheelSettling = setTimeout(() => {
      wheelSettling = null
      wheelAim = null
    }, WHEEL_SETTLES_MS)
  }

  // —— Touch: one finger turns, two pan and dolly ————————————————————————————————————————

  const twoFingers = (): [Point, Point] | null => {
    const [first, second] = touches.values()
    return first && second ? [first, second] : null
  }

  const addFinger = (event: PointerEvent): void => {
    touches.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY })
    const two = twoFingers()
    if (!two) return startDrag('orbit', event)
    endDrag()
    pinch = pinchReading(two)
  }

  const moveFinger = (event: PointerEvent): void => {
    const finger = touches.get(event.pointerId)
    if (!finger) return
    finger.clientX = event.clientX
    finger.clientY = event.clientY
    const two = twoFingers()
    if (!pinch || !two) return dragBy(event)
    const reading = pinchReading(two)
    applyGesture('pan', reading.middleX - pinch.middleX, reading.middleY - pinch.middleY, null)
    applyGesture('dolly', reading.gap - pinch.gap, 0, null)
    pinch = reading
  }

  const liftFinger = (event: PointerEvent): void => {
    touches.delete(event.pointerId)
    if (drag?.pointerId === event.pointerId) endDrag()
    if (!pinch) return
    pinch = null
    settle(target())
    // The finger still down takes the view back, anchored where it IS.
    const [id, at] = touches.entries().next().value ?? []
    if (id === undefined || !at) return
    const two = twoFingers()
    if (two) pinch = pinchReading(two)
    else {
      const bounds = box()
      drag = {
        kind: 'orbit',
        pointerId: id,
        button: 0,
        x: at.clientX,
        y: at.clientY,
        pressedAt: { x: at.clientX - bounds.left, y: at.clientY - bounds.top },
        pivot: null,
        provisional: false,
        moved: false,
      }
    }
  }

  // A touch on the view is a gesture, never a scroll of the page: the engine's controller claimed
  // it, and gives the host's value back once it is gone.
  const touchAction = canvas.style.touchAction
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('mousedown', onMouseDown)
  canvas.addEventListener('contextmenu', onContextMenu)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('pointermove', onLookMove)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerCancel)
  // The flight listens in capture, ahead of the shortcuts, which stay in bubble.
  window.addEventListener('keydown', onFlightKeyDown, true)
  window.addEventListener('keyup', onFlightKeyUp)
  window.addEventListener('blur', onBlur)
  document.addEventListener('pointerlockchange', onLockChange)

  const navigation: Navigation = {
    get navigating() {
      return navigating
    },
    get moves() {
      return moves
    },
    setNavigating(on: boolean) {
      if (on === navigating) return
      if (on) {
        if (playing()) return
        navigating = true
        useEditorStore.setState({ navigating: true })
        look = anglesFromDirection(gazeOf(pose().quaternion), LEVEL)
        // A capture refused — no gesture behind the call — must not leave the mode half open.
        canvas.requestPointerLock()?.catch(() => navigation.setNavigating(false))
        return
      }
      navigating = false
      useEditorStore.setState({ navigating: false })
      if (document.pointerLockElement === canvas) document.exitPointerLock()
      held.clear()
      // Put back ahead of the camera: left where the walk took it from, the next drag would orbit
      // a point off screen.
      if (captured) {
        const now = pose()
        settle(add(now.position, scale(gazeOf(now.quaternion), PIVOT_AHEAD)))
      }
      captured = false
    },
    setFlySpeed(speed: number) {
      useEditorStore.setState({
        flySpeed: Math.min(FLY_SPEED.max, Math.max(FLY_SPEED.min, speed)),
      })
    },
    dispose() {
      navigation.setNavigating(false)
      useEditorStore.setState({ flySpeed: null })
      if (frame) cancelAnimationFrame(frame)
      if (wheelSettling !== null) clearTimeout(wheelSettling)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('mousedown', onMouseDown)
      canvas.removeEventListener('contextmenu', onContextMenu)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('pointermove', onLookMove)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('keydown', onFlightKeyDown, true)
      window.removeEventListener('keyup', onFlightKeyUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('pointerlockchange', onLockChange)
      canvas.style.touchAction = touchAction
      if (current === navigation) current = null
    },
  }
  current = navigation
  return navigation
}
