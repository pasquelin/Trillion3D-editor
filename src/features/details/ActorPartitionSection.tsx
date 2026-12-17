import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { act } from '@/core/actions/registry'
import { ownGesture } from '@/core/gesture'
import {
  asBuilt,
  everyObjectOf,
  gridNamesOf,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from '@/features/compile/hlodModel'
import { stageEnd } from '@/features/compile/hlodStages'
import {
  ALWAYS,
  distanceText,
  FOREVER,
  gridIn,
  streamingWaits,
  visibleChoices,
  visibleOf,
  visiblePatch,
} from '@/features/compile/loadingDistances'
import { ObjectPartitionFields } from '@/features/compile/ObjectPartitionFields'
import { SurfaceNote } from '@/features/compile/surfaceParts'
import { HlodLayerFileField } from '@/features/hlod/HlodLayerFileField'
import { layerNameOf } from '@/features/hlod/layerFamily'
import { useBuiltWorld } from '@/features/level/builtWorld'
import { usePartitionMode } from '@/features/level/partitionMode'
import {
  actorSettingsOf,
  partitionRefusalOf,
  sceneLayerOf,
  useScenePartition,
} from '@/features/level/partitionRule'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { Actor } from '@/model/level'
import { useDetailsTargets } from './detailsTargets'
import { sameValues } from '@/helpers/objects'
import {
  ModeSwitch,
  StageRows,
  stageWaits,
  useGridCounts,
  useSceneChain,
  type StageEyes,
  RebuildButton,
  type StageRowsProps,
} from './ScenePartitionSection'
import { useStandIns } from './useStandIns'

/**
 * An actor's HLOD: Simple, how far it is seen and the stages it goes through; Expert, every
 * setting the engine has for it. Folded, and its fields drawn only unfolded: most actors keep the
 * defaults, and a selection of hundreds redraws at each step of a drag.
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
  const { t } = useTranslation()
  const mode = usePartitionMode(state => state.mode)
  const options = useScenePartition()
  const { ids, actors } = useDetailsTargets(actor)
  const settings = useMemo(
    () => actors.map(one => actorSettingsOf(one.partition, options)),
    [actors, options],
  )
  const own = actorSettingsOf(actor.partition, options)
  const differ = (read: (settings: ObjectSettings) => unknown) =>
    settings.some(one => !sameValues(read(one), read(own)))
  const set = (patch: ObjectPatch) => act('level.setActorPartition', { ids, ...patch }, 'ui')
  const refused = partitionRefusalOf(actors)
  const refusal = refused && t(`details.partition.refused.${refused}`)
  const sceneLayer = sceneLayerOf(options)
  const hlodWaits = streamingWaits(t, options)
  // What greys a row the HLOD alone decides: the build leaving the actor out, said first.
  const blocked = refusal ?? hlodWaits

  return (
    <>
      <ModeSwitch id="actor.partition" />
      {mode === 'simple' ? (
        <ActorSimpleFields
          options={options}
          own={own}
          differ={differ}
          waits={blocked}
          set={set}
          // One actor's stand-in at a time: the engine shows one cell.
          eyesOf={ids.length === 1 ? actor : null}
        />
      ) : (
        <ObjectPartitionFields
          effective={options}
          own={own}
          id="actor.partition"
          refusal={refusal}
          layer={
            <HlodLayerFileField
              label={t('compile.inspector.objectLayer')}
              hint={blocked ?? t('details.partition.layerHint')}
              value={own.hlodLayer}
              mixed={differ(one => one.hlodLayer)}
              noneLabel={
                sceneLayer
                  ? t('details.partition.sceneLayer', { name: layerNameOf(sceneLayer) })
                  : t('details.partition.noLayer')
              }
              disabled={blocked !== null}
              chain
              scId="actor.partition.hlodLayer"
              onChange={hlodLayer => set({ hlodLayer })}
            />
          }
          hlodWaits={hlodWaits}
          differ={differ}
          set={set}
        />
      )}
    </>
  )
}

type ActorSimpleFieldsProps = {
  options: Options
  own: ObjectSettings
  differ: (read: (settings: ObjectSettings) => unknown) => boolean
  /** What greys the choice, said first: the build leaving the actor out, loading by zones off. */
  waits: string | null
  set: (patch: ObjectPatch) => void
  /** The actor whose stand-in the stages' eyes show; none for several selected. */
  eyesOf: Actor | null
}

/** What « Visible up to » sets, and gives back: the actor follows the scene again. */
const VISIBLE_FIELDS = [
  'includeInHlod',
  'spatiallyLoaded',
  'runtimeGrid',
] satisfies (keyof ObjectPatch)[]
const VISIBLE_RESET: ObjectPatch = Object.fromEntries(VISIBLE_FIELDS.map(field => [field, null]))

