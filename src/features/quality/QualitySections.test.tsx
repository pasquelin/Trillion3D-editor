// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import {
  act,
  cleanup,
  fireEvent,
  lineOf,
  render,
  renderHook,
  screen,
  within,
} from '@/testing/library-fixtures'
import i18n from 'i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ActionResult } from '@/core/actions/registry'
import { loadEngineSchema, type EngineSchema } from '@/engine/engineSchema'
import type { QualityState } from '@/engine/engineSettings'
import { MIN_RESOLUTION_PERCENT, nextQuality, type QualityChange } from '@/features/engine/quality'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { useSceneRefusal } from '@/features/sequenceEditor/workingScene'
import { documentId, useFrontDocument } from '@/features/shell/documents'
// The editor's own instance, whose words the panel says: `i18next`'s default one holds none.
import { i18n as editorWords } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { useEditorStore } from '@/stores/editor'
import { closeLevel, openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { QualityDebugSection } from './QualityDebugSection'
import { QualityPresetSection } from './QualityPresetSection'
import { QualityResolutionSection } from './QualityResolutionSection'
import type { QualitySection } from './qualitySection'
import type { QualityLevels } from './useLiveQuality'

/** The engine's own table of the modes (`RESOLUTION_MODES`), the part this section reads. */
// `as`: the rest of the levels (every group's settings) is read by another section.
const MODES = {
  resolution: { native: 1, sharp: 2 / 3, mixed: 1 / 1.7, fast: 0.5, turbo: 1 / 3 },
} as unknown as QualityLevels

let schema: EngineSchema

const sectionOf = (
  quality: QualitySection['quality'],
  levels: QualityLevels | null,
): QualitySection => ({
  schema,
  quality,
  live: null,
  levels,
  words: { t: i18n.t, language: 'fr' },
  set: () => undefined,
})

/** The choices of the Mode row, by their stored value. */
const modes = () =>
  within(screen.getByRole('combobox'))
    .getAllByRole('option')
    .map(option => option.getAttribute('value'))

const modeLabel = (value: string) =>
  within(screen.getByRole('combobox'))
    .getAllByRole('option')
    .find(option => option.getAttribute('value') === value)?.textContent

beforeAll(async () => {
  await serveEngineSchema()
  schema = await loadEngineSchema()
})

afterEach(cleanup)

describe('the resolution modes', () => {
  it('offers every mode, each at the share the engine draws it, the coarsest a third', () => {
    render(<QualityResolutionSection section={sectionOf({}, MODES)} />)

    expect(modes()).toEqual(['standard', 'native', 'sharp', 'mixed', 'fast', 'turbo'])
    expect(modeLabel('turbo')).toMatch(/33/)
  })

  it('shows the engine’s own made dynamic as « Selon la vue », dynamic', () => {
    const auto: QualitySection['quality'] = {
      resolution: { mode: 'native', standard: true, dynamic: true },
    }
    render(<QualityResolutionSection section={sectionOf(auto, MODES)} />)

    expect(screen.getByRole('combobox')).toHaveProperty('value', 'standard')
  })

  it('takes nothing away before the engine has said what each mode draws', () => {
    render(<QualityResolutionSection section={sectionOf({}, null)} />)

    expect(modes()).toContain('turbo')
  })
})

describe('the Mode row tells the share in force', () => {
  /** The section over `quality`, its writes made the way the store makes them, drawn again. */
  function drawn(quality: QualitySection['quality']) {
    let current = quality
    const draw = () => <QualityResolutionSection section={{ ...sectionOf(current, MODES), set }} />
    const set = (change: QualityChange) => {
      current = nextQuality(schema.quality.resolutionShares, current, change)
      view.rerender(draw())
    }
    const view = render(draw())
    return { now: () => current }
  }
  const select = () => screen.getByRole('combobox')
  /** The Mode row's tooltip: the row's own sentence, then the choice in hand's. */
  const modeHint = () =>
    Array.from(document.querySelectorAll('[data-tooltip-content]'))
      .map(tip => tip.getAttribute('data-tooltip-content') ?? '')
      .find(tip => tip.startsWith(editorWords.t('quality.modeHint')))
  /** The Scale row: its slider, its readout and its reset. */
  const scaleRow = () =>
    lineOf(document.querySelector('[data-sc="field:quality.scale"]')) ?? document.body
  const resetName = () => editorWords.t('inspector.reset')
  const resetScale = () => within(scaleRow()).getByRole('button', { name: resetName() })

  it('a mode alone: that mode at its own share, no choice of one’s own', () => {
    drawn({ resolution: { mode: 'fast' } })

    expect(select()).toHaveProperty('value', 'fast')
    expect(modeLabel('fast')).toMatch(/^Performance · 50\s%$/)
    expect(modes()).not.toContain('custom')
  })

  it('a scale of one’s own: « Personnalisée » at that scale, chosen, over its mode', () => {
    drawn({ resolution: { mode: 'native', scale: 0.4 } })

    expect(select()).toHaveProperty('value', 'custom')
    expect(modeLabel('custom')).toMatch(/^Personnalisée · 40\s%$/)
    expect(modeLabel('native')).toMatch(/^Native · 100\s%$/)
    expect(modeHint()).toContain('Échelle')
    expect(modeHint()).toContain('Native')
  })

  it('a mode picked drops the scale, and the choice of one’s own leaves the list', () => {
    const { now } = drawn({ resolution: { mode: 'native', scale: 0.4 } })
    expect(modes()).toContain('custom')

    fireEvent.change(select(), { target: { value: 'fast' } })

    expect(now().resolution).toEqual({ mode: 'fast' })
    expect(select()).toHaveProperty('value', 'fast')
    expect(modes()).not.toContain('custom')
  })

  it('the scale reset gives the mode its own share back', () => {
    const { now } = drawn({ resolution: { mode: 'sharp', scale: 0.4 } })
    expect(select()).toHaveProperty('value', 'custom')

    fireEvent.click(resetScale())

    expect(now().resolution).toEqual({ mode: 'sharp' })
    expect(select()).toHaveProperty('value', 'sharp')
    expect(modes()).not.toContain('custom')
  })

  it('a scale set on the engine’s own leaves it: « Personnalisée » over Native', () => {
    // What the scale row writes on the engine's own, as its release does.
    const scaled = nextQuality(schema.quality.resolutionShares, {}, { resolution: { scale: 0.45 } })
    drawn(scaled)

    expect(scaled.resolution).toEqual({ mode: 'native', scale: 0.45 })
    expect(select()).toHaveProperty('value', 'custom')
    expect(modeLabel('custom')).toMatch(/^Personnalisée · 45\s%$/)
    expect(modeHint()).toContain('Native')
  })

  it('the engine’s own reads no scale: a stray one makes no choice of its own', () => {
    drawn({ resolution: { mode: 'native', standard: true, scale: 0.5 } })

    expect(select()).toHaveProperty('value', 'standard')
    expect(modes()).not.toContain('custom')
    // Nor does the Scale row read it: no scale of one's own to reset, none shown.
    expect(resetScale().getAttribute('aria-disabled')).toBe('true')
    expect(scaleRow().textContent).not.toMatch(/\b50\b/)
  })

  it('« Personnalisée », only telling the state, writes nothing when chosen', () => {
    const written: QualityChange[] = []
    const quality = { resolution: { mode: 'native', scale: 0.4 } }
    render(
      <QualityResolutionSection
        section={{ ...sectionOf(quality, MODES), set: change => void written.push(change) }}
      />,
    )

    fireEvent.change(select(), { target: { value: 'custom' } })

    expect(written).toEqual([])
  })

  it('a scale released on a mode’s share is that mode: no « Personnalisée »', async () => {
    const { now } = drawn({ resolution: { mode: 'native', scale: 0.8 } })
    const slider = within(scaleRow()).getByRole('slider')

    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '33' } })
    await act(() => void window.dispatchEvent(new Event('pointerup')))

    expect(now().resolution).toEqual({ mode: 'turbo' })
    expect(select()).toHaveProperty('value', 'turbo')
    expect(modeLabel('turbo')).toMatch(/^Ultra performance · 33\s%$/)
    expect(modes()).not.toContain('custom')
  })

  it('a file holding a scale on a mode’s share shows that mode', () => {
    drawn({ resolution: { mode: 'native', scale: 1 / 3, dynamic: true } })

    expect(select()).toHaveProperty('value', 'turbo')
    expect(modes()).not.toContain('custom')
    expect(resetScale().getAttribute('aria-disabled')).toBe('true')
  })

  it('« Personnalisée » says the very percent the Scale row shows', () => {
    for (const [scale, percent] of [
      [0.565, 56],
      [0.575, 57],
    ]) {
      drawn({ resolution: { mode: 'native', scale } })

      expect(scaleRow().textContent).toMatch(new RegExp(`\\b${percent}\\b`))
      expect(modeLabel('custom')).toMatch(new RegExp(`^Personnalisée · ${percent}\\s%$`))
      cleanup()
    }
  })
})

