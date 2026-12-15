import {
  mdiCubeOffOutline,
  mdiDotsHorizontal,
  mdiForest,
  mdiGrass,
  mdiLockOpenVariantOutline,
  mdiLockOutline,
  mdiSprout,
} from '@mdi/js'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { AssetDropTarget } from '@/components/AssetDropTarget'
import { Button } from '@/components/Button'
import { Checkbox } from '@/components/Checkbox'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { ContextMenu } from '@/components/ContextMenu'
import { EmptyState } from '@/components/EmptyState'
import { MenuButton } from '@/components/MenuButton'
import { renderMenuRows } from '@/components/menuRows'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { Row } from '@/components/Row'
import { SliderField } from '@/components/SliderField'
import { PROPERTY_BODY, ROW_WRAPPER } from '@/components/styles'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { Tree } from '@/components/Tree'
import { VisibilityToggle } from '@/components/VisibilityToggle'
import { act, runAction } from '@/core/actions/registry'
import { useModuleOn, useProjectModules } from '@/engine/openProjectModules'
import { ChoiceRow } from '@/components/rows'
import { cn } from '@/helpers/cn'
import { filterLocally, LIST_ONLY, type CollectionState } from '@/helpers/collectionState'
import { formatDecimal } from '@/helpers/format'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT, HINT_TOP, TIP_RIGHT } from '@/helpers/tooltip'
import { modelNameOf } from '@/model/compiledModel'
import { isFoliageTypePath } from '@/model/foliageAsset'
import { foliageShown } from '@/model/foliageModule'
import type {
  FoliageBlockingVolume,
  FoliageType,
  FoliageVolume,
  GrassType,
  LevelFoliage,
} from '@/model/foliage'
import { instanceCount } from '@/model/foliageInstances'
import { useLevelStore } from '@/stores/level'
import { isRecord } from '@shared/guards'
import { FOLIAGE_BRUSH } from './foliageDefaults'
import { FoliageThumbnail } from './FoliageThumbnail'
import {
  fieldsOff,
  FOLIAGE_MODULES,
  REAPPLY_FLAGS,
  SinglePlacement,
  useFoliageStore,
  type FoliageTool,
  type ReapplyFlag,
} from './foliageStore'
import { paletteMenuRows } from './paletteMenuRows'
import { onCompiledModel } from './compiledDrop'
import { useContextMenu } from '@/hooks/useContextMenu'

/**
 * The Foliage mode's panel: the settings of the tool lit in the viewport's column, the filters of
 * what a stroke lands on, the palette of foliage types — each checked to be painted, clicked to
 * show its settings in Details — and the procedural volumes.
 * The tools themselves are the column's; a type's and a volume's settings are the Details panel's.
 */

const EMPTY: LevelFoliage = { types: [], volumes: [] }

/**
 * The scene's foliage as the Foliage mode shows it (`foliageShown`): its grass alone while the
 * project switches the foliage off — the scene keeps its types and instances, back with the module.
 */
export function useFoliage(): LevelFoliage {
  const foliage = useLevelStore(state => state.level?.foliage ?? EMPTY)
  return foliageShown(foliage, useProjectModules())
}

const NO_GRASS: readonly GrassType[] = []

/**
 * The scene's grass as the Foliage mode shows it: none while the project switches the terrain off,
 * on whose paint it grows — the scene keeps it, and it is back with the module.
 */
export function useGrass(): readonly GrassType[] {
  const grown = useModuleOn('terrain')
  const grass = useFoliage().grass ?? NO_GRASS
  return grown ? grass : NO_GRASS
}

const setTool = (input: Record<string, unknown>) => act('foliage.setTool', input)

const NOTHING_FOLDS: ReadonlySet<string> = new Set()

/** What the panel's flat lists give their Tree alike: the current row lit, no fold, no move. */
const flatList = (current: string | null) => ({
  selectedIds: current ? [current] : [],
  expandedIds: NOTHING_FOLDS,
  onToggle: () => {},
  onSelect: (ids: readonly string[]) => setTool({ current: ids.at(-1) ?? null }),
  droppable: () => false,
})

