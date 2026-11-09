import { mdiPlus } from '@mdi/js'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_RIGHT, TIP_LEFT } from '@/helpers/tooltip'
import { EDIT_GESTURE } from '@/core/gesture'
import type { FieldSchema } from '@/engine/engineSchema'
import type { JsonValue } from '@/model/level'
import { withField, withItemAt } from '@shared/collections'
import { readNumber } from '@shared/guards'
import { GRID_ITEM, ownFieldWords, useItemFields, useSettingChange } from './compilerItems'
import {
  GRID_CELL_SIZE,
  gridName,
  gridsOf,
  heldGrids,
  streamingOff,
  type Options,
  type PartitionGrid,
} from './hlodModel'
import {
  distanceText,
  gridLabel,
  gridRange,
  MAX_LOADING_RANGE,
  missingPresets,
  withPresetGrid,
} from './loadingDistances'
import { NameField } from './NameField'
import { RemoveButton, StreamingOffNote, type Surface } from './surfaceParts'

/**
 * Loading distances — the engine's streaming grids —, a compiled model's or a scene's: one folded
 * section per distance, nearest first, its range and how many objects load on it read at the end
 * of its heading; open, its range, name, cells, priority and the rest of what the engine's schema
 * gives a grid. « + » adds a preset distance the grids lack; an object's Details add one too.
 */

/** The fields drawn on their own; the rest of a grid's schema follows them, folded. */
const OWN_FIELDS = ['name', 'cellSize', 'loadingRange', 'priority']

/** Where the grids are kept: a compiled model's settings, or a scene. */
export type GridEdits = {
  setGrids: (grids: readonly PartitionGrid[]) => void
  renameGrid: (from: string, to: string) => void
}

type PartitionGridsProps = {
  /** The options the next build gets. */
  effective: Options
  edits: GridEdits
  surface: Surface
  /** How many objects load on the grid at `at`; null where it is not known. */
  countOf: (at: number) => number | null
}

type Listed = { grid: PartitionGrid; at: number; count: number | null }

/** A grid's other settings, as the engine's schema gives them; stable, so a scrub redraws a row. */
function GridSettings({
  grid,
  at,
  fields,
  put,
}: {
  grid: PartitionGrid
  at: number
  fields: Record<string, FieldSchema>
  put: (at: number, field: string, value: JsonValue | null) => void
}) {
  const onChange = useSettingChange((field, value) => put(at, field, value))
  return (
    <SchemaForm
      fields={fields}
      values={grid}
      scId={`compile.grid.${at}.settings.fields`}
      words={GRID_ITEM.words}
      onChange={onChange}
    />
  )
}