describe('the Mode row during a drag of the scale', () => {
  const TAKEN: ActionResult = { ok: true, data: null }
  const select = () => screen.getByRole('combobox')
  const slider = () => within(document.body).getByRole('slider')
  /** The section over `quality`, each write answered by `answer`. */
  function drawn(quality: QualitySection['quality'], answer: ActionResult) {
    const written: QualityChange[] = []
    const set = (change: QualityChange) => {
      written.push(change)
      return Promise.resolve(answer)
    }
    render(<QualityResolutionSection section={{ ...sectionOf(quality, MODES), set }} />)
    return written
  }
  /** Drags the Scale box to `percent`: laid from its least percent to 100 px, one px a percent. */
  const dragTo = (percent: number) => {
    const box = slider().closest<HTMLElement>('[data-slider-box]')
    if (!box) throw new Error('no Scale box')
    box.getBoundingClientRect = () =>
      new DOMRect(MIN_RESOLUTION_PERCENT, 0, 100 - MIN_RESOLUTION_PERCENT, 24)
    fireEvent.pointerDown(box, { pointerId: 1, button: 0, clientX: percent + 10 })
    fireEvent.pointerMove(box, { pointerId: 1, clientX: percent })
  }
  const release = () => act(() => void window.dispatchEvent(new Event('pointerup')))

  it('says the value dragged to, the very one the Scale row shows, over a scale', async () => {
    const written = drawn({ resolution: { mode: 'native', scale: 0.4 } }, TAKEN)

    dragTo(60)

    expect(select()).toHaveProperty('value', 'custom')
    expect(modeLabel('custom')).toMatch(/^Personnalisée · 60\s%$/)
    expect(written).toEqual([])
    await release()
    expect(written).toEqual([{ resolution: { scale: 0.6 } }])
  })

  it('says « Personnalisée » from the first move over a mode', () => {
    drawn({ resolution: { mode: 'native' } }, TAKEN)

    dragTo(70)

    expect(select()).toHaveProperty('value', 'custom')
    expect(modeLabel('custom')).toMatch(/^Personnalisée · 70\s%$/)
  })

  it('says the mode whose share the scale is dragged to, never « Personnalisée »', () => {
    drawn({ resolution: { mode: 'native' } }, TAKEN)

    dragTo(50)

    expect(select()).toHaveProperty('value', 'fast')
    expect(modes()).not.toContain('custom')
  })

  it('goes back with the Scale row when the write is refused', async () => {
    drawn({ resolution: { mode: 'native' } }, { ok: false, error: 'refused' })

    dragTo(70)
    expect(select()).toHaveProperty('value', 'custom')
    await release()

    expect(select()).toHaveProperty('value', 'native')
    expect(modes()).not.toContain('custom')
    expect(slider().getAttribute('aria-valuenow')).toBe('100')
  })
})

