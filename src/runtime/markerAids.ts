import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { asMarker } from '@/engine/markerPaint'
import type { ActorKind, Level } from '@/model/level'

const CIRCLE_STEPS = 48

/** Three circles of `radius`: lines alone, so a click reaches what they hold. */
export function roundCage(engine: Engine, radius: number, ink: string): Object3D {
  const points: number[] = []
  const at = (step: number): [number, number] => {
    const turn = (step / CIRCLE_STEPS) * Math.PI * 2
    return [Math.cos(turn) * radius, Math.sin(turn) * radius]
  }
  for (let step = 0; step < CIRCLE_STEPS; step++) {
    const [a, b] = at(step)
    const [c, d] = at(step + 1)
    points.push(a, b, 0, c, d, 0, a, 0, b, c, 0, d, 0, a, b, 0, c, d)
  }
  return lineMarker(engine, points, ink)
}

/** A marker of segments, two points of three numbers each. */
export function lineMarker(engine: Engine, points: readonly number[], ink: string): Object3D {
  const geometry = engine.geometry.createBuffer({
    position: new engine.BufferAttribute(new Float32Array(points), 3),
  })
  return asMarker(engine.object.lineSegments(geometry, engine.material.line({ color: ink })))
}

/**
 * Lays by `place` what the actors of `kind` are seen by in a view: the level's, and those a sequence
 * previewed carries (`carried`: the view's stand-ins). Placed before each frame, which a drag of the
 * handles or a sequence's track writes ahead of the level.
 */
export function placedEachFrame(
  kind: ActorKind,
  place: (node: Object3D) => void,
  objectOf: (actorId: string) => Object3D | null,
  carried: () => Iterable<Object3D> = () => [],
) {
  let ids: readonly string[] = []
  return {
    sync(level: Level) {
      ids = level.actors.filter(actor => actor.kind === kind).map(actor => actor.id)
    },
    place() {
      for (const id of ids) {
        const node = objectOf(id)
        if (node) place(node)
      }
      for (const node of carried()) place(node)
    },
  }
}
