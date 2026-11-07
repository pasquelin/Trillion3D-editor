import type { ComponentType, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import { ResetButton } from '@/components/ResetButton'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  MAIN_GRID,
  defaultLayerOf,
  gridName,
  gridsOf,
  hlodForm,
  layerName,
  layersOf,
  sameGrid,
  sceneFlag,
  streamingOff,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from './hlodModel'

/** The value of a list's « default » entry: names are never a lone space. */
const DEFAULT = ' '

type FlagField = 'includeInHlod' | 'keepAsInstance' | 'spatiallyLoaded' | 'farField'
type DrawEnd = 'min' | 'max'

const endOf = (settings: ObjectSettings, end: DrawEnd) =>
  settings.drawDistance ? settings.drawDistance[end] : undefined

type ObjectPartitionFieldsProps = {
  /** The options the next compile gets: what lists the layers and the grids to choose from. */
  effective: Options
  /** What this element sets for itself. */
  own: ObjectSettings
  /** The handle the MCP reaches the fields by. */
  id: string
  /** The note of the surface it stands on. */
  Note: ComponentType<{ children: ReactNode }>
  /** Whether the elements edited together disagree on this reading: « Multiple Values ». */
  differ?: (read: (settings: ObjectSettings) => unknown) => boolean
  set: (patch: ObjectPatch) => void
}

const agreed = () => false

/**
 * One element's HLOD and streaming settings, an object of a model's or a scene actor's: its layer,
 * whether it enters the HLOD or stands there as itself, whether and on which grid it streams, its
 * draw distances.
 */
export function ObjectPartitionFields({
  effective,
  own,
  id,
  Note,
  differ = agreed,
  set,
}: ObjectPartitionFieldsProps) {
  const { t } = useTranslation()
  const hasHlod = hlodForm(effective) !== 'none'
  const fallback = defaultLayerOf(effective)
  const grids = gridsOf(effective).map(gridName)
  // `candidates.rs`: a model that does not stream stops before an object's own flag, and an object
  // not spatially loaded stops before its grid.
  const streams = !streamingOff(effective)
  const spatial = (own.spatiallyLoaded ?? true) || differ(one => one.spatiallyLoaded ?? true)
  const gridOpen = streams && spatial
  // Case does not count in a grid's name, and the first grid is the default entry.
  const otherGrids = grids.slice(1)
  const gridEntry = (one: ObjectSettings) =>
    otherGrids.find(grid => sameGrid(grid, one.runtimeGrid ?? '')) ?? DEFAULT
  // A switch or a choice has no drag to hold: each is an undo step of its own.
  const choose = ownGesture(set)

  // Offered as soon as one of the elements edited together sets it.
  const resetOf = (read: (settings: ObjectSettings) => unknown, patch: ObjectPatch) =>
    (read(own) ?? null) === null && !differ(read) ? undefined : () => choose(patch)
  const flag = (field: FlagField, standing: boolean) => ({
    value: own[field] ?? standing,
    mixed: differ(one => one[field] ?? standing),
    onReset: resetOf(one => one[field], { [field]: null }),
    onChange: (value: boolean) => choose({ [field]: value }),
  })
  const drawEnd = (end: DrawEnd) => ({
    value: endOf(own, end) ?? 0,
    min: 0,
    mixed: differ(one => endOf(one, end) ?? 0),
    onReset: resetOf(one => endOf(one, end), { drawDistance: { [end]: null } }),
    onChange: (value: number) => set({ drawDistance: { [end]: value } }),
    ...EDIT_GESTURE,
  })

  return (
    <>
      {hasHlod ? (
        <>
          <SelectField<string>
            label={t('compile.inspector.objectLayer')}
            value={differ(one => one.hlodLayer) ? null : (own.hlodLayer ?? DEFAULT)}
            unnamedLabel={t('details.multipleValues')}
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
            actions={<ResetButton onReset={resetOf(one => one.hlodLayer, { hlodLayer: null })} />}
            onChange={value => choose({ hlodLayer: value === DEFAULT ? null : value })}
          />
          <ToggleField
            label={t('compile.inspector.include')}
            hint={HINT_LEFT(t('compile.inspector.includeHint'))}
            scId={`${id}.includeInHlod`}
            {...flag('includeInHlod', sceneFlag(effective, 'hlodInclude') ?? true)}
          />
          <ToggleField
            label={t('compile.inspector.keep')}
            hint={HINT_LEFT(t('compile.inspector.keepHint'))}
            scId={`${id}.keepAsInstance`}
            {...flag('keepAsInstance', sceneFlag(effective, 'hlodInstance') ?? false)}
          />
        </>
      ) : (
        <Note>{t('compile.inspector.noHlodForObject')}</Note>
      )}
      <ToggleField
        label={t('compile.inspector.spatial')}
        hint={HINT_LEFT(
          t(streams ? 'compile.inspector.spatialHint' : 'compile.inspector.restoreStreamingFirst'),
        )}
        scId={`${id}.spatiallyLoaded`}
        disabled={!streams}
        {...flag('spatiallyLoaded', true)}
      />
      <SelectField<string>
        label={t('compile.inspector.runtimeGrid')}
        value={differ(gridEntry) ? null : gridEntry(own)}
        unnamedLabel={t('details.multipleValues')}
        options={[
          {
            value: DEFAULT,
            label: t('compile.inspector.defaultGridOption', { grid: grids[0] ?? MAIN_GRID }),
          },
          ...otherGrids.map(grid => ({ value: grid, label: grid })),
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
        disabled={!gridOpen}
        actions={
          <ResetButton
            onReset={gridOpen ? resetOf(one => one.runtimeGrid, { runtimeGrid: null }) : undefined}
          />
        }
        onChange={value => choose({ runtimeGrid: value === DEFAULT ? null : value })}
      />
      <NumberField
        label={t('compile.inspector.drawMin')}
        hint={HINT_LEFT(t('compile.inspector.drawMinHint'))}
        scId={`${id}.drawDistance.min`}
        {...drawEnd('min')}
      />
      <NumberField
        label={t('compile.inspector.drawMax')}
        hint={HINT_LEFT(t('compile.inspector.drawMaxHint'))}
        scId={`${id}.drawDistance.max`}
        {...drawEnd('max')}
      />
      <ToggleField
        label={t('compile.inspector.farField')}
        hint={HINT_LEFT(t('compile.inspector.farFieldHint'))}
        scId={`${id}.farField`}
        {...flag('farField', false)}
      />
    </>
  )
}
