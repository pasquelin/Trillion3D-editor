import { mdiTrashCanOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { WindowButton } from '@/components/WindowButton'
import { WindowIconButton } from '@/components/WindowIconButton'
import { WindowNote } from '@/components/WindowNote'
import type { FieldSchema } from '@/engine/engineSchema'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_BOTTOM, HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { EDIT_GESTURE } from '@/core/gesture'
import { JsonValue } from '@/model/level'
import { withField } from '@shared/collections'
import {
  GRID_CELL_SIZE,
  GRID_LOADING_RANGE,
  gridName,
  gridsOf,
  streamingOff,
  type Options,
  type PartitionGrid,
} from './hlodModel'
import { NameField } from './NameField'

/**
 * Streaming grids, a compiled model's or a scene's, on which objects load by cells around the
 * view: each its cell size, its loading range, its priority and the rest of what the engine's
 * schema gives a grid. Each edit goes where its owner keeps them (`GridEdits`).
 */

/** The fields drawn on their own; the rest of a grid's schema follows them, folded. */
const OWN_FIELDS = ['name', 'cellSize', 'loadingRange', 'priority']

type GridProps = {
  onRename: (from: string, to: string) => void
  grid: PartitionGrid
  at: number
  settings: Record<string, FieldSchema> | null
  onChange: (grid: PartitionGrid) => void
  onRemove: () => void
}

function GridSection({ onRename, grid, at, settings, onChange, onRemove }: GridProps) {
  const { t } = useTranslation()
  const name = gridName(grid, at)
  const id = `compile.grid.${at}`
  const put = (field: string, value: JsonValue | null) => onChange(withField(grid, field, value))
  const number = (field: string) => (typeof grid[field] === 'number' ? grid[field] : null)
  const reset = (field: string) => (field in grid ? () => put(field, null) : undefined)

  return (
    <PropertySection
      title={name}
      scId={id}
      // Folded, the grids read as a list of names, as World Partition lists its runtime grids.
      defaultOpen={false}
      actions={
        <WindowIconButton
          path={mdiTrashCanOutline}
          label={t('compile.inspector.removeGrid')}
          tooltip={HINT_LEFT(t('compile.inspector.removeGridHint'))}
          onClick={onRemove}
        />
      }
    >
      <NameField
        label={t('compile.inspector.gridName')}
        value={name}
        hint={HINT_LEFT(t('compile.inspector.gridNameHint'))}
        scId={`${id}.name`}
        onCommit={to => onRename(name, to)}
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
        onChange={value => put('cellSize', value)}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('compile.inspector.gridRange')}
        value={number('loadingRange') ?? GRID_LOADING_RANGE}
        min={1}
        step={1}
        hint={HINT_LEFT(t('compile.inspector.gridRangeHint'))}
        scId={`${id}.loadingRange`}
        onReset={reset('loadingRange')}
        onChange={value => put('loadingRange', value)}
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
        onChange={value => put('priority', Math.round(value))}
      />
      {settings && (
        <PropertySection
          title={t('compile.inspector.gridSettings')}
          description={t('compile.inspector.gridSettingsNote')}
          scId={`${id}.settings`}
          defaultOpen={false}
        >
          <SchemaForm
            fields={settings}
            values={grid}
            scId={`${id}.settings`}
            onChange={(field, value) => {
              const parsed = JsonValue.safeParse(value)
              put(field, parsed.success ? parsed.data : null)
            }}
          />
        </PropertySection>
      )}
    </PropertySection>
  )
}

/** A grid name no grid has yet. */
function freshName(grids: readonly PartitionGrid[]): string {
  const taken = new Set(grids.map((grid, at) => gridName(grid, at).toLowerCase()))
  let at = Math.max(grids.length, 1) + 1
  while (taken.has(`grid${at}`)) at++
  return `Grid${at}`
}

/** Where the grids are kept: a compiled model's settings, or a scene. */
export type GridEdits = {
  setGrids: (grids: readonly PartitionGrid[]) => void
  renameGrid: (from: string, to: string) => void
}

type PartitionGridsProps = {
  /** The options the next compile gets. */
  effective: Options
  edits: GridEdits
}

export function PartitionGrids({ effective, edits }: PartitionGridsProps) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const item = schema?.compiler.properties.partitionGrids?.items
  const settings = item?.properties
    ? Object.fromEntries(
        Object.entries(item.properties).filter(([field]) => !OWN_FIELDS.includes(field)),
      )
    : null
  const grids = gridsOf(effective)
  const off = streamingOff(effective)
  const set = edits.setGrids
  // The default grid is written out first, so the one added is a second grid beside it.
  const add = () => {
    const listed = grids.length ? grids : [{}]
    set([...listed, { name: freshName(listed), cellSize: 512, loadingRange: 2048, priority: 1 }])
  }

  return (
    <PropertySection
      title={t('compile.inspector.grids')}
      description={t('compile.inspector.gridsNote')}
      scId="compile.grids"
      plate
      actions={
        <WindowButton
          variant="secondary"
          size="row"
          disabled={off}
          {...HINT_BOTTOM(
            t(off ? 'compile.inspector.restoreStreamingFirst' : 'compile.inspector.addGridHint'),
          )}
          onClick={add}
        >
          {t('compile.inspector.addGrid')}
        </WindowButton>
      }
    >
      {off ? (
        <>
          <WindowNote>{t('compile.inspector.streamingOff')}</WindowNote>
          <div>
            <WindowButton
              variant="secondary"
              size="row"
              {...HINT_BOTTOM(t('compile.inspector.restoreStreamingHint'))}
              onClick={() => set([])}
            >
              {t('compile.inspector.restoreStreaming')}
            </WindowButton>
          </div>
        </>
      ) : (
        grids.length === 0 && <WindowNote>{t('compile.inspector.defaultGrid')}</WindowNote>
      )}
      {grids.map((grid, at) => (
        <GridSection
          key={at}
          onRename={edits.renameGrid}
          grid={grid}
          at={at}
          settings={settings}
          onChange={next => set(grids.map((one, index) => (index === at ? next : one)))}
          onRemove={() => set(grids.filter((_, index) => index !== at))}
        />
      ))}
    </PropertySection>
  )
}
