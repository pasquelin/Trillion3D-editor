import { mdiEye, mdiEyeOutline } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useShallow } from 'zustand/react/shallow'
import { Button } from '@/components/Button'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SpanField, type SpanEnd } from '@/components/SpanField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act, runAction } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { asBuilt, ENGINE_CHAIN, gridsOf, type Options } from '@/features/compile/hlodModel'
import {
  levelFactor,
  stageBounds,
  stageEnd,
  stageOwnEnd,
  withStageEnd,
} from '@/features/compile/hlodStages'
import { gridCountsOf, streamingWaits } from '@/features/compile/loadingDistances'
import { PartitionGrids, type GridEdits } from '@/features/compile/PartitionGrids'
import { isFinal, newestCompileOf, useCompileStore } from '@/features/compile/compileStore'
import { StreamingOffNote, SurfaceNote } from '@/features/compile/surfaceParts'
import { useGridNames } from '@/features/compile/useGridNames'
import { HlodLayerFileField } from '@/features/hlod/HlodLayerFileField'
import { isEngineChain, layerLevels } from '@/features/hlod/layerChain'
import { linkOf } from '@/features/hlod/layerFamily'
import { useLayerChain, useProjectLayers } from '@/features/hlod/useLayerChain'
import { usePartitionMode } from '@/features/level/partitionMode'
import {
  actorSettingsAmong,
  sceneLayerOf,
  streamedActor,
  useScenePartition,
} from '@/features/level/partitionRule'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { documentStemOf } from '@/model/project'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useBuiltLevels } from './useBuiltLevels'
import { useBuiltWorld } from '@/features/level/builtWorld'

const GRID_EDITS: GridEdits = {
  setGrids: grids => act('level.setPartitionGrids', { grids }, 'ui'),
  renameGrid: (from, to) => act('level.renamePartitionGrid', { from, to }, 'ui'),
}

/** The words of the engine's default chain's stages, in Simple; another chain's say their level. */
export const STAGE_NAMES = ['grouped', 'near', 'medium', 'far']

/** The layer files the open scene's objects take: its default one, each streamed actor's own. */
function useUsedLayers(options: Options): string[] {
  const actors = useLevelStore(
    useShallow(state =>
      [
        ...new Set(
          (state.level?.actors ?? []).flatMap(one => {
            const layer = one.partition?.hlodLayer
            // Asked last: few actors name a layer of their own.
            return typeof layer === 'string' && streamedActor(one) ? [layer] : []
          }),
        ),
      ].sort(),
    ),
  )
  const scene = sceneLayerOf(options)
  return useMemo(() => (scene === null ? actors : [scene, ...actors]), [actors, scene])
}

/**
 * The scene's HLOD as Simple reads it, or an actor's naming its own `layer`: its chain of layers,
 * or the engine's default one while it names none; the stage each of its layers stands for, as
 * the engine counts levels over every layer the scene takes (`layerLevels`), its last (`end`) and
 * the scene's deepest (`scale`); whether its far end is known (`broken`: it never will be), and
 * drawn at any distance (`spatiallyLoaded: false` on the last layer); and whether its stages have
 * the engine's chain's names — that chain, as files or not.
 */
export function useSceneChain(options: Options, layer: string | null = null) {
  // An actor naming a layer of its own goes through that chain, not the scene's.
  const own = layer ?? sceneLayerOf(options)
  const { chain, complete, broken } = useLayerChain(own)
  const layers = useProjectLayers()
  const used = useUsedLayers(options)
  const levels = useMemo(
    () =>
      layerLevels(used, path => {
        const one = layers.get(path)
        return one && linkOf(one)
      }),
    [layers, used],
  )
  // Stage `level + 1` is HLOD level `level`; a chain that is named counts what is read of it.
  // A layer not yet listed counts one past the one before it: stages only ever grow along a chain.
  // Named by none, the chain is the engine's, read from no file: `chain` is then empty.
  const stages: number[] = own === null ? ENGINE_CHAIN.map((_, level) => level + 1) : []
  for (const link of chain)
    stages.push(Math.max(levels.get(link.path) ?? 0, stages.at(-1) ?? 0) + 1)
  const end = stages.at(-1) ?? 0
  return {
    paths: chain.map(link => link.path),
    complete,
    broken,
    stages,
    end,
    scale: Math.max(end, ...[...levels.values()].map(level => level + 1)),
    forever: complete && chain.at(-1)?.layer.spatiallyLoaded === false,
    // Worded only where each row is the stage its word says: a level reached deeper by another
    // chain shifts this one's rows off the words, which then name them by level.
    named:
      stages.every((stage, rank) => stage === rank + 1) &&
      (own === null ||
        (complete &&
          isEngineChain(chain.map(({ path, layer }) => ({ path, builder: layer.builder }))))),
  }
}