describe('what waits on an open scene', () => {
  // `as`: the section only asks whether the viewport answers, and what its benchmark found.
  const LIVE = { hardware: null } as unknown as QualityState
  /** Read once the language stands: the panel's own words with no scene. */
  const noScene = () => editorWords.t('quality.needs.scene')
  const draw = (live: QualityState | null, levelRefused: string | null) =>
    render(
      <QualityPresetSection
        section={{ ...sectionOf({}, null), live }}
        scope="project"
        onScope={() => undefined}
        levelRefused={levelRefused}
      />,
    )
  const measure = () => screen.getByRole('button', { name: 'Mesurer le GPU' })
  const scope = () => document.querySelector('[data-sc="field:quality.scope"]')

  // A native `disabled` takes the pointer away, and the tooltip that says why with it.
  it('greys the measure without a view, and says what to do', () => {
    draw(null, noScene())

    expect(measure().getAttribute('aria-disabled')).toBe('true')
    expect(measure().hasAttribute('disabled')).toBe(false)
    expect(measure().getAttribute('data-tooltip-content')).toContain('Ouvrez d’abord une scène')
    fireEvent.click(measure())
    expect(screen.queryByText('Mesure en cours…')).toBeNull()
  })

  it('frees the measure once a view answers', () => {
    draw(LIVE, null)

    expect(measure().getAttribute('aria-disabled')).toBeNull()
  })

  it('greys the scope with no scene to write into, and says what to do', () => {
    draw(null, noScene())

    expect(scope()?.getAttribute('aria-disabled')).toBe('true')
    expect(scope()?.getAttribute('data-tooltip-content')).toContain('Ouvrez d’abord une scène')
  })

  // The level's writes are held while a Level Sequence's stage is in front: no scene shown.
  it('says why the level is no scope to write into, a stage in front or no scene', () => {
    const film = 'Sequences/Film.seq.json'
    const refusal = () => renderHook(() => useSceneRefusal(noScene())).result.current
    closeLevel()
    expect(refusal()).toBe(noScene())
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    expect(refusal()).toBeNull()

    sequenceDocuments.hold(film, emptySequence('custom', null))
    useFrontDocument.setState({ id: documentId('levelSequence', film) })
    expect(refusal()).toBe(editorWords.t('sequenceEditor.needs.sceneTab'))
    sequenceDocuments.forget(film)
    useFrontDocument.setState({ id: null })
  })

  it('frees the scope once a scene is open', () => {
    draw(LIVE, null)

    expect(scope()?.getAttribute('aria-disabled')).toBeNull()
  })

  // Only `auto` reads the measure kept for this GPU: under a named preset, none read says nothing.
  it('says the GPU was never measured under `auto` only', () => {
    const never = 'Ce GPU n’a pas encore été mesuré.'
    // `as`: as `LIVE`, the preset the engine draws added.
    draw({ preset: 'auto', hardware: null } as unknown as QualityState, null)
    expect(screen.queryByText(never)).not.toBeNull()
    cleanup()

    draw({ preset: 'balanced', hardware: null } as unknown as QualityState, null)
    expect(screen.queryByText(never)).toBeNull()
    expect(measure().getAttribute('aria-disabled')).toBeNull()
  })
})

