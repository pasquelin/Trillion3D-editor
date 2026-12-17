import type { Object3D } from 'trillion3d'
import type { ActorOf, Level } from '@/model/level'
import { onPaletteChange } from '@/engines/core/palette'
import { isLight } from '@/runtime/actors'
import { applyLightBody, lightBody, type LightDescriptor } from './lightBodies'
import type { Engine } from './loadEngine'
import { markerTokens } from './markerPaint'
import { aimLightMarker, holdMarkerSize } from './markerPose'
import { sameValues } from '@/helpers/objects'

/**
 * The bodies the lamps of the level are found by — ADS's `dressLight`, `syncLight` and
 * `poseMarkers` — hung UNDER each light, as ADS hangs them: they travel with it, a click on one
 * walks up to the light's actor, and the handles are capped to them. The editor's world alone
 * wears them: a game builds its own world, without any (`runtime/session.ts`).
 */
export function createLightMarkers(engine: Engine) {
  /** By actor: the light the body hangs under, the body, and what it was last dressed with. */
  const worn = new Map<string, { light: Object3D; body: Object3D; look: LightDescriptor }>()

  const undress = (id: string) => {
    worn.get(id)?.body.removeFromParent()
    worn.delete(id)
  }

  /** Builds, repaints or only poses the body of each lamp; a lamp gone takes its body along. */
  const dress = (level: Level, objectOf: (id: string) => Object3D | null) => {
    const lamps = level.actors.filter((actor): actor is ActorOf<'light'> => actor.kind === 'light')
    const alive = new Set(lamps.map(actor => actor.id))
    for (const id of [...worn.keys()]) if (!alive.has(id)) undress(id)
    const { fill, edge } = markerTokens()
    for (const actor of lamps) {
      const light = objectOf(actor.id)
      if (!light) continue
      const look = descriptorOf(engine, actor, light)
      const held = worn.get(actor.id)
      // A new kind is a new body. A new light object of the same kind (an edit rebuilt it) takes
      // the body along: a new body would be undrawn for a few frames. The rest repaints.
      if (!held || held.look.kind !== look.kind) {
        undress(actor.id)
        const body = lightBody(engine, look, fill, edge)
        light.add(body)
        worn.set(actor.id, { light, body, look })
      } else {
        if (held.light !== light) {
          light.add(held.body)
          held.light = light
        }
        if (!sameValues(held.look, look)) {
          applyLightBody(engine, held.body, look)
          held.look = look
        }
      }
      const body = worn.get(actor.id)?.body
      if (!body) continue
      holdMarkerSize(engine, body)
      aimLightMarker(engine, body, look)
    }
  }

  // The frame wears two theme tokens: a theme change rebuilds every body in the new ones.
  let last: { level: Level; objectOf: (id: string) => Object3D | null } | null = null
  const offPalette = onPaletteChange(() => {
    if (!last) return
    for (const id of [...worn.keys()]) undress(id)
    dress(last.level, last.objectOf)
  })

  return {
    dress(level: Level, objectOf: (id: string) => Object3D | null) {
      last = { level, objectOf }
      dress(level, objectOf)
    },
    dispose() {
      offPalette()
      for (const id of [...worn.keys()]) undress(id)
    },
  }
}

/**
 * What the body of `actor` reads, its cone and its ground colour taken off the engine's own
 * light, which `build.ts` made with the defaults it gives. The aim is where the lamp's −Z lands,
 * one metre ahead: the editor turns a lamp to aim it, where ADS moves a target.
 */
function descriptorOf(engine: Engine, actor: ActorOf<'light'>, light: Object3D): LightDescriptor {
  const { color } = actor
  const ahead = () => {
    light.updateWorldMatrix(true, false)
    const at = light.localToWorld(engine.math.vector3(0, 0, -1))
    return { x: at.x, y: at.y, z: at.z }
  }
  const lamp = isLight(light) ? light : null
  switch (actor.light) {
    case 'ambient':
      return { kind: 'ambient', color }
    case 'directional':
      return { kind: 'directional', color, target: ahead() }
    case 'hemisphere':
      return {
        kind: 'hemisphere',
        skyColor: color,
        groundColor: lamp ? `#${lamp.groundColor.getHexString()}` : color,
      }
    case 'point':
      return { kind: 'point', color }
    case 'spot':
      return { kind: 'spot', color, angle: lamp?.outerConeAngle ?? Math.PI / 6, target: ahead() }
    case 'rectArea':
      return { kind: 'rectArea', color, target: ahead() }
  }
}
