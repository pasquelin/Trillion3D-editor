import { useCallback, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import type { CommandScope } from '@shared/domain/command'
import { Crumbs } from '@/components/Crumbs'
import { UnsavedName } from '@/components/UnsavedName'
import { act } from '@/core/actions/registry'
import { useProjectModules } from '@/engine/openProjectModules'
import { sequenceRows, type ActorName } from '@/engines/timeline/sequenceBandRows'
import { actorsById } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { documentStemOf } from '@/model/project'
import type { Sequence } from '@/model/sequence'
import { useUnsavedMark } from '@/features/shell/Document/useUnsavedMark'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { useDocumentKeys, type DocumentKeys } from '@/hooks/useDocumentKeys'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { i18n } from '@/i18n/i18n'
import { documentId, useFrontPath, useSequenceEditorTrail } from '@/features/shell/documents'
import { useSequenceEditorView } from '@/stores/sequenceEditor'
import { bandPicksOf } from '../bandPicks'
import { pickedSpawnOf } from '../pickedSpawn'
import { heldSequence, sequenceDocuments } from '../sequenceDocuments'
import { setPlaying } from '../sequencePlayback'
import { useHeldSequence } from '../useHeldSequence'
import { actedScene, useActedScene } from '../workingScene'
import { SequenceActions } from './Sequence/Actions/SequenceActions'
import { keyTargetNeed } from './Sequence/Actions/sequenceTools'
import { SequenceCanvas } from './Sequence/SequenceCanvas'
import { SequenceCurves } from './Sequence/SequenceCurves'
import { SequenceHeaders } from './Sequence/Headers/SequenceHeaders'

/**
 * The Sequence editor's keys while its sequence's tab is in front, each the action an agent calls. Its
 * own scope first: S keys here, where the level's S scales — never reaching it, though there is
 * nothing to key. Delete takes what is picked of the sequence, else, its tab showing the scene, the
 * scene's selected actors, as on the scene's own tab.
 */
const KEYS: DocumentKeys = {
  'sequenceEditor.addKey': { action: 'levelSequence.addKey', refuses: nothingToKey, keeps: true },
  'sequenceEditor.play': { action: 'levelSequence.play' },
  'sequenceEditor.toStart': { action: 'levelSequence.seek', input: { to: 'start' } },
  'sequenceEditor.toEnd': { action: 'levelSequence.seek', input: { to: 'end' } },
  'sequenceEditor.previousFrame': { action: 'levelSequence.seek', input: { to: 'previousFrame' } },
  'sequenceEditor.nextFrame': { action: 'levelSequence.seek', input: { to: 'nextFrame' } },
  'sequenceEditor.previousKey': { action: 'levelSequence.seek', input: { to: 'previousKey' } },
  'sequenceEditor.nextKey': { action: 'levelSequence.seek', input: { to: 'nextKey' } },
  'sequenceEditor.rangeStart': {
    action: 'levelSequence.rangeToPlayhead',
    input: { edge: 'start' },
  },
  'sequenceEditor.rangeEnd': { action: 'levelSequence.rangeToPlayhead', input: { edge: 'end' } },
  'sequenceEditor.delete': {
    action: 'levelSequence.deletePicked',
    refuses: nothingToDelete,
    passes: deletesInScene,
  },
  'sequenceEditor.keyAuto': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'cubic', tangentMode: 'auto' },
  },
  'sequenceEditor.keyUser': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'cubic', tangentMode: 'user' },
  },
  'sequenceEditor.keyBreak': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'cubic', tangentMode: 'break' },
  },
  'sequenceEditor.keyLinear': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'linear' },
  },
  'sequenceEditor.keyConstant': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'constant' },
  },
}

const SCOPES: readonly CommandScope[] = ['sequenceEditor']

/** The scene the tab of the sequence `path` shows, its working scene open; null on its stage. */
function shownSceneOf(path: string) {
  return actedScene(heldSequence(path)?.levelId ?? null)
}

/**
 * Why S has nothing to key in the sequence `path` (`levelSequence.addKey`), as its tool says: no
 * actor selected in the scene its tab shows, nor one of its own picked. Its key does nothing then.
 */
function nothingToKey(path: string): string | null {
  const scene = shownSceneOf(path)
  if ((scene?.selection.length ?? 0) > 0 || pickedSpawnOf(path)) return null
  return i18n.t(keyTargetNeed(scene !== null))
}

/**
 * Whether nothing of the sequence `path` is picked for Delete: on its band — of what it still holds
 * (`bandPicksOf`) —, nor of its own.
 */
function nothingPicked(path: string): boolean {
  return bandPicksOf(path).length === 0 && !pickedSpawnOf(path)
}

/**
 * Why Delete has nothing to take in the sequence `path` (`levelSequence.deletePicked`): nothing
 * picked on the band, nor an actor of its own. Its row greyed saying so, its key does nothing.
 */
function nothingToDelete(path: string): string | null {
  return nothingPicked(path) ? i18n.t('sequenceEditor.needs.deleteTarget') : null
}

/** Whether Delete is the scene's: nothing of the sequence `path` picked, its tab showing a scene. */
function deletesInScene(path: string): boolean {
  return nothingPicked(path) && shownSceneOf(path) !== null
}

const NO_NAMES: Readonly<Record<string, string>> = {}