export function FoliagePanel() {
  const { t } = useTranslation()
  const open = useLevelStore(state => state.level !== null)
  // The palette's search, in the one bar a side column carries under its title — not inside the
  // palette's section, where it scrolled away with the brush settings above it.
  const [collection, setCollection] = useState<CollectionState>(LIST_ONLY)
  // The grass is the terrain's: its section goes, a model dropped there included, while it is off.
  const grown = useModuleOn('terrain')
  // The rest is the foliage's — the tool, the palette and its search, the volumes —: gone while it
  // is off, the Grass section left alone.
  const planted = useModuleOn('foliage')
  if (!open) return <EmptyState icon={mdiSprout} message={t('foliage.noDocument')} />
  return (
    <div className="flex h-full min-h-0 flex-col">
      {planted && (
        <CollectionBar
          scId="foliage"
          state={collection}
          onChange={setCollection}
          layout="inline"
          growSearch
          display={false}
        />
      )}
      <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
        {planted && (
          <>
            <ToolSettings />
            <Filters />
            <Palette query={collection.search} />
            <Volumes />
          </>
        )}
        {grown && <Grass />}
      </div>
    </div>
  )
}

type BrushKey = keyof typeof FOLIAGE_BRUSH

/** The brush rows each tool reads; a tool that reads none shows what it does instead. */
const BRUSH_ROWS: Record<FoliageTool, readonly BrushKey[]> = {
  paint: ['radius', 'paintDensity', 'eraseDensity'],
  erase: ['radius', 'eraseDensity'],
  reapply: ['radius'],
  lasso: ['radius'],
  fill: ['paintDensity'],
  single: [],
  select: [],
}

/**
 * Each brush row's words; its label key is its shortcut id too. Written out rather than composed,
 * so the key guard reads them.
 */
const BRUSH_WORDS: Record<BrushKey, { label: string; hint: string }> = {
  radius: { label: 'foliage.brushSize', hint: 'foliage.brushSizeHint' },
  paintDensity: { label: 'foliage.paintDensity', hint: 'foliage.paintDensityHint' },
  eraseDensity: { label: 'foliage.eraseDensity', hint: 'foliage.eraseDensityHint' },
}

function ToolSettings() {
  const { t } = useTranslation()
  const tool = useFoliageStore(state => state.tool)
  const modules = useProjectModules()
  const brush = useFoliageStore(
    useShallow(({ radius, paintDensity, eraseDensity }) => ({
      radius,
      paintDensity,
      eraseDensity,
    })),
  )
  const single = useFoliageStore(state => state.single)
  // A flag of a module switched off is neither shown nor sent back (`FOLIAGE_MODULES.reapply`).
  const flagsOff = fieldsOff(FOLIAGE_MODULES.reapply, modules)
  const reapply = useFoliageStore(state => state.reapply).filter(flag => !flagsOff.has(flag))
  if (!tool)
    return (
      <div className={PROPERTY_BODY}>
        <QuietNote>{t('foliage.pickTool')}</QuietNote>
      </div>
    )
  return (
    <PropertySection title={t('foliage.toolSettings')} scId="foliage.toolSettings">
      {BRUSH_ROWS[tool].map(key => {
        const { value: fallback, ...bounds } = FOLIAGE_BRUSH[key]
        const words = BRUSH_WORDS[key]
        const set = (value: number) => setTool({ [key]: value })
        return (
          <SliderField
            key={key}
            label={t(words.label)}
            hint={HINT_LEFT(t(words.hint))}
            scId={words.label}
            value={brush[key]}
            {...bounds}
            onChange={set}
            onReset={resetTo(brush[key], fallback, set)}
          />
        )
      })}
      {tool === 'single' && (
        <ChoiceRow
          label={t('foliage.singlePlacement')}
          hint={t('foliage.singlePlacementHint')}
          value={single}
          options={SinglePlacement.options}
          prefix="foliage.single_"
          onChange={value => setTool({ single: value })}
          scId="foliage.singlePlacement"
        />
      )}
      {tool === 'reapply' &&
        REAPPLY_FLAGS.filter(flag => !flagsOff.has(flag)).map(flag => (
          <ToggleField
            key={flag}
            label={t(`foliage.reapply_${flag}`)}
            hint={HINT_LEFT(t(`foliage.reapply_${flag}Hint`))}
            value={reapply.includes(flag)}
            onChange={on =>
              setTool({
                reapply: on
                  ? [...reapply, flag]
                  : reapply.filter((one: ReapplyFlag) => one !== flag),
              })
            }
            scId={`foliage.reapply.${flag}`}
          />
        ))}
      {tool === 'select' && (
        <div className={PROPERTY_BODY}>
          <QuietNote>{t('foliage.selectNote')}</QuietNote>
        </div>
      )}
    </PropertySection>
  )
}

