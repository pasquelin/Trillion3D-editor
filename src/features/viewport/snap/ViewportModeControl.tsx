import { mdiSelectionDrag, mdiSprout, mdiTerrain } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { useSectionMenu } from '@/components/Toolbar/sectionMenu'
import { act } from '@/core/actions/registry'
import { tipFor } from '@/helpers/tooltip'
import { EDITOR_MODES, useEditorStore, type EditorMode } from '@/stores/editor'
import { useSectionShown } from '@/stores/toolSections'
import { MODE_SECTIONS } from '../modeSections'

const MODE_ICONS: Record<EditorMode, string> = {
  select: mdiSelectionDrag,
  landscape: mdiTerrain,
  foliage: mdiSprout,
}

/**
 * The editor mode dropdown (`editor.setMode`), which the studio has no equivalent of. Laid in the
 * snap bar's own vocabulary — a value that opens its menu, like the camera speed — and first: it
 * decides what every tool of the column does.
 *
 * One level (`useSectionMenu`): a mode whose column comes in sections (`MODE_SECTIONS`) is a
 * heading over one row per section, any other mode one row.
 */
export function ViewportModeControl() {
  const { t } = useTranslation()
  const mode = useEditorStore(state => state.mode)
  const section = useSectionShown(mode)
  const menu = useSectionMenu({
    modes: EDITOR_MODES.map(one => {
      const sections = MODE_SECTIONS[one]
      const name = t(`viewport.editorModes.${one}`)
      return sections
        ? { id: one, name, sections }
        : { id: one, name, icon: MODE_ICONS[one], hint: t(`viewport.editorModeHints.${one}`) }
    }),
    mode,
    section,
    label: t('viewport.modeName'),
    pick: (one, picked) => act('editor.setMode', { mode: one, section: picked }, 'ui'),
  })

  return (
    <ToggleMenu
      icon={MODE_ICONS[mode]}
      scId="snapBar.mode"
      label={t('viewport.modeName')}
      description={t('viewport.mode')}
      tooltip={tipFor('horizontal')}
      valueName={t('viewport.modeName')}
      {...menu}
    />
  )
}
