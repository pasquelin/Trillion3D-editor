import { useTranslation } from 'react-i18next'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { Sequence } from '@/model/sequence'
import { useSequenceEditorView } from '@/stores/sequenceEditor'
import { usePickedSpawn } from '../../../pickedSpawn'
import { useActedScene } from '../../../workingScene'
import { SequenceActionsTransport } from './SequenceActionsTransport'
import { runSequenceTool, runSequenceToolMode, sequenceTools } from './sequenceTools'

const NO_IDS: readonly string[] = []

export type SequenceActionsProps = {
  path: string
  sequence: Sequence
  /** The band's width, which « whole sequence » fits the range into. */
  bandWidth: () => number
}

/**
 * The transport and the tools of a Level Sequence, on its title bar: back to the start, play, the
 * timecode, then what acts on the band.
 */
export function SequenceActions({ path, sequence, bandWidth }: SequenceActionsProps) {
  const { t } = useTranslation()
  const curves = useSequenceEditorView(path, view => view.curves)
  const curveView = useSequenceEditorView(path, view => view.curveView)
  const autoKey = useSequenceEditorView(path, view => view.autoKey)
  // It binds and keys the actors of the scene its tab shows, none while it shows its own stage.
  const selection = useActedScene(path, scene => scene?.selection ?? NO_IDS)
  const sceneShown = useActedScene(path, scene => scene !== null)
  const spawnPicked = usePickedSpawn(path) !== null

  return (
    <>
      <SequenceActionsTransport path={path} fps={sequence.fps} />
      <Toolbar
        orientation="horizontal"
        label={t('sequenceEditor.tools')}
        className="border-none bg-transparent p-0 shadow-none"
        tools={sequenceTools({
          sequence,
          selection,
          sceneShown,
          spawnPicked,
          curves,
          curveView,
          autoKey,
        })}
        onTool={id => runSequenceTool(path, id, bandWidth(), sequence)}
        onMode={(toolId, modeId) => runSequenceToolMode(path, toolId, modeId)}
      />
    </>
  )
}
