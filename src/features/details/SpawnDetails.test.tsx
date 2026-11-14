// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import type { ActorKind } from '@/model/level'
import { render } from '@/testing/library-fixtures'
import { SpawnDetails } from './SpawnDetails'

describe('Details on an actor a Level Sequence carries', () => {
  // An older file, or levelSequence.set, may carry one: its sections offered the scene's own rows.
  it.each<ActorKind>(['sequencePlayer', 'audioVolume'])(
    'shows none of what only a scene holds: %s',
    kind => {
      render(<SpawnDetails path="Sequences/Film.seq.json" actor={createActor(kind)} />)

      expect(document.querySelector('[data-sc="section:actor"]')).not.toBeNull()
      expect(document.querySelector(`[data-sc="section:${kind}"]`)).toBeNull()
    },
  )
})
