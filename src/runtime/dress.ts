import type { Geometry, Material, Mesh, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'

/**
 * A new geometry or material put on a mesh without the mesh vanishing meanwhile. The engine seats
 * a mesh that wears something new in another batch, drawn only once that batch has joined the
 * session: measured in the editor's world, the mesh is gone for three frames, ten when a pipeline
 * compiles. So a hidden twin wears the new look first, and the mesh takes it once the world says
 * it reflects the twin (`Readiness`, the editor's `world.awaitPages`). The twin leaves in the same
 * task: the mesh takes its row, where a twin kept made the batch grow and the mesh vanish again.
 */

/** Settles once the world draws every change made so far. */
export type Readiness = () => Promise<void>

export type Look = { geometry?: Geometry; material?: Material }

/** Past this wait for the world, the new look is put on all the same. */
const MOST_WAIT_MS = 3000

/** The look asked while another one is on its way, by mesh: the newest wins, put on next. */
const queued = new Map<Mesh, { look: Look; landed: (() => void)[] }>()
const dressing = new Set<Mesh>()

function topOf(object: Object3D): Object3D {
  let top = object
  while (top.parent) top = top.parent
  return top
}

function putOn(mesh: Mesh, look: Look) {
  if (look.geometry) mesh.geometry = look.geometry
  if (look.material) mesh.material = look.material
}

/** Settles once the world draws what was put in it so far, or after a while all the same. */
export async function drawable(ready: Readiness): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<void>(resolve => (timer = setTimeout(resolve, MOST_WAIT_MS)))
  // A world that fails to answer still lets the look on, as a game would put it on.
  await Promise.race([ready().catch(() => {}), late])
  clearTimeout(timer)
}

/**
 * Puts `look` on `mesh` once the world can draw it, its current look drawn until then; at once
 * without `ready` (a game builds before it draws) or out of a scene. `landed` hears it put on.
 */
export function dressMesh(
  engine: Engine,
  mesh: Mesh,
  look: Look,
  ready?: Readiness,
  landed?: () => void,
): void {
  const top = topOf(mesh)
  if (!ready || !('isScene' in top)) {
    putOn(mesh, look)
    landed?.()
    return
  }
  const held = queued.get(mesh)
  // A geometry overtaken before it was put on is no one's: a scrub builds one per move.
  const overtaken = held?.look.geometry
  if (overtaken && look.geometry && overtaken !== look.geometry) overtaken.dispose()
  queued.set(mesh, {
    look: { ...held?.look, ...look },
    landed: [...(held?.landed ?? []), ...(landed ? [landed] : [])],
  })
  if (!dressing.has(mesh)) void dressInTurn(engine, mesh, ready)
}

/** One look at a time per mesh: each waits for the world, the newest asked meanwhile next. */
async function dressInTurn(engine: Engine, mesh: Mesh, ready: Readiness) {
  dressing.add(mesh)
  try {
    for (let next = queued.get(mesh); next; next = queued.get(mesh)) {
      queued.delete(mesh)
      const twin = engine.object.mesh(
        next.look.geometry ?? mesh.geometry,
        next.look.material ?? mesh.material,
      )
      twin.visible = false
      topOf(mesh).add(twin)
      await drawable(ready)
      twin.removeFromParent()
      putOn(mesh, next.look)
      for (const landed of next.landed) landed()
    }
  } finally {
    dressing.delete(mesh)
  }
}
