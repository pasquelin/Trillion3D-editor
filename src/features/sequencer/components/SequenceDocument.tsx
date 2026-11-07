import { PanelHeader } from '@pasquelin/panels'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import type { CommandScope } from '@shared/domain/command'
import { sequenceRows, type ActorName } from '@/engines/timeline/sequenceBandRows'
import { actorsById } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import type { Sequence } from '@/model/sequence'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { useDocumentKeys, type DocumentKeys } from '@/hooks/useDocumentKeys'
import { useFileDocument } from '@/hooks/useFileDocument'
import { useSequencePreview } from '@/hooks/useSequencePreview'
import { useFrontPath } from '@/features/shell/documents'
import { useLevelStore } from '@/stores/level'
import { useSequencerView } from '@/stores/sequencer'
import { holdAutoKey } from '../autoKey'
import { sequenceDocuments } from '../sequenceDocuments'
import { setPlaying } from '../sequencePlayback'
import { SequenceActions } from './Sequence/Actions/SequenceActions'
import { SequenceCanvas } from './Sequence/SequenceCanvas'
import { SequenceCurves } from './Sequence/SequenceCurves'
import { SequenceHeaders } from './Sequence/Headers/SequenceHeaders'

/**
 * The Sequencer's keys while this tab is in front, each the action an agent calls. Its own
 * scope first: S keys here, where the level's S scales.
 */
const KEYS: DocumentKeys = {
  'sequencer.addKey': { action: 'levelSequence.addKey' },
  'sequencer.play': { action: 'levelSequence.play' },
  'sequencer.toStart': { action: 'levelSequence.seek', input: { to: 'start' } },
  'sequencer.toEnd': { action: 'levelSequence.seek', input: { to: 'end' } },
  'sequencer.previousFrame': { action: 'levelSequence.seek', input: { to: 'previousFrame' } },
  'sequencer.nextFrame': { action: 'levelSequence.seek', input: { to: 'nextFrame' } },
  'sequencer.previousKey': { action: 'levelSequence.seek', input: { to: 'previousKey' } },
  'sequencer.nextKey': { action: 'levelSequence.seek', input: { to: 'nextKey' } },
  'sequencer.rangeStart': { action: 'levelSequence.rangeToPlayhead', input: { edge: 'start' } },
  'sequencer.rangeEnd': { action: 'levelSequence.rangeToPlayhead', input: { edge: 'end' } },
  'sequencer.delete': { action: 'levelSequence.deletePicked' },
  'sequencer.keyAuto': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'cubic', tangentMode: 'auto' },
  },
  'sequencer.keyUser': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'cubic', tangentMode: 'user' },
  },
  'sequencer.keyBreak': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'cubic', tangentMode: 'break' },
  },
  'sequencer.keyLinear': { action: 'levelSequence.editKeys', input: { interpolation: 'linear' } },
  'sequencer.keyConstant': {
    action: 'levelSequence.editKeys',
    input: { interpolation: 'constant' },
  },
}

const SCOPES: readonly CommandScope[] = ['sequencer']

const NO_NAMES: Readonly<Record<string, string>> = {}

/**
 * What the rows read of the open scene: the name of each actor the sequence binds or cuts to, by
 * id. Flat, so it is compared name by name: a gizmo step leaves it equal, and the band is neither
 * rebuilt nor painted again for an edit that names nothing new.
 */
function namesIn(level: Level | null, sequence: Sequence | null): Readonly<Record<string, string>> {
  if (!level || !sequence || sequence.levelId !== level.id) return NO_NAMES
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

/**
 * A Level Sequence in the Sequencer, docked under the viewport it previews — a sequencer
 * tab on AI Desktop Studio's timeline: the transport and the tools on the title bar, the header
 * column and the band. What is edited of them stands in Details (`SequenceDetails`).
 */
export function SequenceDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const band = useRef<HTMLDivElement>(null)
  const file = useFileDocument({
    path,
    documents: sequenceDocuments,
    kind: 'levelSequence',
    messages: {
      loadFailed: t('sequencer.loadFailed'),
      invalid: t('sequencer.invalid'),
      writeFailed: t('sequencer.writeFailed'),
    },
  })
  const sequence = file.value
  const named = useLevelStore(useShallow(state => namesIn(state.level, sequence)))
  const expandedList = useSequencerView(path, view => view.expanded)
  const curves = useSequencerView(path, view => view.curves)
  const front = useFrontPath('levelSequence') === path

  useDocumentKeys(front && sequence !== null, path, SCOPES, KEYS)
  // The clock stops with its tab: nothing is left playing a sequence nobody sees.
  useEffect(() => () => setPlaying(path, false), [path])
  useEffect(() => holdAutoKey(), [])

  const nameOf = useCallback<ActorName>(id => named[id] ?? null, [named])
  const rowsOf = useCallback(
    (shown: Sequence) => sequenceRows(shown, nameOf, new Set(expandedList)),
    [nameOf, expandedList],
  )
  const rows = useMemo(() => (sequence ? rowsOf(sequence) : []), [sequence, rowsOf])

  return (
    <>
      <SequenceDocumentPreview path={path} sequence={sequence} />
      {sequence ? (
        <div className="flex size-full min-h-0 flex-col">
          <PanelHeader title={t('sequencer.title')} fillActions>
            <SequenceActions
              path={path}
              sequence={sequence}
              bandWidth={() => band.current?.clientWidth ?? 0}
            />
          </PanelHeader>
          {file.error && (
            <p role="alert" className="text-warning m-0 px-2 text-xs">
              {file.error}
            </p>
          )}
          <div className="flex min-h-0 flex-1">
            <SequenceHeaders path={path} sequence={sequence} rows={rows} />
            <div ref={band} className="min-w-0 flex-1">
              {curves ? (
                <SequenceCurves path={path} sequence={sequence} />
              ) : (
                <SequenceCanvas path={path} sequence={sequence} rows={rows} rowsOf={rowsOf} />
              )}
            </div>
          </div>
        </div>
      ) : (
        <DocumentsMessage message={file.error ?? t('collection.loading')} />
      )}
    </>
  )
}

/**
 * The sequence previewed in the level's viewport. A component of its own: the preview follows the
 * whole level and the head, and the tab around it would otherwise render again on every frame of
 * play and every gizmo step.
 */
function SequenceDocumentPreview({ path, sequence }: { path: string; sequence: Sequence | null }) {
  useSequencePreview(path, sequence)
  return null
}
