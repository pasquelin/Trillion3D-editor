import type { SequenceRow } from '@/engines/timeline/sequenceBandRows'
import type { Sequence } from '@/model/sequence'
import { SequenceHeadersAnimLane } from './SequenceHeadersAnimLane'
import { SequenceHeadersBinding } from './SequenceHeadersBinding'
import { SequenceHeadersClips } from './SequenceHeadersClips'
import { SequenceHeadersCuts } from './SequenceHeadersCuts'
import { SequenceHeadersEvents } from './SequenceHeadersEvents'
import { SequenceHeadersTrack } from './SequenceHeadersTrack'

export function SequenceHeadersRow({
  path,
  sequence,
  row,
}: {
  path: string
  sequence: Sequence
  row: SequenceRow
}) {
  if (row.kind === 'cuts') return <SequenceHeadersCuts path={path} row={row} />
  if (row.kind === 'events') return <SequenceHeadersEvents path={path} row={row} />
  if (row.kind === 'clips') return <SequenceHeadersClips path={path} row={row} />
  if (row.kind === 'binding')
    return <SequenceHeadersBinding path={path} sequence={sequence} row={row} />
  if (row.kind === 'animLane') return <SequenceHeadersAnimLane path={path} row={row} />
  return <SequenceHeadersTrack path={path} row={row} />
}