/**
 * The band the tracks are drawn in, which « whole sequence » fits the range into: the panel's body
 * holds it, its title row's tools measure it. One Sequence editor at a time.
 */
const band: { current: HTMLDivElement | null } = { current: null }

const bandWidth = (): number => band.current?.clientWidth ?? 0

/**
 * What the rows read of the scene the sequence's tab shows — none on its own stage —: the name of
 * each actor the sequence binds or cuts to, by id — one it does not hold is unresolved, its row says
 * so. Flat, so it is compared name by name: a gizmo step leaves it equal, and the band is neither
 * rebuilt nor painted again for an edit that names nothing new.
 */
function namesIn(level: Level | null, sequence: Sequence | null): Readonly<Record<string, string>> {
  if (!level || !sequence) return NO_NAMES
  const byId = actorsById(level)
  const ids = [
    ...sequence.bindings.map(binding => binding.actorId),
    ...sequence.cuts.map(cut => cut.cameraId),
  ]
  const names: Record<string, string> = {}
  for (const id of ids) {
    const actor = byId.get(id)
    if (actor) names[id] = actor.name
  }
  return names
}

/** The sequence the Sequence editor works on: the one whose tab is open, the last of its trail. */
const useWorkedPath = (): string | null => useSequenceEditorTrail().at(-1) ?? null

/**
 * The Sequence editor, the panel of the band below a sequence's tab, as the reference editor docks it:
 * the header column and the band of the sequence the tab shows. What is edited of them stands in
 * Details (`SequenceDetails`). Shown while that tab is on screen (`panels.ts`); hidden, its
 * sequence stops playing — no Stop is in reach then.
 */
export function SequenceEditorPanel() {
  const path = useWorkedPath()
  // Keyed: another sequence of the trail is another band, its scroll and its keys with it.
  return path ? <SequenceEditorTracks key={path} path={path} /> : null
}

function SequenceEditorTracks({ path }: { path: string }) {
  const { t } = useTranslation()
  // Its tab hears ⌘Z for it: the Sequence editor only reads it.
  const file = useHeldSequence(path, false)
  const sequence = file.value
  const named = useActedScene(
    path,
    useShallow(scene => namesIn(scene?.level ?? null, sequence)),
  )
  const expandedList = useSequenceEditorView(path, view => view.expanded)
  const curves = useSequenceEditorView(path, view => view.curves)
  const front = useFrontPath('levelSequence') === path

  useDocumentKeys(front && sequence !== null, path, SCOPES, KEYS)
  // The clock stops with the Sequence editor: nothing is left playing a sequence nobody can stop.
  useEffect(() => () => setPlaying(path, false), [path])

  const nameOf = useCallback<ActorName>(id => named[id] ?? null, [named])
  // A lane of a module switched off is no row: the audio track while the audio is off.
  const modules = useProjectModules()
  const rowsOf = useCallback(
    (shown: Sequence) => sequenceRows(shown, nameOf, new Set(expandedList), modules),
    [nameOf, expandedList, modules],
  )
  const rows = useMemo(() => (sequence ? rowsOf(sequence) : []), [sequence, rowsOf])

  if (!sequence) return <DocumentsMessage message={file.error ?? t('collection.loading')} />
  return (
    <div className="flex size-full min-h-0 flex-col">
      {file.error && (
        <p role="alert" className="text-warning m-0 px-2 text-xs">
          {file.error}
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <SequenceHeaders path={path} rows={rows} />
        <div ref={band} className="min-w-0 flex-1">
          {curves ? (
            <SequenceCurves path={path} sequence={sequence} />
          ) : (
            <SequenceCanvas path={path} sequence={sequence} rows={rows} rowsOf={rowsOf} />
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The Sequence editor's title row: the breadcrumb of the sequences gone down through to the one shown,
 * then its transport and its tools.
 */
export function SequenceEditorPanelActions() {
  const { t } = useTranslation()
  const trail = useSequenceEditorTrail()
  const path = useWorkedPath()
  return (
    <>
      {/* The way back up is files.open of a crumb's sequence, as an agent goes back up. */}
      <Crumbs
        trail={trail}
        face={crumb => <SequenceCrumb path={crumb} />}
        onPick={crumb => act('files.open', { path: crumb })}
        labels={{
          nav: t('sequenceEditor.trail'),
          hint: t('sequenceEditor.trailHint'),
          here: t('sequenceEditor.trailHere'),
        }}
        tip={HINT_BOTTOM}
        // A deep trail gives way first: the transport and the tools keep their room.
        shrinking
        className="min-w-0 py-0"
      />
      {path && <SequenceEditorTools key={path} path={path} />}
    </>
  )
}

/** The transport and the tools of the sequence shown, once it is read (`SequenceEditorTracks`). */
function SequenceEditorTools({ path }: { path: string }) {
  const sequence = sequenceDocuments.useEntries(state => state.entries[path]?.value ?? null)
  return sequence ? <SequenceActions path={path} sequence={sequence} bandWidth={bandWidth} /> : null
}

/**
 * A crumb of the Sequence editor's trail: the sequence's name with the mark of its unsaved work, as its
 * tab carries it — what the end of the trail asks about.
 */
function SequenceCrumb({ path }: { path: string }) {
  const unsaved = useUnsavedMark(documentId('levelSequence', path))
  return <UnsavedName name={documentStemOf(path)} unsaved={unsaved} />
}
