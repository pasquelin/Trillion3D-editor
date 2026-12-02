// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@/testing/library-fixtures'
import i18n from 'i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { loadEngineSchema, type EngineSchema } from '@/engine/engineSchema'
import type { QualityState } from '@/engine/engineSettings'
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
