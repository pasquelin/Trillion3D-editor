import {
  mdiBone,
  mdiBrushVariant,
  mdiRun,
  mdiSelectionDrag,
  mdiSprout,
  mdiTerrain,
  mdiVectorTriangle,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { useSectionMenu } from '@/components/Toolbar/sectionMenu'
import { act } from '@/core/actions/registry'
import { useProjectModules } from '@/engine/openProjectModules'
import { tipFor } from '@/helpers/tooltip'
import { useEditorStore, type EditorMode } from '@/stores/editor'
import { useSectionShown } from '@/stores/toolSections'
import { modeNameOf, modesOf, useEditedKind } from '../documentModes'
import { MODE_SECTIONS } from '../modeSections'

/** Each mode's glyph, by the name it takes in its tab (`modeNameOf`). */
const MODE_ICONS: Record<EditorMode | 'mesh', string> = {
  select: mdiSelectionDrag,
  landscape: mdiTerrain,
  foliage: mdiSprout,
  mesh: mdiVectorTriangle,
  skeleton: mdiBone,
  animation: mdiRun,
  sculpt: mdiBrushVariant,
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
  const kind = useEditedKind()
  const modules = useProjectModules()
  const section = useSectionShown(mode)
  const menu = useSectionMenu({
    // The modes of the tab in front: a scene's, a model's — none of a module switched off.
    modes: modesOf(kind, modules).map(one => {
      const sections = MODE_SECTIONS[one]
      const named = modeNameOf(one, kind)
      const name = t(`viewport.editorModes.${named}`)
      return sections
        ? { id: one, name, sections }
        : {
            id: one,
            name,
            icon: MODE_ICONS[named],
            hint: t(`viewport.editorModeHints.${named}`),
          }
    }),
    mode,
    section,
    label: t('viewport.modeName'),
    pick: (one, picked) => act('editor.setMode', { mode: one, section: picked }, 'ui'),
  })

  return (
    <ToggleMenu
      icon={MODE_ICONS[modeNameOf(mode, kind)]}
      scId="snapBar.mode"
      label={t('viewport.modeName')}
      description={t('viewport.mode')}
      tooltip={tipFor('horizontal')}
      valueName={t('viewport.modeName')}
      {...menu}
    />
  )
}
