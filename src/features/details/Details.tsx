import { mdiTuneVariant } from '@mdi/js'
import { memo, useContext, useMemo, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { DropAimContext } from '@/components/AssetDropTarget'
import { cn } from '@/helpers/cn'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL, FIELD_HELP } from '@/components/panelStyles'
import { FavouriteScopeContext, type FavouriteScope } from '@/components/PropertyClipboard'
import { SectionFoldScope } from '@/components/SectionFoldScope'
import { TreeFoldButton } from '@/components/TreeFoldButton'
import { act } from '@/core/actions/registry'
import { actorsById } from '@/model/hierarchy'
import type { Actor } from '@/model/level'
import { samePosesAside } from '@/model/sameButPose'
import { aimAtActors, aimAtLevel, editsModelFile, useLevelStore } from '@/stores/level'
import { anySectionOpen, useSectionFolds } from '@/stores/sectionFolds'
import { ComponentsSection } from './ComponentsSection'
import { useDetailsFavourites } from './detailsSearch'
import { DetailsSearchFrame } from './DetailsSearchFrame'
import { SceneDetails } from './SceneDetails'
import { DetailsTargetsContext, type DetailsTargets } from './detailsTargets'
import { EngineCategorySections, EngineSections } from './EngineSections'
import { ActorSection, DrawingSections, GameplaySections } from './KindSections'
import { ShadowSection } from './ShadowSection'
import { TransformSection } from './TransformSection'

/**
 * The Details panel, drawn as the studio's inspector (`Inspector` › `SceneInspector`): the
 * selection's anchor — the last actor picked — read out section by section in the studio's order,
 * every change an action an agent could run as well.
 *
 * `PANEL_SCROLL` is the studio's own scroller: its end padding is the room the rows' end column
 * bleeds into. Clipped sideways besides: below about 160 px (a zone may be dragged to 140) a row's
 * name, field and two end buttons no longer fit, and the panel must never scroll sideways.
 *
 * `above` is what a file in front says over the actor it leaves editable: a sequence's settings.
 * `alone`, it says it without the actor under it: a mode whose edits are not the actor's (a model's
 * Animation mode, where a motion poses the bones).
 */
export function Details({ above, alone = false }: { above?: ReactNode; alone?: boolean }) {
  const { t } = useTranslation()
  const selection = useLevelStore(state => state.selection)
  const lockedAxes = useLevelStore(state => state.lockedAxes)
  const actor = useLevelStore(anchorOf)
  const targets = useTargetsPoseAside()
  // The anchor with its pose and name aside: Transform alone draws them (« Nom » writes the name
  // at each key), as the Outliner keeps its list while poses change.
  const steady = targets.actors.at(-1)
  const favourites = useFavouriteScope()
  // Taken when a drop starts: what lands after a download lands on these actors alone.
  const aimAtTargets = useMemo(() => () => aimAtActors(aimAtLevel(), targets.ids), [targets.ids])

  const hasLevel = useLevelStore(state => state.level !== null)
  const model = useLevelStore(editsModelFile)

  const picked = !alone && actor && steady
  // Nothing picked: the scene itself is what stands in front.
  if (!picked && !above) {
    if (!hasLevel)
      return <EmptyState icon={mdiTuneVariant} message={t('details.settings.noLevel')} />
    return (
      <DetailsSearchFrame>
        {/* A sky or a picture from the library lands after its download: in this level alone. */}
        <DropAimContext value={aimAtLevel}>
          <SceneDetails />
        </DropAimContext>
      </DetailsSearchFrame>
    )
  }

  const several = targets.ids.length > 1
  return (
    <DetailsSearchFrame favourites={Boolean(picked)}>
      <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
        {above}
        {!alone && actor && steady && (
          <FavouriteScopeContext value={favourites}>
            <DetailsTargetsContext value={targets}>
              <DropAimContext value={aimAtTargets}>
                {/* What the sections below are written to — said over them, not in the bar. */}
                {several && (
                  <p className={cn(FIELD_HELP, 'm-0 px-2 pt-1')}>
                    {t(targets.sameKind ? 'details.multiple' : 'details.multipleKinds', {
                      count: targets.ids.length,
                    })}
                  </p>
                )}
                <TransformSection actor={actor} selection={selection} lockedAxes={lockedAxes} />
                {/* A part of a model: where it stands and what it wears, as its file holds them.
                    What it does in a game, and how the engine draws it there, are the scene's. */}
                {model ? (
                  targets.sameKind && <Drawing actor={steady} />
                ) : (
                  <>
                    {targets.sameKind && (
                      <>
                        <Shadow actor={steady} />
                        {/* The anchor alone, no component tree for several actors: a component
                          carries values of its own, and writing one onto every selected actor
                          would overwrite what each was given. */}
                        {!several && <Components actor={steady} />}
                        <Gameplay actor={steady} />
                        <Drawing actor={steady} />
                        <EngineCategories actor={steady} />
                      </>
                    )}
                    <ActorTags actor={steady} />
                    {targets.sameKind && <Engine actor={steady} />}
                  </>
                )}
              </DropAimContext>
            </DetailsTargetsContext>
          </FavouriteScopeContext>
        )}
      </div>
    </DetailsSearchFrame>
  )
}

