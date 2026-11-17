// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectModules } from '@/engine/openProjectModules'
import type { Viewport } from '@/engine/viewport'
import { createSequencePreview } from '@/features/sequenceEditor/sequencePreview'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { countedContexts } from '@/runtime/audio/fakeAudio.testFixtures'
import { holdPageAudio, wakePageAudio } from '@/runtime/audio/pageContext'
import { worldAudio } from '@/runtime/audio/worldAudio'
import { createSequenceVoices } from '@/runtime/sequenceVoice'
import { useEditorStore } from '@/stores/editor'
import { openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { parsedProject } from '@/testing/project-fixtures'
import { editorAssets } from '@/vfs/projectUrls'
import { holdSoundWhileAudioOff } from './audioOff'
import { attachViewportSounds, viewportSounds } from './viewportSounds'

/**
 * The editor's own worlds under the open project's word on the audio — the viewport's sounds, a
 * sequence's preview, the page's sound itself —: switched off, none makes an audio context nor
 * asks for a sound file, nothing is drawn round a sound, and the page's sound is held silent;
 * switched back on, each sounds again, every world told. Web Audio's contexts are counted as the
 * page makes them, one for all its worlds: each test reads what it made as a difference, and lets
 * go of what it made.
 */

/** A sound file asked for: its URL never comes, so nothing is fetched nor decoded. */
vi.mock('@/vfs/projectUrls', async importOriginal => ({
  ...(await importOriginal<typeof import('@/vfs/projectUrls')>()),
  editorAssets: { url: vi.fn(() => new Promise<string>(() => undefined)), read: async () => null },
}))

/** The voices a preview makes, with what it gave them: their output and their classes. */
vi.mock('@/runtime/sequenceVoice', async importOriginal => ({
  ...(await importOriginal<typeof import('@/runtime/sequenceVoice')>()),
  createSequenceVoices: vi.fn(() => ({ voice: vi.fn(), keepOnly: vi.fn(), stopAll: vi.fn() })),
}))

/** Web Audio's context, counted (`Context`), and every one the page made, in order (`made`). */
const { made, Context: CountedContext } = countedContexts()

/** The open project, its word on the modules `modules`. */
function project(modules?: Record<string, boolean>): void {
  useProjectStore.setState({ project: parsedProject(modules) })
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

const placed = createActor('ambientSound')
const wind: Actor =
  placed.kind === 'ambientSound' ? { ...placed, id: 'wind', sound: 'Audio/Wind.wav' } : placed

/** What a test made, let go of once it is over, whatever it asserted. */
const releases: (() => void)[] = []

beforeEach(() => {
  vi.stubGlobal('AudioContext', CountedContext)
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 1),
  )
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
})
afterEach(() => {
  for (const release of releases.splice(0)) release()
  holdPageAudio(false, 'audioOff')
  holdPageAudio(false)
  useProjectStore.setState({ project: null })
  vi.unstubAllGlobals()
})

describe('the viewport’s sounds while the project switches the audio off', () => {
  it('hears, asks and draws nothing of a sound, and all of it again once on', async () => {
    const before = made.length
    vi.mocked(editorAssets.url).mockClear()
    project({ audio: false })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [wind] })
    selectActors(['wind'])
    useEditorStore.setState({ play: 'editing', realtimeAudio: true })
    const lines = vi.fn(() => ({ remove: vi.fn(), setVisible: vi.fn() }))
    // `as`: the members of a viewport its sounds and the attenuation drawn round them reach.
    const viewport = {
      engine: {},
      world: {
        camera: {},
        scene: {},
        listener: { node: null, paused: false, timeScale: 1, volume: 1, occlusionTraces: 0 },
        clock: { paused: false, timeDilation: 1 },
        guides: { lines },
        invalidate: vi.fn(),
      },
      markers: () => [],
      objectOf: () => ({}),
    } as unknown as Viewport
    releases.push(attachViewportSounds(viewport))
    await settle()

    expect(viewportSounds()).toBeNull()
    expect(lines).not.toHaveBeenCalled()
    expect(editorAssets.url).not.toHaveBeenCalled()
    expect(made).toHaveLength(before)

    // The word changes under the open view: it follows at once.
    project(undefined)
    await settle()

    expect(viewportSounds()).not.toBeNull()
    expect(lines).toHaveBeenCalled()
    expect(editorAssets.url).toHaveBeenCalledWith('Audio/Wind.wav')
    expect(made).toHaveLength(1)
  })
})

describe('a sequence’s preview while the project switches the audio off', () => {
  /** A preview on a view standing in for the editor's, let go of after the test. */
  function preview() {
    // `as`: the members of a viewport a preview reaches as it is made.
    const viewport = {
      engine: { camera: { perspective: () => ({}) } },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        clock: { paused: false, timeDilation: 1, onChange: () => () => undefined },
        listener: { volume: 1, paused: false, timeScale: 1 },
      },
      sight: { camera: {} },
    } as unknown as Viewport
    const shown = createSequencePreview(viewport)
    releases.push(() => shown.dispose())
    return vi.mocked(createSequenceVoices).mock.calls.at(-1)
  }

  it('lends its sounds no output nor class, and both once the audio is back on', () => {
    const before = made.length
    project({ audio: false })
    const lent = preview()
    const out = lent?.[0]
    const bus = lent?.[3]

    expect(out?.()).toBeNull()
    expect(bus?.('music')).toBeNull()
    expect(made).toHaveLength(before)

    project(undefined)

    expect(out?.()).toBe(made[0])
    expect(made).toHaveLength(1)
  })

  // Its voices keep no sound while off, and start again where the clock says once back.
  it('tells its sounds the audio went off and came back', () => {
    releases.push(holdSoundWhileAudioOff())
    project(undefined)
    const told = vi.fn()
    releases.push(preview()?.[5]?.(told) ?? (() => undefined))

    project({ audio: false })
    project(undefined)

    expect(told.mock.calls).toEqual([[false], [true]])
  })
})

describe('the page’s sound while the project switches the audio off', () => {
  // A context made before the switch, with what plays on it: held, a game's pause let go or a
  // gesture starting nothing, and running again once the audio is back.
  it('is held silent, and runs again once the audio is back on', () => {
    project(undefined)
    releases.push(holdSoundWhileAudioOff())
    worldAudio(() => undefined).context()
    const [context] = made
    context?.suspend.mockClear()
    context?.resume.mockClear()

    project({ audio: false })
    holdPageAudio(false)
    wakePageAudio()

    expect(context?.suspend).toHaveBeenCalledTimes(1)
    expect(context?.resume).not.toHaveBeenCalled()

    project(undefined)

    expect(context?.resume).toHaveBeenCalledTimes(1)
  })

  // Who plays hears it from the world it plays in: the viewport's, the preview's, a game's.
  it('tells every world of the open project the audio went off and came back', () => {
    project(undefined)
    releases.push(holdSoundWhileAudioOff())
    const told = vi.fn()
    releases.push(worldAudio(projectModules).onSwitch(told))

    project({ audio: false })
    project({ audio: false, physics: false })
    project(undefined)

    expect(told.mock.calls).toEqual([[false], [true]])
  })
})
