import { useEffect } from 'react'
import type { Mesh } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { accentInk } from '@/engine/viewAids'
import { useEditedViewport } from '@/hooks/useEditedViewport'
import type { Viewport } from '@/engine/viewport'
import { cachedToken } from '@/engines/core/palette'
import { boneLinksOf } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { documentIn, levelDocumentState, modelDocumentKey, useLevelStore } from '@/stores/level'

/**
 * A model's skeleton drawn over it in its tab, as AI Desktop Studio draws one (`boneShapes.ts`,
 * `boneJoints.ts`) and every 3D editor does: each bone a solid octahedron, wide near its head and
 * tapering to its tail — a line says where a bone runs, not which way it faces —, a dot at each
 * joint, the bone picked in the accent. Drawn as the world's guides in the foreground, so the mesh
 * around the bones hides none of them; placed again before each image a bone moved in.
 */

/** How far along a bone its widest ring sits, and how wide that ring is, as shares of its length. */
const WAIST_ALONG = 0.12
const WAIST_WIDE = 0.1
/** No bone thinner than this share of the skeleton's median bone: a collar bone stays visible. */
const WAIST_FLOOR = 0.05
/** A bone with no child is a stub along its parent's direction, this share of its parent's length:
 *  an invented length that runs past the mesh would draw bone where there is none. */
const LEAF = 0.12
/** A joint's dot, in CSS pixels. */
const JOINT = 6
const Z = { x: 0, y: 0, z: 1 }

/** The bones' ink at rest: the theme's mesh grey. */
const boneInk = (): string => cachedToken('--color-mesh') || '#868a91'

/** A bone of length one along +z, its square waist ring of radius one: scaled and placed per bone.
 *  Eight triangles, head to ring and ring to tail. */
function unitBone(engine: Engine, colour: string): Mesh {
  const ring = [
    [1, 0, WAIST_ALONG],
    [0, 1, WAIST_ALONG],
    [-1, 0, WAIST_ALONG],
    [0, -1, WAIST_ALONG],
  ]
  const [head, tail] = [
    [0, 0, 0],
    [0, 0, 1],
  ]
  const corners = ring.flatMap((one, corner) => {
    const next = ring[(corner + 1) % ring.length] ?? one
    return [head, one, next, tail, next, one]
  })
  const geometry = engine.geometry.createBuffer({
    position: new engine.BufferAttribute(new Float32Array(corners.flat()), 3),
  })
  return engine.object.mesh(geometry, engine.material.meshBasic({ color: colour }))
}

/** The skeleton of `level` drawn on `viewport`; answers what paints the picked bones in the
 *  accent, and what takes it all away. */
