import type { Engine } from '@/engine/loadEngine'
import type { Object3D } from 'trillion3d'
import { directionFromAngles } from '@shared/domain/angles'
import type { SunSettings } from '@shared/domain/skybox'

type SkySun = {
  /** Where the sky puts its sun, or `null` for a scene lit by no sky. Safe on every apply. */
  apply(sun: SunSettings | null): void
  dispose(): void
}

/**
 * Far enough that a shadow camera hung on it covers the ground, close enough that its position
 * stays a readable number.
 */
const DISTANCE = 50

/**
 * The sun a sky describes, as a light of the scene — ported from AI Desktop Studio's `skySun`. It
 * belongs to no document: a node would be a copy, and would come back after the sky stopped
 * describing one.
 */
export function createSkySun(engine: Engine, scene: Object3D): SkySun {
  const light = engine.light.directional({ color: '#ffffff', intensity: 0, castShadow: false })
  light.visible = false
  scene.add(light)
  /** The hex as the document spells it: a sun drag moves angles only. */
  let painted: string | null = null

  return {
    apply(sun) {
      light.visible = sun !== null
      if (!sun) return
      const { x, y, z } = directionFromAngles(sun)
      light.position.set(x * DISTANCE, y * DISTANCE, z * DISTANCE)
      light.intensity = sun.intensity
      if (sun.color !== painted) {
        painted = sun.color
        light.color.set(sun.color)
      }
    },
    dispose() {
      light.destroy()
    },
  }
}
