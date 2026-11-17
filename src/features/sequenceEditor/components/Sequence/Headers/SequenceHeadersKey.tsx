import { mdiRhombus } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { usToSeconds } from '@shared/domain/time'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { projectModules } from '@/engine/openProjectModules'
import { moduleOn } from '@/engine/projectModules'
import {
  refsAt,
  tracksOfRow,
  type BindingRow,
  type TrackRow,
} from '@/engines/timeline/sequenceBandRows'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { moduleOfTrack, trackName } from '@/model/sequence'
import { sequenceEditorViewOf, useSequenceEditorView } from '@/stores/sequenceEditor'

/**
 * A line's diamond — ADS's subject and channel key: keys the line's tracks at the head, or takes
 * the key standing there off.
 */
export function SequenceHeadersKey({
  path,
  row,
  name,
  disabled = false,
}: {
  path: string
  row: BindingRow | TrackRow
  /** What the line is called, in the button's words. */
  name: string
  disabled?: boolean
}) {
  const { t } = useTranslation()
  // The ANSWER is subscribed to rather than the head, as ADS's subject row does.
  const standing = useSequenceEditorView(path, view => row.keys.includes(view.playhead))
  const tracks = tracksOfRow(row)
  const subject = row.kind === 'binding'
  const actorId = subject ? row.binding.actorId : row.actorId

  const key = (): void => {
    if (standing) {
      // The tracks keyed at the head itself, no other: a track keyed elsewhere has no key to take.
      const { playhead } = sequenceEditorViewOf(path)
      const keyed = refsAt(row, playhead)
      // A line drawn before its key at the head moved has none to take: no refusal to say.
      if (keyed.length === 0) return
      const time = usToSeconds(playhead)
      act('levelSequence.removeKeys', {
        path,
        keys: keyed.map(({ trackId }) => ({ trackId, time })),
      })
      return
    }
    // A track of a module the project switched off stays held, unkeyed: the line keys the others,
    // as « + Track » leaves it out — a band built without the project's word (`sequenceRows`)
    // lists it too.
    const names = tracks.map(trackName)
    const modules = projectModules()
    const on = names.filter(one => moduleOn(modules, moduleOfTrack(one)))
    act('levelSequence.addKey', {
      path,
      actorIds: [actorId],
      properties: on.length > 0 ? on : names,
    })
  }

  const hint = subject
    ? standing
      ? t('animation.unkeySubjectHint')
      : t('animation.keySubjectHint')
    : standing
      ? t('sequenceEditor.unkeyTrackHint')
      : t('sequenceEditor.keyTrackHint')

  return (
    <ToolButton
      icon={mdiRhombus}
      label={standing ? t('animation.unkeySubject', { name }) : t('animation.keySubject', { name })}
      description={hint}
      tooltip={TIP_RIGHT}
      variant="header"
      active={standing}
      disabled={disabled}
      onClick={key}
    />
  )
}