describe('the diagnostics', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Diagnostic' }))

  beforeEach(() => useEditorStore.setState({ engineStats: false, engineDebug: false }))

  // The stats module's overlay and the profile only it reads: no dead switch while it is off.
  it('is not drawn while the project switches the stats off, and comes back with them', () => {
    useProjectStore.setState({ project: projectOfModules({ stats: false }) })
    const { container } = render(<QualityDebugSection />)

    expect(container.textContent).toBe('')
    act(() => useProjectStore.setState({ project: null }))
    expect(screen.getByRole('button', { name: 'Diagnostic' })).toBeTruthy()
  })

  it('starts folded: what it holds is for someone looking for a cost', () => {
    render(<QualityDebugSection />)

    expect(screen.queryByText('Statistiques')).toBeNull()
    open()
    expect(screen.getByText('Statistiques')).toBeTruthy()
  })

  const profiling = () => document.querySelector('[data-sc="field:quality.profiling"]')
  const greyed = () => profiling()?.getAttribute('aria-disabled') === 'true'

  // Nothing reads the profile but the statistics panel: without it, only the cost would change.
  it('frees the profiling beside the panel that shows it', () => {
    useEditorStore.setState({ engineStats: true })
    render(<QualityDebugSection />)
    open()

    expect(greyed()).toBe(false)
  })

  it('greys it without the panel, and says what to turn on', () => {
    render(<QualityDebugSection />)
    open()

    expect(greyed()).toBe(true)
    const tip = profiling()?.getAttribute('data-tooltip-content')?.replace(/ /g, ' ')
    expect(tip).toContain('Activez d’abord « Statistiques »')
    fireEvent.click(profiling() as HTMLElement)
    expect(useEditorStore.getState().engineDebug).toBe(false)
  })

  it('keeps the profiling left on free, for it to be turned off', () => {
    useEditorStore.setState({ engineStats: false, engineDebug: true })
    render(<QualityDebugSection />)
    open()

    expect(greyed()).toBe(false)
  })
})
