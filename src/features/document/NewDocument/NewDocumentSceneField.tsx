import { useTranslation } from 'react-i18next'
import { fileTitleOf } from '@/features/shell/documents'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { NewDocumentChoiceField } from './NewDocumentChoiceField'

/** The scene a new Level Sequence works with: the one open, or none. */
export type NewSequenceLink = 'open' | 'none'

/**
 * What the field shows picked, and so what the action is told: « None » while no scene file is
 * open — none, or one with no file yet —, whatever was picked.
 */
export const shownLink = (value: NewSequenceLink, scenePath: string | null): NewSequenceLink =>
  scenePath ? value : 'none'

type NewDocumentSceneFieldProps = {
  /** What was picked: the scene open until none is. */
  value: NewSequenceLink
  onChange: (link: NewSequenceLink) => void
}

/**
 * Which scene a new Level Sequence works with, its working scene (`levelSequence.create`'s
 * `scene`): the scene open — its tab then shows that scene's world, and a template is built from
 * its actors — or none, a film of its own on a stage, every camera it needs its own. Changed later
 * in its Details. The open scene's answer follows the scene: none while none is open, checked as
 * one opens while the window is up, unless none was picked.
 */
export function NewDocumentSceneField({ value, onChange }: NewDocumentSceneFieldProps) {
  const { t } = useTranslation()
  const open = useLevelStore(scenePathOf)
  const scene = open ? fileTitleOf(open) : null
  return (
    <NewDocumentChoiceField<NewSequenceLink>
      name="newSequence.scene"
      legend={t('sequenceEditor.link.legend')}
      choices={[
        {
          value: 'open',
          label: scene
            ? t('sequenceEditor.link.open', { scene })
            : t('sequenceEditor.link.openNone'),
          hint: t('sequenceEditor.link.openHint'),
          refused: scene ? undefined : t('sequenceEditor.link.openRefused'),
        },
        {
          value: 'none',
          label: t('sequenceEditor.link.none'),
          hint: t('sequenceEditor.link.noneHint'),
        },
      ]}
      value={shownLink(value, open)}
      onChange={onChange}
    />
  )
}