/** The tools whose placement the filters steer. */
const FILTERED: readonly FoliageTool[] = ['paint', 'reapply', 'single', 'fill']

function Filters() {
  const { t } = useTranslation()
  const tool = useFoliageStore(state => state.tool)
  const filters = useFoliageStore(state => state.filters)
  // No terrain to land on while the project switches it off (`FOLIAGE_MODULES.filters`).
  const filtersOff = fieldsOff(FOLIAGE_MODULES.filters, useProjectModules())
  if (!tool || !FILTERED.includes(tool)) return null
  return (
    <PropertySection title={t('foliage.filters')} scId="foliage.filters">
      {!filtersOff.has('landscape') && (
        <ToggleField
          label={t('foliage.filterLandscape')}
          hint={HINT_LEFT(t('foliage.filterLandscapeHint'))}
          value={filters.landscape}
          onChange={landscape => setTool({ filters: { landscape } })}
          scId="foliage.filterLandscape"
        />
      )}
      <ToggleField
        label={t('foliage.filterStaticMesh')}
        hint={HINT_LEFT(t('foliage.filterStaticMeshHint'))}
        value={filters.staticMesh}
        onChange={staticMesh => setTool({ filters: { staticMesh } })}
        scId="foliage.filterStaticMesh"
      />
      {filters.staticMesh && (
        <ToggleField
          label={t('foliage.filterTranslucent')}
          hint={HINT_LEFT(t('foliage.filterTranslucentHint'))}
          value={filters.translucent}
          onChange={translucent => setTool({ filters: { translucent } })}
          onReset={() => setTool({ filters: { translucent: false } })}
          scId="foliage.filterTranslucent"
        />
      )}
    </PropertySection>
  )
}

type PaletteNode = { id: string; parentId: null; type: FoliageType }

/** « Search types »: the type's name or its model's. */
const searchedText = (type: FoliageType) => `${type.name} ${modelNameOf(type.mesh)}`

/** `query` is the panel bar's search, which narrows this list and nothing else. */
function Palette({ query }: { query: string }) {
  const { t } = useTranslation()
  const foliage = useFoliage()
  const active = useFoliageStore(state => state.active)
  const current = useFoliageStore(state => state.current)
  const nodes = useMemo<PaletteNode[]>(
    () =>
      filterLocally(foliage.types, { ...LIST_ONLY, search: query }, { text: searchedText }).map(
        type => ({ id: type.id, parentId: null, type }),
      ),
    [foliage.types, query],
  )
  const toggle = (id: string, on: boolean) =>
    setTool({ active: on ? [...active, id] : active.filter(one => one !== id) })
  const dropModel = onCompiledModel(t('foliage.dropRefused'), mesh =>
    act('foliage.addType', { mesh }),
  )

  return (
    <PropertySection title={t('foliage.palette')} scId="foliage.palette">
      {nodes.length > 0 && (
        <Tree
          nodes={nodes}
          label={t('foliage.palette')}
          {...flatList(current)}
          renderTrailing={({ node }) => (
            <VisibilityToggle
              visible={node.type.enabled}
              label={t('foliage.visible')}
              description={t(node.type.enabled ? 'foliage.hideHint' : 'foliage.showHint')}
              onToggle={() =>
                act('foliage.updateType', { id: node.id, enabled: !node.type.enabled })
              }
            />
          )}
          renderRow={({ node }) => (
            <PaletteRow
              type={node.type}
              checked={active.includes(node.id)}
              onCheck={on => toggle(node.id, on)}
            />
          )}
        />
      )}
      {query.trim() && nodes.length === 0 && (
        <QuietNote>{t('foliage.searchEmpty', { query: query.trim() })}</QuietNote>
      )}
      <AssetDropTarget
        accepts={['model', 'foliageType']}
        filesAreInternal
        exclusive
        onDrop={asset => {
          // A FoliageType asset is shared; a compiled model makes a type of this scene's own.
          if (isFoliageTypePath(asset.id)) act('foliage.addType', { asset: asset.id })
          else dropModel(asset)
        }}
        className="text-muted text-tiny min-w-0 rounded p-2"
      >
        {t('foliage.dropModel')}
      </AssetDropTarget>
    </PropertySection>
  )
}