// Fed the anchor with its pose and name aside (`useTargetsPoseAside`), they skip a gizmo step and a
// key typed in « Nom »: each redrew some 500 components.
const Shadow = memo(ShadowSection)
const Components = memo(ComponentsSection)
const Gameplay = memo(GameplaySections)
const Drawing = memo(DrawingSections)
const EngineCategories = memo(EngineCategorySections)
const ActorTags = memo(ActorSection)
const Engine = memo(EngineSections)

type LevelSnapshot = ReturnType<typeof useLevelStore.getState>

/** The selection's anchor: the last actor picked. */
function anchorOf(state: LevelSnapshot): Actor | undefined {
  const id = state.selection.at(-1)
  return state.level && id ? actorsById(state.level).get(id) : undefined
}

const NO_TARGETS: DetailsTargets = { ids: [], actors: [], sameKind: true }

/** The reader's favourite properties, as the rows' menus mark them. */
function useFavouriteScope(): FavouriteScope {
  const properties = useDetailsFavourites(state => state.properties)
  return useMemo(
    () => ({
      has: property => properties.includes(property),
      toggle: property => {
        act('details.setFavorite', { property, favorite: !properties.includes(property) }, 'ui')
      },
    }),
    [properties],
  )
}

/** The selected actors, the anchor last, and whether all of them are of its kind. */
function targetsOf(state: LevelSnapshot): DetailsTargets {
  const { level, selection } = state
  if (!level) return NO_TARGETS
  const byId = actorsById(level)
  const actors = selection.flatMap(id => byId.get(id) ?? [])
  const kind = actors.at(-1)?.kind
  return {
    ids: actors.map(one => one.id),
    actors,
    sameKind: actors.every(one => one.kind === kind),
  }
}

/** `targetsOf`, the same object while only their poses and names change — as the anchor below. */
function useTargetsPoseAside(): DetailsTargets {
  const kept = useRef<DetailsTargets>(NO_TARGETS)
  // The question last answered: a store change elsewhere (a held axis, a hover) asks it again.
  const asked = useRef<{ actors?: readonly Actor[]; selection?: readonly string[] }>({})
  return useLevelStore(state => {
    const actors = state.level?.actors
    if (asked.current.actors === actors && asked.current.selection === state.selection)
      return kept.current
    asked.current = { actors, selection: state.selection }
    const next = targetsOf(state)
    if (!samePosesAside(kept.current.actors, next.actors, ['name'])) kept.current = next
    return kept.current
  })
}

/** The Details panel's title row, as the studio's `InspectorActions`: fold or unfold every section. */
export function DetailsActions() {
  // What the sections ANSWER, never a flag that flips: the face is swapped on every selection.
  const panel = useContext(SectionFoldScope)
  const foldable = useSectionFolds(state => panel !== null && anySectionOpen(state, panel))
  const askAllSections = () => {
    if (panel !== null) useSectionFolds.getState().askAllSections(panel)
  }
  return <TreeFoldButton expanded={foldable} onFold={askAllSections} onUnfold={askAllSections} />
}