export function PartitionGrids({ effective, edits, surface, countOf }: PartitionGridsProps) {
  const { t, i18n } = useTranslation()
  const { fields, settings } = useItemFields(GRID_ITEM, OWN_FIELDS)
  const words = (field: string) => ownFieldWords(t, field, fields, GRID_ITEM.words)
  const off = streamingOff(effective)
  // The default grid, unwritten, is written by its first change.
  const held = heldGrids(effective)
  const put = (at: number, field: string, value: JsonValue | null) =>
    edits.setGrids(withItemAt(held, at, withField(held[at] ?? {}, field, value)))
  // Nearest first, as one reads distances; each keeps its rank, which the engine reads. The order
  // holds still while a range is dragged, a section moving under the pointer would end the drag.
  const [dragging, setDragging] = useState(false)
  const order = useRef<number[]>([])
  if (!dragging || order.current.length !== held.length)
    order.current = held
      .map((_, at) => at)
      .sort((one, other) => gridRange(held[one] ?? {}) - gridRange(held[other] ?? {}))
  const listed: Listed[] = order.current.flatMap(at => {
    const grid = held[at]
    return grid ? [{ grid, at, count: countOf(at) }] : []
  })
  // What « add » offers, from near to far: the distances a list of objects offers beside them.
  const addable = missingPresets(held)
  return (
    <PropertySection
      title={t('compile.inspector.grids')}
      // A dock says it in the rows' tooltips: no paragraph in a column of settings.
      description={surface === 'window' ? t('compile.inspector.gridsNote') : undefined}
      scId="compile.grids"
      plate={surface === 'window'}
      actions={
        <MenuButton
          icon={mdiPlus}
          label={t('compile.inspector.addGrid')}
          description={t(
            off
              ? 'compile.inspector.restoreStreamingFirst'
              : addable.length
                ? 'compile.inspector.addGridHint'
                : 'compile.inspector.allGrids',
          )}
          tooltip={TIP_LEFT}
          variant="header"
          acts
          disabled={off || addable.length === 0}
          rowCount={addable.length}
          opensOnClick
          rows={close =>
            addable.map(preset => (
              <MenuRow
                key={preset.name}
                label={t('compile.loading.choice', {
                  name: t(`compile.loading.presets.${preset.name}`),
                  distance: distanceText(t, preset.range, i18n.language),
                })}
                tip={HINT_RIGHT(t('compile.inspector.addThisGridHint'))}
                onSelect={() => {
                  edits.setGrids(gridsOf(withPresetGrid(effective, preset.name)))
                  close()
                }}
              />
            ))
          }
        />
      }
    >
      {off ? (
        <StreamingOffNote surface={surface} onRestore={() => edits.setGrids([])} />
      ) : (
        <>
          {listed.map(({ grid, at, count }) => {
            const id = `compile.grid.${at}`
            const distance = distanceText(t, gridRange(grid), i18n.language)
            const reset = (field: string) =>
              field in grid ? () => put(at, field, null) : undefined
            return (
              <PropertySection
                key={at}
                title={gridLabel(t, grid, at)}
                aside={count === null ? distance : t('compile.loading.used', { distance, count })}
                scId={id}
                defaultOpen={false}
                actions={
                  // The first is the default distance, which objects naming none load on.
                  at > 0 && (
                    <RemoveButton
                      surface={surface}
                      label={t('compile.inspector.removeGrid')}
                      hint={t('compile.inspector.removeGridHint')}
                      onClick={() => edits.setGrids(withItemAt(held, at, null))}
                    />
                  )
                }
              >
                <NumberField
                  onGestureStart={() => {
                    setDragging(true)
                    EDIT_GESTURE.onGestureStart()
                  }}
                  onGestureEnd={() => {
                    EDIT_GESTURE.onGestureEnd()
                    setDragging(false)
                  }}
                  {...words('loadingRange')}
                  value={gridRange(grid)}
                  min={1}
                  max={MAX_LOADING_RANGE}
                  step={1}
                  scId={`${id}.loadingRange`}
                  onReset={reset('loadingRange')}
                  onChange={value => put(at, 'loadingRange', value)}
                />
                <NameField
                  {...words('name')}
                  value={gridName(grid, at)}
                  scId={`${id}.name`}
                  // The default grid, unwritten, renames as any other: written down with its name.
                  onCommit={to => edits.renameGrid(gridName(grid, at), to)}
                />
                <NumberField
                  {...EDIT_GESTURE}
                  {...words('cellSize')}
                  value={readNumber(grid, 'cellSize', GRID_CELL_SIZE)}
                  min={1}
                  step={1}
                  scId={`${id}.cellSize`}
                  onReset={reset('cellSize')}
                  onChange={value => put(at, 'cellSize', value)}
                />
                <NumberField
                  {...EDIT_GESTURE}
                  {...words('priority')}
                  value={readNumber(grid, 'priority', 0)}
                  min={0}
                  step={1}
                  scId={`${id}.priority`}
                  onReset={reset('priority')}
                  onChange={value => put(at, 'priority', Math.round(value))}
                />
                {settings && <GridSettings grid={grid} at={at} fields={settings} put={put} />}
              </PropertySection>
            )
          })}
        </>
      )}
    </PropertySection>
  )
}