/** Expert or not, the first row of a section: the same switch for every HLOD section. */
export function ModeSwitch({ id }: { id: string }) {
  const { t } = useTranslation()
  const { mode, setMode } = usePartitionMode()
  return (
    <ToggleField
      label={t('details.hlod.expert')}
      hint={HINT_LEFT(t('details.hlod.expertHint'))}
      scId={`${id}.expert`}
      value={mode === 'expert'}
      onChange={on => {
        // Expert has no eye: a stage left forced would have nothing to let it go.
        if (on && useEditorStore.getState().hlodView.stage !== null)
          act('viewport.showHlodLevel', { level: -1 }, 'ui')
        setMode(on ? 'expert' : 'simple')
      }}
    />
  )
}

/**
 * What a stage's eye shows: the scene's force its level everywhere; a model actor's show its
 * stand-in alone, on the cell of the built scene holding it (`viewport.showHlodLevel`).
 */
export type StageEyes = {
  /** The model actor whose stand-in the eyes show alone; none for the scene's. */
  actor: string | null
  /** Why stage `stage`'s eye is greyed — it would show nothing —, or null when it can show. */
  waits: (stage: number) => string | null
}

/**
 * The eye of a stage: that stage's HLOD level — the objects for the first two, « Grouped » being
 * level 0 drawn as they are — shown whatever the distance, or each stage at its distance again;
 * the edit view's alone. Lit alone, as the engine views' button is while one shows: hovered, a
 * dark eye only lightens.
 */
function PreviewButton({ stage, eyes }: { stage: number; eyes: StageEyes }) {
  const { t } = useTranslation()
  const level = Math.max(0, stage - 1)
  const shown = useEditorStore(
    state => state.hlodView.stage === stage && state.hlodView.actor === eyes.actor,
  )
  const waits = eyes.waits(stage)
  const asked = eyes.actor === null ? { level, stage } : { level, stage, actor: eyes.actor }
  return (
    <ToolButton
      icon={shown ? mdiEye : mdiEyeOutline}
      label={t('details.hlod.preview')}
      description={
        waits ??
        t(eyes.actor === null ? 'details.hlod.previewHint' : 'details.hlod.previewActorHint')
      }
      tooltip={TIP_LEFT}
      variant="header"
      active={shown}
      accented={shown}
      // One lit stays clickable, to let it go.
      disabled={waits !== null && !shown}
      onClick={() => act('viewport.showHlodLevel', shown ? { level: -1 } : asked, 'ui')}
    />
  )
}

/**
 * What keeps the stages from taking a change — `waits`, what greys the section already, else the
 * engine reading them only in its default scheme — or none.
 */
export function stageWaits(t: TFunction, options: Options, waits: string | null): string | null {
  return waits ?? (options.partitionScheme === 'spatialHash' ? t('details.hlod.hashSetOnly') : null)
}

export type StageRowsProps = {
  options: Options
  /** The chain whose stages they are (`useSceneChain`): the scene's, or an actor's own layer's. */
  chain: ReturnType<typeof useSceneChain>
  /** The grid whose ends they are, by rank: the main one for the scene's. */
  rank: number
  /** What keeps them from taking a change (`stageWaits`), said in their hints. */
  waits: string | null
  /** Where their handles start: `world.partition` for the scene's, `actor.partition` an actor's. */
  id: string
  /** What the last end says while it reads « infinie »: where that is set from here. */
  endless: string
  /** What each stage's eye shows, and why one is greyed; none, no eyes. */
  eyes?: StageEyes
}

/**
 * Stages in Simple, as one scale: the object itself, then each HLOD level, each from where the one
 * above stops to its own range — a start typed is the end of the stage above — and the last one
 * out to its range or with no end. A grid's ends: every object on that grid goes through them.
 */
