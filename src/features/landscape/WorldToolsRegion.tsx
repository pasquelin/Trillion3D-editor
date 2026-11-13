import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ReliefLayer, TerrainEditLayer } from '@/model/world'
import { QuietButton } from './QuietButton'
import { regionHolds, useRegionStore, type PasteGizmo } from './region'
import { SculptSelect, SculptToggle } from './SculptRows'
import { PasteMode, useSculptSettings } from './sculptSettings'
import { sculptTargetOf } from './worldLayers'

/**
 * The Region tool's settings: whether the other brushes follow the region, inverted or not, and
 * the button that clears it.
 */
export function RegionFields() {
  const { t } = useTranslation()
  const held = useRegionStore(state => regionHolds(state.region))
  useRegionStore(state => state.version)
  const following = useSculptSettings(state => state.useRegion)
  // `region.ts`: no region, no reader; `terrainOps.ts`: the inversion is read through following it.
  const noRegion = held ? undefined : t('world.regionEmpty')
  return (
    <>
      <SculptToggle setting="useRegion" waits={noRegion} />
      <SculptToggle
        setting="negativeRegion"
        waits={noRegion ?? (following ? undefined : t('world.needFollowRegion'))}
      />
      <div className="flex justify-end">
        <QuietButton
          hint={t('world.clearRegionHint')}
          why={held ? null : t('world.regionEmpty')}
          onClick={() => act('terrain.clearRegion')}
        >
          {t('world.clearRegion')}
        </QuietButton>
      </div>
    </>
  )
}

/**
 * The Copy / Paste tool on the region: « Copier la région » takes the relief under it into
 * the gizmo, which a click on the terrain drops elsewhere and the viewport's handles move, turn
 * and scale; « Coller » lays it there (`terrain.copyRegion`, `terrain.setPasteGizmo`,
 * `terrain.paste`).
 */
export function WorldToolsCopy({
  terrain,
  edit,
}: {
  terrain: ReliefLayer
  edit: TerrainEditLayer | undefined
}) {
  const { t } = useTranslation()
  const region = useRegionStore(state => state.region)
  const clip = useRegionStore(state => state.clip)
  const gizmo = useRegionStore(state => state.gizmo)
  useRegionStore(state => state.version)
  const ready = region?.terrainId === terrain.id && regionHolds(region)
  const target = sculptTargetOf(terrain, edit)
  const pasteWhy = !clip ? t('world.copiedNone') : !target ? t('world.needSculptEdit') : null
  return (
    <>
      <PropertySection title={t('world.toolSettings')} scId="world.toolSettings">
        <SculptSelect
          setting="pasteMode"
          options={PasteMode.options}
          wordOf={value => `world.flattenMode_${value}`}
        />
        <PropertyLine label={t('world.copied')} root="div" hint={HINT_LEFT(t('world.copiedHint'))}>
          <div className="text-text min-w-0 flex-1 truncate">
            {clip
              ? t('world.copiedValue', { x: clip.width, z: clip.height })
              : t('world.copiedNone')}
          </div>
        </PropertyLine>
        <div className="flex flex-wrap justify-end gap-2">
          <QuietButton
            hint={t('world.copyRegionHint')}
            why={ready ? null : t('world.regionEmpty')}
            onClick={() => act('terrain.copyRegion', { id: terrain.id })}
          >
            {t('world.copyRegion')}
          </QuietButton>
          <QuietButton
            variant="primary"
            hint={t('world.pasteHint')}
            why={pasteWhy}
            onClick={() =>
              act('terrain.paste', { id: terrain.id, ...(target ? { editId: target.id } : {}) })
            }
          >
            {t('world.paste')}
          </QuietButton>
        </div>
      </PropertySection>
      {gizmo ? <GizmoFields gizmo={gizmo} /> : null}
    </>
  )
}

/**
 * One field of the paste gizmo: what it reads, what it writes, and its rest value if it has one.
 * Worded by `label`, explained by `<label>Hint`.
 */
type GizmoRow = {
  label: string
  value: (gizmo: PasteGizmo) => number
  patch: (gizmo: PasteGizmo, value: number) => Record<string, unknown>
  rest?: number
  step: number
}

export const GIZMO_ROWS: readonly GizmoRow[] = [
  {
    label: 'world.gizmoX',
    value: gizmo => gizmo.x,
    patch: (_, x) => ({ x }),
    step: 0.1,
  },
  {
    label: 'world.gizmoZ',
    value: gizmo => gizmo.z,
    patch: (_, z) => ({ z }),
    step: 0.1,
  },
  {
    label: 'world.gizmoY',
    value: gizmo => gizmo.y,
    patch: (_, y) => ({ y }),
    step: 0.1,
  },
  {
    label: 'world.gizmoRotation',
    value: gizmo => gizmo.yaw,
    patch: (_, rotation) => ({ rotation }),
    rest: 0,
    step: 1,
  },
  {
    label: 'world.gizmoScaleX',
    value: gizmo => gizmo.scale.x,
    patch: (gizmo, x) => ({ scale: { ...gizmo.scale, x } }),
    rest: 1,
    step: 0.05,
  },
  {
    label: 'world.gizmoScaleZ',
    value: gizmo => gizmo.scale.z,
    patch: (gizmo, z) => ({ scale: { ...gizmo.scale, z } }),
    rest: 1,
    step: 0.05,
  },
  {
    label: 'world.gizmoHeightScale',
    value: gizmo => gizmo.heightScale,
    patch: (_, heightScale) => ({ heightScale }),
    rest: 1,
    step: 0.05,
  },
]

/** The paste gizmo's place, turn and stretch, as its handles in the viewport set them. */
function GizmoFields({ gizmo }: { gizmo: PasteGizmo }) {
  const { t } = useTranslation()
  const set = (patch: Record<string, unknown>) => act('terrain.setPasteGizmo', patch)
  return (
    <PropertySection title={t('world.gizmoSection')} scId="world.gizmoSection">
      {GIZMO_ROWS.map(row => {
        const rest = row.rest
        return (
          <NumberField
            key={row.label}
            label={t(row.label)}
            hint={HINT_LEFT(t(`${row.label}Hint`))}
            value={Number(row.value(gizmo).toFixed(3))}
            step={row.step}
            onChange={value => set(row.patch(gizmo, value))}
            {...(rest !== undefined ? { onReset: () => set(row.patch(gizmo, rest)) } : {})}
            scId={row.label}
          />
        )
      })}
    </PropertySection>
  )
}
