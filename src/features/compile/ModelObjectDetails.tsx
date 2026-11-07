import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { NumberField } from '@/components/NumberField'
import { ResetButton } from '@/components/ResetButton'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { WindowNote } from '@/components/WindowNote'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  MAIN_GRID,
  defaultLayerOf,
  gridName,
  gridsOf,
  hlodForm,
  layerName,
  layersOf,
  objectSettingsOf,
  sceneFlag,
  type DrawDistance,
  type ObjectPatch,
  streamingOff,
  type Options,
} from './hlodModel'
import { objectKeyOf, type ModelObject } from './sourceObjects'

/** The value of a list's « default » entry: names are never a lone space. */
const DEFAULT = ' '

type ModelObjectDetailsProps = {
  model: string
  node: ModelObject
  effective: Options
}

/**
 * One object's HLOD and streaming settings, as Details shows an actor's: its layer, whether it
 * enters the HLOD or stands there as itself, whether and on which grid it streams, its draw
 * distances. Each change is `compile.setObjectSettings`.
 */
export function ModelObjectDetails({ model, node, effective }: ModelObjectDetailsProps) {
  const { t } = useTranslation()
  if (!node.mesh) return <WindowNote>{t('compile.inspector.group')}</WindowNote>
  const key = objectKeyOf(node)
  const own = objectSettingsOf(effective, key)
  const set = (patch: ObjectPatch) => act('compile.setObjectSettings', { model, ...key, ...patch })
  const hasHlod = hlodForm(effective) !== 'none'
  const fallback = defaultLayerOf(effective)
  const grids = gridsOf(effective).map(gridName)
  const id = 'compile.object'
  // `candidates.rs`: a model that does not stream stops before an object's own flag, and an object
  // not spatially loaded stops before its grid.
  const streams = !streamingOff(effective)
  const spatial = own.spatiallyLoaded ?? true
  const distance: DrawDistance = own.drawDistance || {}
  const setDistance = (end: 'min' | 'max', value: number | null) => {
    const next: DrawDistance = { ...distance }
    if (value === null) delete next[end]
    else next[end] = value
    set({ drawDistance: next.min === undefined && next.max === undefined ? null : next })
  }

  return (
    <>
      {'index' in key && (
        <WindowNote>{t('compile.inspector.byIndex', { index: key.index })}</WindowNote>
      )}
      {hasHlod ? (
        <>
          <SelectField<string>
            label={t('compile.inspector.objectLayer')}
            value={own.hlodLayer ?? DEFAULT}
            options={[
              {
                value: DEFAULT,
                label: fallback
                  ? t('compile.inspector.objectDefaultLayer', { layer: fallback })
                  : t('compile.inspector.objectNoDefaultLayer'),
              },
              ...layersOf(effective).map(layer => ({
                value: layerName(layer),
                label: layerName(layer),
              })),
            ]}
            hint={HINT_LEFT(t('compile.inspector.objectLayerHint'))}
            scId={`${id}.hlodLayer`}
            actions={
              <ResetButton
                onReset={own.hlodLayer === null ? undefined : () => set({ hlodLayer: null })}
              />
            }
            onChange={value => set({ hlodLayer: value === DEFAULT ? null : value })}
          />
          <ToggleField
            label={t('compile.inspector.include')}
            value={own.includeInHlod ?? sceneFlag(effective, 'hlodInclude') ?? true}
            hint={HINT_LEFT(t('compile.inspector.includeHint'))}
            scId={`${id}.includeInHlod`}
            onReset={own.includeInHlod === null ? undefined : () => set({ includeInHlod: null })}
            onChange={value => set({ includeInHlod: value })}
          />
          <ToggleField
            label={t('compile.inspector.keep')}
            value={own.keepAsInstance ?? sceneFlag(effective, 'hlodInstance') ?? false}
            hint={HINT_LEFT(t('compile.inspector.keepHint'))}
            scId={`${id}.keepAsInstance`}
            onReset={own.keepAsInstance === null ? undefined : () => set({ keepAsInstance: null })}
            onChange={value => set({ keepAsInstance: value })}
          />
        </>
      ) : (
        <WindowNote>{t('compile.inspector.noHlodForObject')}</WindowNote>
      )}
      <ToggleField
        label={t('compile.inspector.spatial')}
        value={spatial}
        hint={HINT_LEFT(
          t(streams ? 'compile.inspector.spatialHint' : 'compile.inspector.restoreStreamingFirst'),
        )}
        scId={`${id}.spatiallyLoaded`}
        disabled={!streams}
        onReset={own.spatiallyLoaded === null ? undefined : () => set({ spatiallyLoaded: null })}
        onChange={value => set({ spatiallyLoaded: value })}
      />
      <SelectField<string>
        label={t('compile.inspector.runtimeGrid')}
        value={own.runtimeGrid ?? DEFAULT}
        options={[
          {
            value: DEFAULT,
            label: t('compile.inspector.defaultGridOption', { grid: grids[0] ?? MAIN_GRID }),
          },
          ...grids.slice(1).map(grid => ({ value: grid, label: grid })),
        ]}
        hint={HINT_LEFT(
          t(
            !streams
              ? 'compile.inspector.restoreStreamingFirst'
              : spatial
                ? 'compile.inspector.runtimeGridHint'
                : 'compile.inspector.spatialFirst',
          ),
        )}
        scId={`${id}.runtimeGrid`}
        disabled={!streams || !spatial}
        actions={
          <ResetButton
            onReset={
              own.runtimeGrid === null || !streams || !spatial
                ? undefined
                : () => set({ runtimeGrid: null })
            }
          />
        }
        onChange={value => set({ runtimeGrid: value === DEFAULT ? null : value })}
      />
      <NumberField
        label={t('compile.inspector.drawMin')}
        value={distance.min ?? 0}
        min={0}
        hint={HINT_LEFT(t('compile.inspector.drawMinHint'))}
        scId={`${id}.drawDistance.min`}
        onReset={distance.min === undefined ? undefined : () => setDistance('min', null)}
        onChange={value => setDistance('min', value)}
      />
      <NumberField
        label={t('compile.inspector.drawMax')}
        value={distance.max ?? 0}
        min={0}
        hint={HINT_LEFT(t('compile.inspector.drawMaxHint'))}
        scId={`${id}.drawDistance.max`}
        onReset={distance.max === undefined ? undefined : () => setDistance('max', null)}
        onChange={value => setDistance('max', value)}
      />
      <ToggleField
        label={t('compile.inspector.farField')}
        value={own.farField ?? false}
        hint={HINT_LEFT(t('compile.inspector.farFieldHint'))}
        scId={`${id}.farField`}
        onReset={own.farField === null ? undefined : () => set({ farField: null })}
        onChange={value => set({ farField: value })}
      />
    </>
  )
}
