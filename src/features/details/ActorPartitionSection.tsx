import { mdiEyeOutline } from '@mdi/js'
import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { ResetButton } from '@/components/ResetButton'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act, runAction } from '@/core/actions/registry'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import {
  ENGINE_CHAIN,
  gridsOf,
  streamingOff,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from '@/features/compile/hlodModel'
import {
  levelFactor,
  levelOwnRange,
  levelRange,
  objectRange,
  withLevelRange,
  withObjectRange,
} from '@/features/compile/hlodStages'
import {
  distanceText,
  FOREVER,
  gridOf,
  MAX_LOADING_RANGE,
  visibleChoices,
  visibleOf,
  visiblePatch,
} from '@/features/compile/loadingDistances'
import { DEFAULT_CHOICE, ObjectPartitionFields } from '@/features/compile/ObjectPartitionFields'
import { PartitionGrids, type GridEdits } from '@/features/compile/PartitionGrids'
import { engineChainIn } from '@/features/hlod/engineChain'
import { hlodLayerDocuments } from '@/features/hlod/hlodLayerDocuments'
import { HlodLayerFileField, layerTitle } from '@/features/hlod/HlodLayerFileField'
import { useLayerChain } from '@/features/hlod/useLayerChain'
import {
  actorSettingsOf,
  entersPartition,
  partitionRefusal,
  sceneLayerOf,
  useScenePartition,
} from '@/features/level/partitionRule'
import { usePartitionMode } from '@/features/level/partitionMode'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { Actor } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { isRecord } from '@shared/guards'
import { sameFieldValue, useDetailsTargets } from './detailsTargets'

/** How many of the scene's actors load on each of its grids, by rank. */
function gridCounts(actors: readonly Actor[], options: Options): number[] {
  const counts = gridsOf(options).map(() => 0)
  if (!counts.length) counts.push(0)
  for (const actor of actors) {
    if (!entersPartition(actor) || partitionRefusal(actor)) continue
    const at = gridOf(actorSettingsOf(actor.partition, options), options)
    if (at !== null) counts[at] = (counts[at] ?? 0) + 1
  }
  return counts
}

const GRID_EDITS: GridEdits = {
  setGrids: grids => act('level.setPartitionGrids', { grids }, 'ui'),
  renameGrid: (from, to) => act('level.renamePartitionGrid', { from, to }, 'ui'),
}

/** The words of the engine's default chain's stages, in Simple; another chain's say their level. */
export const STAGE_NAMES = ['grouped', 'near', 'medium', 'far']

/**
 * The scene's HLOD as Simple reads it: its chain of layers, or the engine's default one while it
 * names none; how many levels; its far end, once read; and whether that end is drawn at any
 * distance (`spatiallyLoaded: false` on the last layer).
 */
function useSceneChain(options: Options) {
  const { paths, complete } = useLayerChain(sceneLayerOf(options))
  const entries = hlodLayerDocuments.useEntries(state => state.entries)
  const last = complete ? (paths.at(-1) ?? null) : null
  return {
    paths,
    complete,
    last,
    levels: paths.length || ENGINE_CHAIN.length,
    forever: last !== null && entries[last]?.value.spatiallyLoaded === false,
  }
}

/** Expert or not, the first row of a section: the same switch for every HLOD section. */
function ModeSwitch({ id }: { id: string }) {
  const { t } = useTranslation()
  const { mode, setMode } = usePartitionMode()
  return (
    <ToggleField
      label={t('details.hlod.expert')}
      hint={HINT_LEFT(t('details.hlod.expertHint'))}
      scId={`${id}.expert`}
      value={mode === 'expert'}
      onChange={on => setMode(on ? 'expert' : 'simple')}
    />
  )
}

/** The look of a stage, once the engine builds a scene's stand-ins: greyed until then. */
function PreviewButton() {
  const { t } = useTranslation()
  return (
    <ToolButton
      icon={mdiEyeOutline}
      label={t('details.hlod.preview')}
      description={t('details.hlod.previewWaits')}
      tooltip={TIP_LEFT}
      variant="header"
      disabled
    />
  )
}

/**
 * The far end of the engine's default chain the scene takes for its own: one already in the
 * project, as an undone choice leaves it, else one made; null when neither could be.
 */
async function engineChainEnd(): Promise<string | null> {
  const listed = await runAction('hlodLayer.list', {}, 'ui')
  const layers = listed.ok && isRecord(listed.data) ? listed.data.layers : null
  const found = Array.isArray(layers) ? engineChainIn(layers) : null
  if (found?.[0]) {
    const taken = await runAction('level.setDefaultHlodLayer', { layer: found[0] }, 'ui')
    return taken.ok ? (found.at(-1) ?? null) : null
  }
  const made = await runAction('hlodLayer.createChain', {}, 'ui')
  const paths = made.ok && isRecord(made.data) ? made.data.paths : null
  const end = Array.isArray(paths) ? paths.at(-1) : null
  return typeof end === 'string' ? end : null
}

/**
 * The scene's stages in Simple: the object itself, then each HLOD level, each out to its range, a
 * stage never nearer than the one before, and the last one out to its range or at any distance.
 * Its layers are the scene's chain, or the engine's default one while it has none.
 */
function SceneStages({ options }: { options: Options }) {
  const { t, i18n } = useTranslation()
  const { paths, complete, last, levels, forever } = useSceneChain(options)
  const busy = useRef(false)
  // What keeps the stages from taking a change: the engine reads them only so.
  const waits = streamingOff(options)
    ? t('compile.inspector.restoreStreamingFirst')
    : options.partitionScheme === 'spatialHash'
      ? t('details.hlod.hashSetOnly')
      : null
  // The engine's chain's stages have names of their own; another chain's say their level.
  const named = paths.length === 0
  const setGrids = (next: Options) => GRID_EDITS.setGrids(gridsOf(next))

  // The last layer at any distance is a setting of its file: taken back from the project, or made,
  // as the engine's chain when the scene has none, then saved at once — unless its tab holds
  // changes of its own, saved there.
  const setForever = async (on: boolean) => {
    if (busy.current || !complete) return
    busy.current = true
    try {
      let path = last
      if (path === null) path = await engineChainEnd()
      if (path === null) return
      const read = await runAction('hlodLayer.get', { path }, 'ui')
      const dirty = read.ok && isRecord(read.data) && read.data.dirty === true
      const settings = { spatiallyLoaded: on ? false : null }
      const done = await runAction('hlodLayer.update', { path, settings, open: false }, 'ui')
      if (done.ok && !dirty) await runAction('hlodLayer.save', { path }, 'ui')
    } finally {
      busy.current = false
    }
  }

  const stage = (level: number) => {
    const word = STAGE_NAMES[level] ?? 'far'
    const name = paths[level] ? layerTitle(paths[level]) : ''
    return {
      label: named
        ? t(`details.hlod.stages.${word}`)
        : t('details.hlod.stages.level', { level: level + 1 }),
      hint: t(named ? `details.hlod.stageHints.${word}` : 'details.hlod.stageHints.level', {
        factor: levelFactor(level),
        name,
      }),
    }
  }

  return (
    <>
      <NumberField
        {...EDIT_GESTURE}
        label={t('details.hlod.stages.object')}
        hint={HINT_LEFT(waits ?? t('details.hlod.stageHints.object'))}
        value={objectRange(options)}
        min={1}
        max={MAX_LOADING_RANGE}
        step={1}
        disabled={waits !== null}
        scId="world.partition.object"
        onReset={
          'loadingRange' in (gridsOf(options)[0] ?? {})
            ? () => setGrids(withObjectRange(options, null))
            : undefined
        }
        onChange={value => setGrids(withObjectRange(options, value))}
        actions={<PreviewButton />}
      />
      {Array.from({ length: levels }, (_, level) => {
        const { label, hint } = stage(level)
        const before = level === 0 ? objectRange(options) : levelRange(options, level - 1)
        // At any distance, the last stage has a start and no end: it reads so, not as a greyed end.
        if (level === levels - 1 && forever)
          return (
            <PropertyRow key={level} label={label} actions={<PreviewButton />}>
              {t('details.hlod.foreverFrom', { distance: distanceText(t, before, i18n.language) })}
            </PropertyRow>
          )
        return (
          <NumberField
            key={level}
            {...EDIT_GESTURE}
            label={label}
            hint={HINT_LEFT(waits ?? hint)}
            value={levelRange(options, level)}
            min={before}
            max={MAX_LOADING_RANGE}
            step={1}
            disabled={waits !== null}
            scId={`world.partition.level.${level}`}
            onReset={
              levelOwnRange(options, level) === null
                ? undefined
                : () => setGrids(withLevelRange(options, level, null))
            }
            onChange={value => setGrids(withLevelRange(options, level, value))}
            actions={<PreviewButton />}
          />
        )
      })}
      <ToggleField
        label={t('details.hlod.forever')}
        hint={HINT_LEFT(waits ?? t('details.hlod.foreverHint'))}
        scId="world.partition.forever"
        value={forever}
        disabled={waits !== null || !complete}
        onChange={on => void setForever(on)}
      />
    </>
  )
}

/** The scene's HLOD, in its Details: Simple, its stages; Expert, its layer and its distances. */
export function ScenePartitionSection() {
  const { t } = useTranslation()
  const options = useScenePartition()
  const mode = usePartitionMode(state => state.mode)
  const actors = useLevelStore(state => state.level?.actors)
  const counts = useMemo(() => gridCounts(actors ?? [], options), [actors, options])
  return (
    <PropertySection
      title={t('details.partition.title')}
      defaultOpen={false}
      scId="world.partition"
    >
      <ModeSwitch id="world.partition" />
      {mode === 'simple' ? (
        <SceneStages options={options} />
      ) : (
        <>
          <HlodLayerFileField
            label={t('details.partition.defaultLayer')}
            hint={t('details.partition.defaultLayerHint')}
            value={sceneLayerOf(options)}
            noneLabel={t('details.partition.noLayer')}
            chain
            scId="world.partition.hlodLayer"
            onChange={layer => act('level.setDefaultHlodLayer', { layer }, 'ui')}
          />
          <PartitionGrids
            effective={options}
            edits={GRID_EDITS}
            surface="panel"
            countOf={at => counts[at] ?? 0}
          />
        </>
      )}
    </PropertySection>
  )
}

/**
 * An actor's HLOD: Simple, how far it is seen; Expert, every setting the engine has for it. Folded,
 * and its fields drawn only unfolded: most actors keep the defaults, and a selection of hundreds
 * redraws at each step of a drag.
 */
export function ActorPartitionSection({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  return (
    <PropertySection
      title={t('details.partition.title')}
      defaultOpen={false}
      scId="actor.partition"
    >
      <ActorPartitionFields actor={actor} />
    </PropertySection>
  )
}

/** The fields, written to every actor selected. */
function ActorPartitionFields({ actor }: { actor: Actor }) {
  const { t, i18n } = useTranslation()
  const mode = usePartitionMode(state => state.mode)
  const options = useScenePartition()
  const { ids, actors } = useDetailsTargets(actor)
  const settings = useMemo(
    () => actors.map(one => actorSettingsOf(one.partition, options)),
    [actors, options],
  )
  const own = actorSettingsOf(actor.partition, options)
  const differ = (read: (settings: ObjectSettings) => unknown) =>
    settings.some(one => !sameFieldValue(read(one), read(own)))
  const set = (patch: ObjectPatch) => act('level.setActorPartition', { ids, ...patch }, 'ui')
  const refused = actors.map(partitionRefusal).find(reason => reason !== null) ?? null
  const refusal = refused && t(`details.partition.refused.${refused}`)
  const sceneLayer = sceneLayerOf(options)
  const visible = (one: ObjectSettings) => visibleOf(one, options)
  const chain = useSceneChain(options)

  return (
    <>
      <ModeSwitch id="actor.partition" />
      {mode === 'simple' ? (
        <SelectField<string>
          label={t('details.hlod.visible')}
          value={differ(visible) ? null : visible(own) || DEFAULT_CHOICE}
          unnamedLabel={t('details.multipleValues')}
          options={visibleChoices(
            t,
            options,
            // The HLOD goes on at any distance only when the scene's last stage does.
            chain.forever
              ? t('details.hlod.always')
              : t('details.hlod.untilLast', {
                  distance: distanceText(t, levelRange(options, chain.levels - 1), i18n.language),
                }),
            i18n.language,
          ).map(({ value, label }) => ({ value: value || DEFAULT_CHOICE, label }))}
          hint={HINT_LEFT(
            refusal ??
              (streamingOff(options)
                ? t('compile.inspector.restoreStreamingFirst')
                : t('details.hlod.visibleHint')),
          )}
          disabled={refusal !== null || streamingOff(options)}
          scId="actor.partition.visible"
          actions={
            <ResetButton
              onReset={
                differ(visible) ||
                (own.includeInHlod ?? own.runtimeGrid ?? own.spatiallyLoaded) !== null
                  ? () => ownGesture(set)(visiblePatch(FOREVER))
                  : undefined
              }
            />
          }
          onChange={value => ownGesture(set)(visiblePatch(value === DEFAULT_CHOICE ? '' : value))}
        />
      ) : (
        <ObjectPartitionFields
          effective={options}
          own={own}
          id="actor.partition"
          refusal={refusal}
          // A scene naming no layer builds the engine's default chain, as the Simple stages show.
          hlod={{ open: true }}
          layer={
            <HlodLayerFileField
              label={t('compile.inspector.objectLayer')}
              hint={t('details.partition.layerHint')}
              value={own.hlodLayer}
              mixed={differ(one => one.hlodLayer)}
              noneLabel={
                sceneLayer
                  ? t('details.partition.sceneLayer', { name: layerTitle(sceneLayer) })
                  : t('details.partition.noLayer')
              }
              disabled={refusal !== null}
              chain
              scId="actor.partition.hlodLayer"
              onChange={hlodLayer => set({ hlodLayer })}
            />
          }
          differ={differ}
          set={set}
        />
      )}
    </>
  )
}
