import { mdiPlus } from '@mdi/js'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_LEFT, HINT_RIGHT, TIP_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { EDIT_GESTURE } from '@/core/gesture'
import { JsonValue } from '@/model/level'
import { withField } from '@shared/collections'
import {
  GRID_CELL_SIZE,
  gridName,
  gridsOf,
  sameGrid,
  streamingOff,
  type Options,
  type PartitionGrid,
} from './hlodModel'
import {
  distanceText,
  gridLabel,
  gridOfDistance,
  gridRange,
  MAX_LOADING_RANGE,
  OFFERED_PRESETS,
} from './loadingDistances'
import { NameField } from './NameField'
import { BodyButton, RemoveButton, SurfaceNote, type Surface } from './surfaceParts'

/**
 * Loading distances — the engine's streaming grids —, a compiled model's or a scene's: one folded
 * section per distance, nearest first, its range and how many objects load on it read at the end
 * of its heading; open, its range, name, cells, priority and the rest of what the engine's schema
 * gives a grid. « + » adds a preset distance the grids lack; an object's Details add one too.
 */

/** The fields drawn on their own; the rest of a grid's schema follows them, folded. */
const OWN_FIELDS = ['name', 'cellSize', 'loadingRange', 'priority']

/** Where the grid's other fields find their words (`engineFields.labels.compilerGrid`). */
const GRID_WORDS = fieldWords('compilerGrid')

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

export function PartitionGrids({ effective, edits, surface, countOf }: PartitionGridsProps) {
  const { t, i18n } = useTranslation()
  const schema = useEngineSchema()
  const item = schema?.compiler.properties.partitionGrids?.items
  const settings = item?.properties
    ? Object.fromEntries(
        Object.entries(item.properties).filter(([field]) => !OWN_FIELDS.includes(field)),
      )
    : null
  const grids = gridsOf(effective)
  const off = streamingOff(effective)
  // The default grid, unwritten, is written by its first change.
  const held = grids.length ? grids : [{}]
  const put = (at: number, field: string, value: JsonValue | null) =>
    edits.setGrids(held.map((grid, index) => (index === at ? withField(grid, field, value) : grid)))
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
  // The presets the grids do not hold yet: what « add » offers, from near to far.
  const addable = OFFERED_PRESETS.filter(
    preset => !held.some((grid, at) => sameGrid(gridName(grid, at), preset.name)),
  )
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
                  edits.setGrids([...held, gridOfDistance(preset.name, preset.range)])
                  close()
                }}
              />
            ))
          }
        />
      }
    >
      {off ? (
        <>
          <SurfaceNote surface={surface}>{t('compile.inspector.streamingOff')}</SurfaceNote>
          <div>
            <BodyButton
              surface={surface}
              label={t('compile.inspector.restoreStreaming')}
              hint={t('compile.inspector.restoreStreamingHint')}
              onClick={() => edits.setGrids([])}
            />
          </div>
        </>
      ) : (
        <>
          {listed.map(({ grid, at, count }) => {
            const id = `compile.grid.${at}`
            const distance = distanceText(t, gridRange(grid), i18n.language)
            const number = (field: string) => (typeof grid[field] === 'number' ? grid[field] : null)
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
                      onClick={() => edits.setGrids(held.filter((_, index) => index !== at))}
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
                  label={t('compile.inspector.gridRange')}
                  value={gridRange(grid)}
                  min={1}
                  max={MAX_LOADING_RANGE}
                  step={1}
                  hint={HINT_LEFT(t('compile.inspector.gridRangeHint'))}
                  scId={`${id}.loadingRange`}
                  onReset={reset('loadingRange')}
                  onChange={value => put(at, 'loadingRange', value)}
                />
                <NameField
                  label={t('compile.inspector.gridName')}
                  value={gridName(grid, at)}
                  hint={HINT_LEFT(t('compile.inspector.gridNameHint'))}
                  scId={`${id}.name`}
                  onCommit={to =>
                    grids.length
                      ? edits.renameGrid(gridName(grid, at), to)
                      : edits.setGrids([{ name: to }])
                  }
                />
                <NumberField
                  {...EDIT_GESTURE}
                  label={t('compile.inspector.gridCell')}
                  value={number('cellSize') ?? GRID_CELL_SIZE}
                  min={1}
                  step={1}
                  hint={HINT_LEFT(t('compile.inspector.gridCellHint'))}
                  scId={`${id}.cellSize`}
                  onReset={reset('cellSize')}
                  onChange={value => put(at, 'cellSize', value)}
                />
                <NumberField
                  {...EDIT_GESTURE}
                  label={t('compile.inspector.priority')}
                  value={number('priority') ?? 0}
                  min={0}
                  step={1}
                  hint={HINT_LEFT(t('compile.inspector.priorityHint'))}
                  scId={`${id}.priority`}
                  onReset={reset('priority')}
                  onChange={value => put(at, 'priority', Math.round(value))}
                />
                {settings && (
                  <SchemaForm
                    fields={settings}
                    values={grid}
                    scId={`${id}.settings.fields`}
                    words={GRID_WORDS}
                    onChange={(field, value) => {
                      const parsed = JsonValue.safeParse(value)
                      put(at, field, parsed.success ? parsed.data : null)
                    }}
                  />
                )}
              </PropertySection>
            )
          })}
        </>
      )}
    </PropertySection>
  )
}
