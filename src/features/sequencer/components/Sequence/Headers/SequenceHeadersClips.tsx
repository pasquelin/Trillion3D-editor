import { mdiFilmstripBoxMultiple, mdiMusicNotePlus } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { nameOf } from '@shared/domain/folder'
import { act } from '@/core/actions/registry'
import type { ClipRow } from '@/engines/timeline/sequenceBandRows'
import { FilePicture } from '@/features/content/FilePicture'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import type { AssetKind } from '@/model/project'
import { sequenceName } from '@/model/sequence'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { SequenceHeaderCell, SequenceHeaderTitle } from './SequenceHeaderCell'
import { SequenceHeadersPicker } from './SequenceHeadersPicker'

type ClipTrack = {
  testId: string
  kind: AssetKind
  named: (file: string) => string
  icon: string
  title: string
  label: string
  hint: string
  /** Why its menu is greyed: the project has nothing to lay. */
  emptyKey: string
  action: string
  /** The input of `action` that names the file laid. */
  input: string
}

const CLIP_TRACKS: Record<ClipRow['id'], ClipTrack> = {
  audio: {
    testId: 'sequence-audio',
    kind: 'audio',
    named: nameOf,
    icon: mdiMusicNotePlus,
    title: 'sequencer.audio',
    label: 'sequencer.addAudio',
    hint: 'sequencer.addAudioHint',
    emptyKey: 'sequencer.noSound',
    action: 'levelSequence.addAudio',
    input: 'sound',
  },
  sub: {
    testId: 'sequence-subs',
    kind: 'levelSequence',
    named: sequenceName,
    icon: mdiFilmstripBoxMultiple,
    title: 'sequencer.subs',
    label: 'sequencer.addSub',
    hint: 'sequencer.addSubHint',
    emptyKey: 'sequencer.noOtherSequence',
    action: 'levelSequence.addSub',
    input: 'sequence',
  },
}

/** The Audio and Subsequences tracks: the project's files of that kind, one put at the head. */
export function SequenceHeadersClips({ path, row }: { path: string; row: ClipRow }) {
  const { t } = useTranslation()
  const track = CLIP_TRACKS[row.id]
  // A sequence never plays inside itself.
  const files = useProjectAssets(track.kind).filter(file => file !== path)

  return (
    <TimelineRow height={row.height} data-testid={track.testId}>
      <SequenceHeaderTitle>{t(track.title)}</SequenceHeaderTitle>
      <SequenceHeaderCell>
        <SequenceHeadersPicker
          icon={track.icon}
          label={t(track.label)}
          description={files.length ? t(track.hint) : t(track.emptyKey)}
          items={files.map(file => ({
            key: file,
            label: track.named(file),
            hint: file,
            picture: <FilePicture path={file} />,
          }))}
          onPick={file => act(track.action, { path, [track.input]: file })}
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