/**
 * One palette type: checked to be painted, its count, its padlock, and its menu — on a right-click
 * or its own button, as AI Desktop Studio's style rows — that selects its instances or removes it.
 */
function PaletteRow({
  type,
  checked,
  onCheck,
}: {
  type: FoliageType
  checked: boolean
  onCheck: (on: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const menu = useContextMenu()
  const rows = paletteMenuRows(t, type)
  return (
    <div className={ROW_WRAPPER} onContextMenu={menu.open}>
      <Row
        media={<FoliageThumbnail mesh={type.mesh} />}
        title={type.name}
        suffix={formatDecimal(instanceCount(type.instances), i18n.language, { digits: 0 })}
        hint={
          type.asset
            ? t('foliage.sharedRowHint', { path: type.asset })
            : type.mesh
              ? undefined
              : t('foliage.noMeshHint')
        }
        muted={!type.enabled}
        leading={
          <Checkbox
            checked={checked}
            aria-label={t('foliage.paintThis')}
            {...HINT_LEFT(t('foliage.paintThisHint'))}
            onPointerDown={event => event.stopPropagation()}
            onChange={event => onCheck(event.target.checked)}
          />
        }
        actions={
          <>
            <MenuButton
              icon={mdiDotsHorizontal}
              label={t('foliage.typeActions')}
              description={t('foliage.typeActionsHint')}
              tooltip={TIP_RIGHT}
              variant="row"
              rowCount={rows.length}
              opensOnClick
              rows={close => renderMenuRows(rows, close)}
            />
            <ToolButton
              icon={type.locked ? mdiLockOutline : mdiLockOpenVariantOutline}
              label={t('foliage.lock')}
              description={t('foliage.lockHint')}
              tooltip={TIP_RIGHT}
              variant="row"
              active={type.locked}
              onClick={() => act('foliage.updateType', { id: type.id, locked: !type.locked })}
            />
          </>
        }
      />
      {menu.at && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(rows, menu.close)}
        </ContextMenu>
      )}
    </div>
  )
}

type VolumeNode =
  | { id: string; parentId: null; volume: FoliageVolume; blocking?: undefined }
  | { id: string; parentId: null; volume?: undefined; blocking: FoliageBlockingVolume }

/**
 * Where the procedural volumes and their blocking volumes are kept for Details: `current` names a
 * type or a volume. The blocking ones follow in the same list.
 */