/**
 * Simple: « Visible up to » — a distance and no stand-in, or the HLOD out to its chain's last
 * stage, the actor's own layer's, else the scene's, on the actor's own grid — then, through the
 * HLOD, the stages it goes through: the scene's rows, its chain's on its grid, said shared with
 * every object on that grid. Its own component, so only Simple reads a chain of layers.
 */
function ActorSimpleFields({ options, own, differ, waits, set, eyesOf }: ActorSimpleFieldsProps) {
  const { t, i18n } = useTranslation()
  const chain = useSceneChain(options, own.hlodLayer)
  const every = everyObjectOf(options)
  const shown = asBuilt(options)
  const choose = ownGesture(set)
  const visible = (one: ObjectSettings) => visibleOf(shown(one), options)
  const value = differ(visible) ? null : visible(own)
  // Each grid has stage ends of its own: held, the HLOD runs on the actor's grid; picked, it
  // puts the actor back on the main one. Actors held on different grids have no one end.
  const names = gridNamesOf(options)
  const gridOf = (one: ObjectSettings) => gridIn(shown(one), names)
  const grid = value !== FOREVER ? 0 : differ(gridOf) ? null : (gridOf(own) ?? 0)
  // Its chain's stages, once the actors go through the HLOD all on one chain and one grid.
  const sameChain = !differ(one => one.hlodLayer ?? sceneLayerOf(options))
  return (
    <>
      <SelectField<string>
        label={t('details.hlod.visible')}
        value={value}
        unnamedLabel={t('details.multipleValues')}
        options={visibleChoices(
          t,
          options,
          // The HLOD goes on at any distance only when its chain's last stage does; actors going
          // through different chains, or one still read or broken, have no end to say.
          !sameChain || grid === null || !chain.complete
            ? t('details.hlod.withModels')
            : chain.forever
              ? t('details.hlod.always')
              : t('details.hlod.untilLast', {
                  distance: distanceText(
                    t,
                    stageEnd(options, chain.end, grid, chain.layers),
                    i18n.language,
                  ),
                }),
          { always: value === ALWAYS, language: i18n.language },
        )}
        hint={HINT_LEFT(waits ?? t('details.hlod.visibleHint'))}
        disabled={waits !== null}
        scId="actor.partition.visible"
        resettable
        onReset={
          value === null || VISIBLE_FIELDS.some(field => own[field] !== null)
            ? () => choose(VISIBLE_RESET)
            : undefined
        }
        onChange={value => choose(visiblePatch(value, every, options))}
      />
      {/* Left out of the build, or loading by zones off, it goes through no stage. */}
      {waits === null && value === FOREVER && grid !== null && sameChain && (
        <ActorStages options={options} chain={chain} rank={grid} eyesOf={eyesOf} />
      )}
      {/* Its stages are the scene's: changed here, they are built again from here too. */}
      <RebuildButton options={options} />
    </>
  )
}

/**
 * The eyes of one actor's stages: its stand-in at that stage, alone, on the cell of the scene's
 * built HLOD holding it. Greyed, saying why, where it has none: the scene not built, built before
 * it changed, the actor not in it (a hand-placed mesh, an animated one, one added since), or no
 * cell of it at that stage.
 */
function useActorEyes(actor: Actor | null): StageEyes | undefined {
  const { t } = useTranslation()
  const world = useBuiltWorld(state => state.built)
  const inWorld = actor !== null && world !== null && world.actors.includes(actor.id)
  const fresh = world !== null && world.stale.length === 0
  const levels = useStandIns(inWorld && fresh ? actor.id : null)
  if (!actor) return undefined
  return {
    actor: actor.id,
    waits: stage => {
      if (world === null) return t('details.hlod.previewNotBuilt')
      if (!inWorld) return t('details.hlod.previewOutside')
      if (!fresh) return t('details.hlod.previewStale')
      return levels.includes(Math.max(0, stage - 1)) ? null : t('details.hlod.previewNoStage')
    },
  }
}

/** The stages an actor goes through, its grid's: shared, so said with how many objects take them. */
function ActorStages({
  options,
  chain,
  rank,
  eyesOf,
}: Omit<StageRowsProps, 'waits' | 'id' | 'endless' | 'eyes'> & { eyesOf: Actor | null }) {
  const { t } = useTranslation()
  const counts = useGridCounts(options)
  const eyes = useActorEyes(eyesOf)
  return (
    <>
      <SurfaceNote surface="panel">
        {t('details.hlod.sharedStages', { count: counts[rank] ?? 0 })}
      </SurfaceNote>
      <StageRows
        options={options}
        chain={chain}
        rank={rank}
        waits={stageWaits(t, options, null)}
        id="actor.partition"
        endless={t('details.hlod.infiniteHintActor')}
        eyes={eyes}
      />
    </>
  )
}
