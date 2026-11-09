import { all, editor, lineIs, lineOn, not } from '../conditions'
import type { Gate } from '../gate'

/** The window's own lines (`registry.ts`), which no family holds. */

const reason = (name: string): string => `settings.gates.${name}`

/** What no limit reads as in its list (`registry.ts`: `NO_LIMIT`). */
const NO_LIMIT = 0

export const WINDOW_GATES: readonly Gate[] = [
  // `src/features/quality/QualityDebugSection.tsx`: only the Statistics panel reads it.
  {
    source: 'line',
    fields: ['debug.profiling'],
    when: lineOn('debug.stats'),
    reason: reason('profiling'),
  },
  // `src/engine/viewport.ts`: `surfaceSnap.on && gizmoMode === 'translate'`, then both read in the pose.
  {
    source: 'line',
    fields: ['three.snapSurfaceAlign', 'three.snapSurfaceOffset'],
    when: editor('surfaceSnapArmed'),
    reason: reason('surfaceSnap'),
  },
  // `src/stores/bindings.ts`: `flySpeedNow`, the session's speed before the setting.
  {
    source: 'line',
    fields: ['three.flySpeed'],
    when: not(editor('sessionFlySpeed')),
    reason: reason('sessionFlySpeed'),
  },
  // `src/engine/navigation.ts`: `orbitUnderCursor && !fromSelection`.
  {
    source: 'line',
    fields: ['three.orbitUnderCursor'],
    when: not(all(lineOn('three.orbitAroundSelection'), editor('hasSelection'))),
    reason: reason('orbitAroundSelection'),
  },
  // `src/runtime/audio/soundWorld.ts`: `if (maxCount === null) return null`.
  ...(['music', 'sfx', 'voice'] as const).map((group): Gate => ({
    source: 'line',
    fields: [`audio.${group}.rule`],
    when: not(lineIs(`audio.${group}.maxCount`, { equals: NO_LIMIT })),
    reason: reason('soundLimit'),
  })),
  // `src/stores/bindings.ts`: `schemeFor(preset, custom)` reads the custom gestures only under `custom`.
  {
    source: 'line',
    fields: [
      'three.navigationCustomOrbit',
      'three.navigationCustomPan',
      'three.navigationCustomDolly',
      'three.navigationCustomLeftDrag',
      'three.navigationCustomFly',
    ],
    when: lineIs('three.navigationPreset', { equals: 'custom' }),
    reason: reason('navigationCustom'),
  },
  // `schemeFor`: an orbit on the plain left button leaves the left drag nothing to choose.
  {
    source: 'line',
    fields: ['three.navigationCustomLeftDrag'],
    when: not(lineIs('three.navigationCustomOrbit', { equals: 'left' })),
    reason: reason('navigationLeftOrbit'),
  },
]