function Volumes() {
  const { t } = useTranslation()
  const foliage = useFoliage()
  const current = useFoliageStore(state => state.current)
  const checked = useFoliageStore(state => state.active)
  const someChecked = foliage.types.some(type => checked.includes(type.id))
  const nodes = useMemo<VolumeNode[]>(
    () => [
      ...foliage.volumes.map(volume => ({ id: volume.id, parentId: null, volume })),
      ...(foliage.blockingVolumes ?? []).map(blocking => ({
        id: blocking.id,
        parentId: null,
        blocking,
      })),
    ],
    [foliage.volumes, foliage.blockingVolumes],
  )
  const blockedName = (blocking: FoliageBlockingVolume) =>
    foliage.volumes.find(volume => volume.id === blocking.volume)?.name ?? t('foliage.everyVolume')
  return (
    <PropertySection title={t('foliage.volumes')} scId="foliage.volumes">
      {nodes.length > 0 && (
        <Tree
          nodes={nodes}
          label={t('foliage.volumes')}
          {...flatList(current)}
          renderRow={({ node }) => (
            <div className={ROW_WRAPPER}>
              {node.volume ? (
                <Row
                  icon={mdiForest}
                  title={node.volume.name}
                  suffix={String(node.volume.types.length)}
                />
              ) : (
                <Row
                  icon={mdiCubeOffOutline}
                  title={node.blocking.name}
                  suffix={blockedName(node.blocking)}
                  hint={t('foliage.blockingRowHint', { volume: blockedName(node.blocking) })}
                />
              )}
            </div>
          )}
        />
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          {...HINT_TOP(t('foliage.addBlockingHint'))}
          onClick={() => act('foliage.addBlockingVolume')}
        >
          {t('foliage.addBlocking')}
        </Button>
        <Button
          // It grows the checked types: none checked, the volume stands there empty.
          disabled={!someChecked}
          {...HINT_TOP(t(someChecked ? 'foliage.addVolumeHint' : 'foliage.needsChecked'))}
          onClick={async () => {
            const made = await runAction('foliage.addVolume', {
              types: useFoliageStore.getState().active,
            })
            if (made.ok && isVolume(made.data)) setTool({ current: made.data.id })
          }}
        >
          {t('foliage.addVolume')}
        </Button>
      </div>
    </PropertySection>
  )
}

const isVolume = (value: unknown): value is { id: string } =>
  isRecord(value) && typeof value.id === 'string'

type GrassNode = { id: string; parentId: null; grass: GrassType }

/**
 * The grass types of the terrains' paint layers: each grows on one layer, again around the eye;
 * a model dropped here makes one on the first layer, and so does the button of blades.
 */
function Grass() {
  const { t } = useTranslation()
  const grown = useGrass()
  const current = useFoliageStore(state => state.current)
  const nodes = useMemo<GrassNode[]>(
    () => grown.map(grass => ({ id: grass.id, parentId: null, grass })),
    [grown],
  )
  return (
    <PropertySection title={t('foliage.grass')} scId="foliage.grass">
      {nodes.length > 0 && (
        <Tree
          nodes={nodes}
          label={t('foliage.grass')}
          {...flatList(current)}
          renderTrailing={({ node }) => (
            <VisibilityToggle
              visible={node.grass.enabled}
              label={t('foliage.visible')}
              description={t(node.grass.enabled ? 'foliage.hideGrassHint' : 'foliage.showHint')}
              onToggle={() =>
                act('foliage.updateGrass', { id: node.id, enabled: !node.grass.enabled })
              }
            />
          )}
          renderRow={({ node }) => (
            <div className={ROW_WRAPPER}>
              <Row
                icon={mdiGrass}
                title={node.grass.name}
                suffix={t(`world.groundChannel_${node.grass.layer}`)}
                muted={!node.grass.enabled}
              />
            </div>
          )}
        />
      )}
      <AssetDropTarget
        accepts={['model']}
        filesAreInternal
        exclusive
        onDrop={onCompiledModel(t('foliage.dropRefused'), mesh =>
          act('foliage.addGrass', { layer: 'r', mesh }),
        )}
        className="text-muted text-tiny min-w-0 rounded p-2"
      >
        {t('foliage.dropGrass')}
      </AssetDropTarget>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          {...HINT_TOP(t('foliage.addBladesGrassHint'))}
          onClick={() => act('foliage.addGrass', { layer: 'r', blades: true })}
        >
          {t('foliage.addBladesGrass')}
        </Button>
      </div>
    </PropertySection>
  )
}
