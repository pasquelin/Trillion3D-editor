import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { runAction } from '@/core/actions/registry'
import { createLandscapePreview } from '@/engine/landscapePreview'
import { currentViewport, watchViewport } from '@/engine/viewportRegistry'
import { formatDecimal } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  componentLayout,
  DEFAULT_COMPONENTS,
  FLAT_ELEVATION,
  mostComponents,
} from './landscapeComponents'
import { QuietButton } from './QuietButton'
import { ComponentGridFields } from './WorldToolsComponentGrid'
import { setBrush } from './worldLayers'

/** What `terrain.create` makes when it is told nothing: 2 × 2 components of 64 quads, 0 to 10 m. */
const DEFAULTS = {
  grain: DEFAULT_COMPONENTS.grain,
  x: DEFAULT_COMPONENTS.components.x,
  z: DEFAULT_COMPONENTS.components.z,
  quad: DEFAULT_COMPONENTS.quad,
  ...FLAT_ELEVATION,
}

const NEW_GRID = {
  grain: 'world.newComponentSize',
  x: 'world.newComponentsX',
  z: 'world.newComponentsZ',
}

/**
 * Manage › New landscape: the component size, how many components a side and how far apart the
 * samples stand — the size and the resolution follow, read back under them — then the heights,
 * then Create. What is typed lives here until it is created; the level keeps the terrain.
 */
export function WorldToolsCreate() {
  const { t, i18n } = useTranslation()
  const [draft, setDraft] = useState(DEFAULTS)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof DEFAULTS>) => setDraft(current => ({ ...current, ...patch }))
  // Lit only away from the default, as every reset of the studio is.
  const reset = (key: keyof typeof DEFAULTS) =>
    draft[key] === DEFAULTS[key] ? undefined : () => set({ [key]: DEFAULTS[key] })

  const { grain, x, z, quad, min } = draft
  const grid = useMemo(() => ({ grain, components: { x, z }, quad }), [grain, x, z, quad])
  const layout = componentLayout(grid)
  const metres = (value: number) => formatDecimal(value, i18n.language, { digits: 2 })

  // A green grid: what Create will make, on the ground, while it is being typed.
  const world = useSyncExternalStore(watchViewport, () => currentViewport()?.world ?? null)
  const preview = useMemo(() => (world ? createLandscapePreview(world) : null), [world])
  useEffect(() => () => preview?.dispose(), [preview])
  useEffect(() => preview?.show({ ...grid, min }), [preview, grid, min])

  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await runAction('terrain.create', {
        components: grid.components,
        grain: grid.grain,
        quad: grid.quad,
        elevation: { min: draft.min, max: Math.max(draft.max, draft.min + 0.01) },
      })
      // After Create, the new terrain is armed and the Sculpt tool is in hand.
      if (result.ok) setBrush({ tool: 'raise', active: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <PropertySection title={t('world.newLandscape')} scId="world.newLandscape">
      <ComponentGridFields
        grain={grain}
        count={{ x, z }}
        rest={DEFAULTS}
        scId={NEW_GRID}
        onGrain={next => {
          // A smaller count when the larger pieces would pass the heightmap's 2049 samples.
          const fits = mostComponents(next)
          set({ grain: next, x: Math.min(x, fits), z: Math.min(z, fits) })
        }}
        onCount={set}
      />
      <NumberField
        label={t('world.quad')}
        hint={HINT_LEFT(t('world.quadHint'))}
        value={draft.quad}
        min={0.05}
        step={0.25}
        onChange={quad => set({ quad })}
        onReset={reset('quad')}
        scId="world.newQuad"
      />
      <ReadOnlyLine
        label={t('world.layoutResolution')}
        hint={t('world.layoutResolutionHint')}
        value={t('world.layoutResolutionValue', { x: layout.samples.x, z: layout.samples.z })}
      />
      <ReadOnlyLine
        label={t('world.layoutSize')}
        hint={t('world.layoutSizeHint')}
        value={t('world.layoutSizeValue', { x: metres(layout.size.x), z: metres(layout.size.z) })}
      />
      <ReadOnlyLine
        label={t('world.layoutCount')}
        hint={t('world.layoutCountHint')}
        value={t('world.layoutCountValue', { count: layout.count })}
      />
      <NumberField
        label={t('world.elevationMin')}
        hint={HINT_LEFT(t('world.elevationMinHint'))}
        value={draft.min}
        step={0.5}
        onChange={min => set({ min })}
        onReset={reset('min')}
        scId="world.newElevationMin"
      />
      <NumberField
        label={t('world.elevationMax')}
        hint={HINT_LEFT(t('world.elevationMaxHint'))}
        value={draft.max}
        step={0.5}
        onChange={max => set({ max })}
        onReset={reset('max')}
        scId="world.newElevationMax"
      />
      <div className="flex justify-end">
        <QuietButton
          variant="primary"
          hint={t('world.createHint')}
          idle={busy}
          onClick={() => void create()}
        >
          {t('world.create')}
        </QuietButton>
      </div>
    </PropertySection>
  )
}

/** What the settings above make, read back: the overall resolution and the total components. */
function ReadOnlyLine({ label, hint, value }: { label: string; hint: string; value: string }) {
  return (
    <PropertyLine label={label} root="div" hint={HINT_LEFT(hint)}>
      <div className="text-text min-w-0 flex-1 truncate">{value}</div>
    </PropertyLine>
  )
}
