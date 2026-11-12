import type { Object3D } from 'trillion3d'
import type { Actor } from '@/model/level'
import type { TrackProperty } from '@/model/sequence'
import { channelsOfPacked, packedColour } from '@shared/domain/color'
import { snap } from '@shared/numeric'
import { DEG } from '@shared/vec3'
import { lightOf, materialsOf } from './actors'
import { effectAt } from './particles/effects'

/** Four decimals: what a key holds is read back from an object, not carried to the last bit. */
const PRECISION = 0.0001

/**
 * What the object shows now, one number per channel — what « Add key » keys, as a sequencer keys the
 * actor as it stands in the viewport. Without an object (no viewport), the scene file's values.
 */
export function currentValues(property: TrackProperty, actor: Actor, object: Object3D | null) {
  switch (property) {
    case 'transform': {
      if (!object) {
        const { position, rotation, scale } = actor.transform
        return [...position, ...rotation, ...scale]
      }
      const { position: p, rotation: r, scale: s } = object
      return [p.x, p.y, p.z, r.x / DEG, r.y / DEG, r.z / DEG, s.x, s.y, s.z].map(value =>
        snap(value, PRECISION),
      )
    }
    case 'visible':
      return [(object ? object.visible : actor.visible) ? 1 : 0]
    case 'lightIntensity': {
      if (actor.kind !== 'light') return [0]
      const light = object ? lightOf(object) : null
      return [light ? light.intensity : actor.intensity]
    }
    case 'lightColor': {
      if (actor.kind !== 'light') return [1, 1, 1]
      const light = object ? lightOf(object) : null
      const colour = light ? light.color.getHex() : (packedColour(actor.color) ?? 0)
      return channelsOfPacked(colour).map(value => snap(value, PRECISION))
    }
    case 'materialColor': {
      if (actor.kind !== 'mesh') return [1, 1, 1]
      const material = object ? materialsOf(object)[0] : undefined
      const colour = material ? material.color.getHex() : (packedColour(actor.material.color) ?? 0)
      return channelsOfPacked(colour).map(value => snap(value, PRECISION))
    }
    case 'fov':
      return [actor.kind === 'camera' ? actor.fov : 60]
    case 'active': {
      const effect = object ? effectAt(object) : null
      if (effect) return [effect.active ? 1 : 0]
      return [actor.kind === 'particleEffect' && actor.autoActivate === false ? 0 : 1]
    }
  }
}
