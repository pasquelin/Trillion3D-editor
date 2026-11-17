// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, shown, waitFor } from '@/testing/library-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import { emptySequence, type SequenceBinding } from '@/model/sequence'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { SequenceSettingsAim } from './SequenceSettingsAim'

/**
 * A sequence camera's aim while the project switches the effects off: what it keeps in focus is
 * its depth of field, the effects', not shown — the binding keeps it —; what it looks at and the
 * binding it follows stay. The engine's `effects` module is named before the engine lists it.
 */

const PATH = 'Sequences/Intro.seq.json'
const camera: SequenceBinding = { id: 'b-cam', actorId: 'cam', name: 'Cam', tracks: [] }
const hero: SequenceBinding = { id: 'b-hero', actorId: 'hero', name: 'Hero', tracks: [] }
const sequence = { ...emptySequence('custom', null), bindings: [camera, hero] }

/** A project open whose word on the modules is `modules` (none: every module on). */
function project(modules?: Record<string, boolean>): void {
  useProjectStore.setState({ project: parsedProject(modules), fs: memoryFileSystem() })
}

afterEach(() => useProjectStore.setState({ project: null, fs: null }))

describe('a sequence camera’s aim while the effects are switched off', () => {
  it('keeps what it looks at and follows, without what it keeps in focus', async () => {
    project({ effects: false })
    const lens = { ...createActor('camera'), id: 'cam' }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [lens] })
    render(<SequenceSettingsAim path={PATH} sequence={sequence} binding={camera} />)

    await waitFor(() => expect(shown('sequenceEditor.aimLookAt')).toBe(true))
    expect(shown('sequenceEditor.aimFollow')).toBe(true)
    expect(shown('sequenceEditor.aimFocusOn')).toBe(false)
    expect(shown('sequenceEditor.aimFocusOffset')).toBe(false)

    act(() => project(undefined))
    await waitFor(() => expect(shown('sequenceEditor.aimFocusOn')).toBe(true))
  })
})
