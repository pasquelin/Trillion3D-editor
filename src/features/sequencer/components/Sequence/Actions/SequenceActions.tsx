import { useTranslation } from 'react-i18next'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { Sequence } from '@/model/sequence'
import { useLevelStore } from '@/stores/level'
import { useSequencerView } from '@/stores/sequencer'
import { SequenceActionsTransport } from './SequenceActionsTransport'
import { runSequenceTool, sequenceTools } from './sequenceTools'

export type SequenceActionsProps = {
  path: string
  sequence: Sequence
  /** The band's width, which « whole sequence » fits the range into. */
  bandWidth: () => number
}

/**
 * The transport and the tools of a Level Sequence, on its title bar — where ADS's timeline puts
 * the montage's: back to the start, play, the timecode, then what acts on the band.
 */
export function SequenceActions({ path, sequence, bandWidth }: SequenceActionsProps) {
  const { t } = useTranslation()
  const curves = useSequencerView(path, view => view.curves)
  const normalized = useSequencerView(path, view => view.normalized)
  const autoKey = useSequencerView(path, view => view.autoKey)
  const selection = useLevelStore(state => state.selection)
  const levelId = useLevelStore(state => state.level?.id ?? null)
  const inScene = levelId !== null && (sequence.levelId === null || sequence.levelId === levelId)

  return (
    <>
      <SequenceActionsTransport path={path} fps={sequence.fps} />
      <Toolbar
        orientation="horizontal"
        label={t('sequencer.tools')}
        className="border-none bg-transparent p-0 shadow-none"
        tools={sequenceTools({ sequence, selection, inScene, curves, normalized, autoKey })}
        onTool={id => runSequenceTool(path, id, bandWidth(), sequence)}
      />
    </>
  )
}