function drawSkeleton(viewport: Viewport, level: Level) {
  const { engine, world } = viewport
  const links = boneLinksOf(level)
  const bones = [...new Set(links.map(({ bone }) => bone))]
  const rank = new Map(bones.map((bone, index) => [bone.id, index]))
  const parents = bones.map(bone => rank.get(bone.parentId ?? ''))
  const joints = bones.map(bone => viewport.objectOf(bone.id))
  const ends = links.map(({ bone, child }) => ({
    bone: rank.get(bone.id) ?? 0,
    child: child ? (rank.get(child.id) ?? 0) : null,
  }))
  const units = [boneInk(), accentInk()].map(ink => unitBone(engine, ink))
  // Both inks laid on each stretch, one shown: a pick repaints by showing the other.
  const solids = links.map(() =>
    units.map(unit => world.guides.add(unit, { faces: true, foreground: true })),
  )
  const at = new Float32Array(bones.length * 3)
  const seen = new Float32Array(at.length).fill(Number.NaN)
  const dots = world.guides.points({
    positions: at,
    color: boneInk(),
    size: JOINT,
    foreground: true,
  })
  const [head, tail, axis, scale] = [0, 0, 0, 0].map(() => engine.math.vector3())
  const turn = engine.math.quaternion()
  const matrix = engine.math.matrix4()
  let picked: ReadonlySet<string> = new Set()
  const point = (index: number, into: typeof head) =>
    into.set(at[index * 3], at[index * 3 + 1], at[index * 3 + 2])

  /** Which bones are drawn — their eye open and their parents', in an isolation —, as last read. */
  let shown = joints.map(() => false)
  /** Where each joint stands in the world now, and which are drawn; true when one moved, or was
   *  shown or hidden, since the last read. */
  const read = (): boolean => {
    const now = joints.map(joint => joint !== null && viewport.drawnInView(joint))
    const turned = now.some((one, index) => one !== shown[index])
    shown = now
    joints.forEach((joint, index) => {
      if (!joint) return
      joint.getWorldPosition(head)
      at[index * 3] = head.x
      at[index * 3 + 1] = head.y
      at[index * 3 + 2] = head.z
    })
    if (!turned && at.every((value, index) => value === seen[index])) return false
    seen.set(at)
    return true
  }

  /** Each solid laid from its bone's head to its child's, or to its stub. */
  const place = (floor: number) => {
    ends.forEach(({ bone, child }, index) => {
      point(bone, head)
      const parent = parents[bone]
      if (child !== null) point(child, tail)
      else if (parent === undefined) tail.set(0, LEAF, 0).add(head)
      else tail.subVectors(head, point(parent, axis)).multiplyScalar(LEAF).add(head)
      axis.subVectors(tail, head)
      const length = axis.length()
      const [restSolid, chosenSolid] = solids[index]
      const isPicked = picked.has(links[index].bone.id)
      const drawn = length > 0 && shown[bone]
      restSolid.setVisible(drawn && !isPicked)
      chosenSolid.setVisible(drawn && isPicked)
      if (!drawn) return
      // A stub is as wide as the bone it ends.
      const waist = Math.max((child === null ? length / LEAF : length) * WAIST_WIDE, floor)
      turn.setFromUnitVectors(Z, axis.divideScalar(length))
      // Only the ink shown is placed: a pick places them all again.
      ;(isPicked ? chosenSolid : restSolid).setTransform(
        matrix.compose(head, turn, scale.set(waist, waist, length)),
      )
    })
    // Only the joints drawn: a hidden bone leaves no dot behind.
    dots.setPositions(at.filter((_, value) => shown[Math.floor(value / 3)]))
  }

  read()
  // The typical bone at rest, stubs left out: they are invented, not measured.
  const lengths = ends
    .flatMap(({ bone, child }) =>
      child === null ? [] : [point(bone, head).distanceTo(point(child, tail))],
    )
    .sort((one, two) => one - two)
  const floor = (lengths[Math.floor(lengths.length / 2)] ?? 0) * WAIST_FLOOR
  place(floor)
  // Before the image, so it shows where the bones stand in it; a guide placed asks for an image,
  // so only a bone that moved places them again, or the view would never rest.
  const stop = world.beforeFrame(() => {
    if (read()) place(floor)
  })
  return {
    /** Painted again with `ids` picked. */
    refresh(ids: ReadonlySet<string>) {
      picked = ids
      place(floor)
    },
    dispose() {
      stop()
      for (const solid of solids.flat()) solid.remove()
      dots.remove()
      for (const unit of units) {
        unit.geometry.dispose()
        const ink = unit.material
        if (!Array.isArray(ink)) ink.dispose()
      }
    },
  }
}

/** The bones of `level`, each with its parent: what changes the solids drawn, not their pose. */
const boneTreeOf = (level: Level | null | undefined): string =>
  level
    ? boneLinksOf(level)
        .map(({ bone }) => `${bone.id}<${bone.parentId ?? ''}`)
        .join(' ')
    : ''

/**
 * The skeleton of the model open as `path` drawn on its tab's view while `shown`; drawn again when
 * a bone comes, goes or changes parent, or the view is made again; the picked bones repainted.
 */
export function useModelSkeleton(path: string, shown: boolean): void {
  const key = modelDocumentKey(path)
  const viewport = useEditedViewport(key)
  const tree = useLevelStore(state => (shown ? boneTreeOf(documentIn(state, key)?.level) : ''))
  useEffect(() => {
    if (!viewport || !tree) return
    let gone = false
    let drawn: ReturnType<typeof drawSkeleton> | null = null
    void viewport.idle().then(() => {
      const held = levelDocumentState(key)
      if (gone || !held?.level) return
      drawn = drawSkeleton(viewport, held.level)
      drawn.refresh(new Set(held.selection))
    })
    // A pick: the solids painted again, nothing drawn anew. An eye shut or opened is the next
    // image's to catch, once the view has hidden the bone.
    const unwatch = useLevelStore.subscribe((state, previous) => {
      const now = documentIn(state, key)?.selection
      if (now !== documentIn(previous, key)?.selection) drawn?.refresh(new Set(now))
    })
    return () => {
      gone = true
      unwatch()
      drawn?.dispose()
    }
  }, [key, viewport, tree])
}
