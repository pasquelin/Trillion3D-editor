import type { Object3D } from 'trillion3d'
import type { Engine } from './loadEngine'
import { asMarker, solid } from './markerPaint'

/** Metres. A flag about knee high: seen across a level, never mistaken for the avatar standing on it. */
const POLE = { radius: 0.02, height: 0.9 }
const BASE = { radius: 0.24, height: 0.05 }
/** The pennant's circumradius: its point this far ahead of its centre, its edge half as far back. */
const PENNANT = { radius: 0.18, depth: 0.02 }

/** The start's blue, its row's in the Outliner; the pole a light frame, as a lamp's is neutral. */
const BLUE = { fill: '#346ef2', edge: '#1d3f8f' }
const FRAME = { fill: '#dfe6f3', edge: '#5a6478' }

/**
 * A Player Start as the view draws it: a flag on a round base, the mark a game begins at, with an
 * arrow on the ground the way the avatar will face (−Z). An icon of its own, as a camera and a lamp
 * have theirs: the start is a mark, the body that plays there is the avatar's.
 */
export function playerStartBody(engine: Engine): Object3D {
  const g = engine.geometry
  // No marker itself: it is the actor's own object, and what hides a marker hides all under it.
  const body = engine.object.group()

  const base = solid(
    engine,
    g.cylinder(BASE.radius, BASE.radius, BASE.height, 24),
    BLUE.fill,
    BLUE.edge,
  )
  base.position.y = BASE.height / 2

  const pole = solid(
    engine,
    g.cylinder(POLE.radius, POLE.radius, POLE.height, 8),
    FRAME.fill,
    FRAME.edge,
  )
  pole.position.y = BASE.height + POLE.height / 2

  // A three-sided cylinder is a triangular prism: stood on its side its faces are the pennant,
  // then turned so one edge runs up the pole and its point flies off it.
  const cloth = solid(
    engine,
    g.cylinder(PENNANT.radius, PENNANT.radius, PENNANT.depth, 3),
    BLUE.fill,
    BLUE.edge,
  )
  cloth.rotation.x = Math.PI / 2
  const pennant = engine.object.group()
  pennant.rotation.z = Math.PI / 2
  pennant.add(cloth)
  const half = PENNANT.radius * Math.cos(Math.PI / 6)
  pennant.position.set(POLE.radius + PENNANT.radius / 2, BASE.height + POLE.height - half, 0)

  const facing = engine.helper.arrow(
    engine.math.vector3(0, 0, -1),
    engine.math.vector3(0, BASE.height, 0),
    0.8,
    BLUE.fill,
  )

  for (const part of [base, pole, pennant, facing]) asMarker(part)
  body.add(base, pole, pennant, facing)
  return body
}