export function StageRows({ options, chain, rank, waits, id, endless, eyes }: StageRowsProps) {
  const { t } = useTranslation()
  const { paths, stages, end, scale, forever, named } = chain
  const setGrids = (next: Options) => GRID_EDITS.setGrids(gridsOf(next))
  const endOf = (stage: number) => stageEnd(options, stage, rank)
  const own = (stage: number) => stageOwnEnd(options, stage, rank)
  const setEnd = (stage: number, value: number | null) =>
    setGrids(withStageEnd(options, stage, value, rank))

  // Row 0 is the object itself, each other one a layer of the chain at its stage: `level + 1`
  // for HLOD level `level` (`hlodStages`). At any distance the last end is hidden, « infinie »:
  // it bounds none of the others, unless another chain of the scene goes on past it.
  const bounds = (stage: number) =>
    stageBounds(options, forever && end === scale ? scale - 1 : scale, stage, rank)
  const levelLabel = (stage: number) => t('details.hlod.stages.level', { level: stage })
  // A layer's row, `place` its place in the chain: the engine chain's by its word, another's by its
  // level.
  const words = (stage: number, place: number) => {
    const word = STAGE_NAMES[place] ?? 'far'
    const path = paths[place]
    return {
      label: named ? t(`details.hlod.stages.${word}`) : levelLabel(stage),
      hint: t(named ? `details.hlod.stageHints.${word}` : 'details.hlod.stageHints.level', {
        factor: levelFactor(stage - 1),
        name: path ? documentStemOf(path) : '',
      }),
    }
  }

  const rows = [
    {
      stage: 0,
      label: t('details.hlod.stages.object'),
      hint: t('details.hlod.stageHints.object'),
    },
    ...stages.map((stage, place) => ({ stage, ...words(stage, place) })),
  ]
  // A stage starts where the one before it ends, in this chain or not: a level another chain
  // reaches deeper leaves this one a gap, which its row shows.
  const fromBefore = (
    prior: { stage: number; label: string } | undefined,
    stage: number,
    rowId: string,
  ): SpanEnd => {
    const before = stage - 1
    // The stage before, in no row of this chain, has no word of its own: named by its level.
    const previous = prior?.stage === before ? prior.label : levelLabel(before)
    return {
      label: t('details.hlod.from'),
      value: endOf(before),
      follows: !own(before),
      ...bounds(before),
      hint: HINT_LEFT(waits ?? t('details.hlod.fromPrevious', { previous })),
      scId: `${rowId}.from`,
      onChange: value => setEnd(before, value),
    }
  }

  return rows.map(({ stage, label, hint }, row) => {
    const rowId = row === 0 ? `${id}.object` : `${id}.level.${stage - 1}`
    const rowHint = HINT_LEFT(waits ?? hint)
    const from: SpanEnd =
      row === 0
        ? {
            label: t('details.hlod.from'),
            value: 0,
            disabled: true,
            hint: HINT_LEFT(t('details.hlod.fromCamera')),
          }
        : fromBefore(rows[row - 1], stage, rowId)
    // At any distance, the last stage has no end: it says so where its end would be.
    const last = row === rows.length - 1 && forever
    const to: SpanEnd = last
      ? {
          label: t('details.hlod.to'),
          value: t('details.hlod.infinite'),
          hint: HINT_LEFT(waits ?? endless),
          scId: rowId,
        }
      : {
          label: t('details.hlod.to'),
          value: endOf(stage),
          follows: !own(stage),
          ...bounds(stage),
          hint: rowHint,
          scId: rowId,
          onChange: value => setEnd(stage, value),
        }
    return (
      <SpanField
        key={stage}
        {...EDIT_GESTURE}
        label={label}
        hint={rowHint}
        from={from}
        to={to}
        unit={t('inspector.unit_m')}
        disabled={waits !== null}
        // No end to give back while it reads « infinie »: the range it hides stays as it is.
        onReset={!last && own(stage) ? () => setEnd(stage, null) : undefined}
        actions={eyes && <PreviewButton stage={stage} eyes={eyes} />}
      />
    )
  })
}

/** How long a forced stage's row stays gone before its view is let go: a layer read again. */
const ROW_GONE_MS = 500

/**
 * The scene's HLOD built again from where its stages are set: a row of its own, always in the same
 * place, its button greyed — and saying why — while the build is up to date or one runs, from the
 * click on: a build takes seconds to show in the list, and a second click would start another.
 */
export function RebuildButton({ options }: { options: Options }) {
  const { t } = useTranslation()
  const world = useBuiltWorld(state => state.built)
  const scene = useLevelStore(state => state.path)
  const models = useLevelStore(state => state.level?.actors.some(one => one.kind === 'model'))
  const running = useCompileStore(
    state => newestCompileOf(state.jobs, job => job.source === scene && !isFinal(job)) !== null,
  )
  const [asking, setAsking] = useState(false)
  if (!scene || !models) return null
  const changed =
    world === null || world.stale.length > 0 || world.settings !== JSON.stringify(options)
  const busy = running || asking
  const hint = busy
    ? t('details.hlod.buildRunning')
    : changed
      ? t('details.hlod.rebuildHint')
      : t('details.hlod.builtUpToDate')
  return (
    <PropertyRow label={t('details.hlod.buildRow')}>
      <Button
        {...HINT_LEFT(hint)}
        className="w-full"
        disabled={busy || !changed}
        onClick={() => {
          setAsking(true)
          void runAction('level.buildHlod', { background: true }, 'ui').finally(() =>
            setAsking(false),
          )
        }}
      >
        {t(world === null ? 'details.hlod.build' : 'details.hlod.rebuild')}
      </Button>
    </PropertyRow>
  )
}

