import { mdiSelectionDrag, mdiSprout, mdiTerrain } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { MenuRow } from '@/components/MenuRow'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { act } from '@/core/actions/registry'
import { HINT_RIGHT, tipFor } from '@/helpers/tooltip'
import { EDITOR_MODES, useEditorStore, type EditorMode } from '@/stores/editor'

const MODE_ICONS: Record<EditorMode, string> = {
  select: mdiSelectionDrag,
  landscape: mdiTerrain,
  foliage: mdiSprout,
}

/**
 * The editor mode dropdown (`editor.setMode`), which the studio has no equivalent of. Laid in the
 * snap bar's own vocabulary — a value that opens its menu, like the camera speed — and first: it
 * decides what every tool of the column does.
 */
export function ViewportModeControl() {
  const { t } = useTranslation()
  const mode = useEditorStore(state => state.mode)

  return (
    <ToggleMenu
      icon={MODE_ICONS[mode]}
      scId="snapBar.mode"
      label={t('viewport.modeName')}
      description={t('viewport.mode')}
      tooltip={tipFor('horizontal')}
      value={t(`viewport.editorModes.${mode}`)}
      widest={EDITOR_MODES.map(one => t(`viewport.editorModes.${one}`)).reduce((longest, label) =>
        label.length > longest.length ? label : longest,
      )}
      valueName={t('viewport.modeName')}
      rowCount={EDITOR_MODES.length}
      rows={close => (
        <div role="menu" aria-label={t('viewport.modeName')} className="flex flex-col">
          {EDITOR_MODES.map(one => (
            <MenuRow
              key={one}
              label={t(`viewport.editorModes.${one}`)}
              icon={MODE_ICONS[one]}
              checked={one === mode}
              tick="one-of"
              tip={HINT_RIGHT(t(`viewport.editorModeHints.${one}`))}
              onSelect={() => {
                act('editor.setMode', { mode: one }, 'ui')
                close()
              }}
            />
          ))}
        </div>
      )}
    />
  )
}