/** The scene's stages in Simple: its chain, or the engine's default one while it has none. */
function SceneStages({ options, streamWaits }: { options: Options; streamWaits: string | null }) {
  const { t } = useTranslation()
  const chain = useSceneChain(options)
  const levels = useBuiltLevels()
  const world = useBuiltWorld(state => state.built)
  const fresh = world !== null && world.stale.length === 0
  const waits = stageWaits(t, options, streamWaits)
  // Built, the scene's chain stands in at every stage; else a level no model builds would blank
  // the view. Level 0 is the objects, always there.
  const eyes: StageEyes = {
    actor: null,
    waits: stage =>
      !fresh && Math.max(0, stage - 1) >= Math.max(1, levels)
        ? t('details.hlod.previewNothing')
        : null,
  }
  // A forced stage whose row went — the chain shortened —: its eye went with it, so the view is
  // let go, once the row stays gone: a layer read again leaves the chain short for a moment. One
  // an agent forced past the chain, never a row, stays.
  // An actor's stage is its own rows', never the scene's.
  const forced = useEditorStore(state =>
    state.hlodView.actor === null ? state.hlodView.stage : null,
  )
  const present = forced === 0 || (forced !== null && chain.stages.includes(forced))
  const seen = useRef({ forced, present })
  useEffect(() => {
    const before = seen.current
    if (before.forced !== forced) seen.current = { forced, present }
    else if (present) seen.current = { forced, present }
    if (before.forced !== forced || present || !before.present) return
    const gone = setTimeout(() => act('viewport.showHlodLevel', { level: -1 }, 'ui'), ROW_GONE_MS)
    return () => clearTimeout(gone)
  }, [forced, present])
  return (
    <>
      {streamWaits !== null && (
        // Said where the stages wait on it: Simple holds the way back too.
        <StreamingOffNote surface="panel" onRestore={() => GRID_EDITS.setGrids([])} />
      )}
      {world && world.stale.length > 0 && (
        <SurfaceNote surface="panel">
          {t('details.hlod.builtStale', { count: world.stale.length })}
        </SurfaceNote>
      )}
      <StageRows
        options={options}
        chain={chain}
        rank={0}
        waits={waits}
        id="world.partition"
        endless={t('details.hlod.infiniteHint')}
        eyes={eyes}
      />
      <ToggleField
        label={t('details.hlod.forever')}
        hint={HINT_LEFT(
          waits ?? (chain.broken ? t('details.hlod.chainBroken') : t('details.hlod.foreverHint')),
        )}
        scId="world.partition.forever"
        value={chain.forever}
        disabled={waits !== null || !chain.complete}
        onChange={on => act('level.setHlodForever', { on }, 'ui')}
      />
      <RebuildButton options={options} />
    </>
  )
}

/**
 * How many of the scene's streamed actors load on each of its grids, by rank. Read only where
 * shown: a drag moves actors, never their rules, and counts nothing again.
 */
export function useGridCounts(options: Options): number[] {
  const rules = useLevelStore(
    useShallow(state =>
      (state.level?.actors ?? []).filter(streamedActor).map(one => one.partition),
    ),
  )
  // Keyed on the grids' names and the scene's setting for every object, never the whole
  // options: a drag of a grid's range or cells counts nothing again.
  const names = useGridNames(options)
  const every = options.objectSettings
  return useMemo(() => {
    const built = asBuilt({ objectSettings: every })
    return gridCountsOf(
      names,
      rules.map(rule => built(actorSettingsAmong(rule, names))),
    )
  }, [every, names, rules])
}

/** The scene's loading distances, each with how many of its actors load on it: Expert, unfolded. */
function SceneGrids({ options }: { options: Options }) {
  const counts = useGridCounts(options)
  return (
    <PartitionGrids
      effective={options}
      edits={GRID_EDITS}
      surface="panel"
      countOf={at => counts[at] ?? 0}
    />
  )
}

/** The scene's HLOD, in its Details: Simple, its stages; Expert, its layer and its distances. */
export function ScenePartitionSection() {
  const { t } = useTranslation()
  const options = useScenePartition()
  const mode = usePartitionMode(state => state.mode)
  const waits = streamingWaits(t, options)
  return (
    <PropertySection
      title={t('details.partition.title')}
      defaultOpen={false}
      scId="world.partition"
    >
      <ModeSwitch id="world.partition" />
      {mode === 'simple' ? (
        <SceneStages options={options} streamWaits={waits} />
      ) : (
        <>
          <HlodLayerFileField
            label={t('compile.inspector.objectLayer')}
            hint={waits ?? t('details.partition.defaultLayerHint')}
            value={sceneLayerOf(options)}
            noneLabel={t('details.partition.noLayer')}
            disabled={waits !== null}
            chain
            scId="world.partition.hlodLayer"
            onChange={layer => act('level.setDefaultHlodLayer', { layer }, 'ui')}
          />
          <SceneGrids options={options} />
        </>
      )}
    </PropertySection>
  )
}
