import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import type { IconButtonProps } from '@pasquelin/panels'
import { ToolButton } from '@/components/ToolButton'
import { TIP_BOTTOM, TIP_RIGHT } from '@/helpers/tooltip'
import { useEditorHeld } from './editorHeld'
import { PANELS_ONCE, panelHeldHintKey, panelSpec } from './panels'

/**
 * The button the chassis draws — a rail icon, or a panel's close — in the studio's own language.
 *
 * The library hands it `IconButtonProps` and knows nothing of tooltips; this is where the rule
 * that every button explains its action is met. `acts` is what tells the two apart: a rail icon
 * toggles a panel and tips to its right, a close button acts and tips below.
 *
 * A rail icon is greyed while the editor is held, loading or with no project (`editorHeld`): no
 * panel has anything to show then, and its tooltip says what to do first. With no project, what
 * the editor says stays within reach (`panelHeldHintKey`).
 */
export function ShellPanelButton({
  icon,
  label,
  active,
  accented,
  acts,
  onClick,
  // The ghost the drag carries is `aria-hidden`, and the chassis takes its button out of the tab
  // order for it. Dropped, the reader tabs into a button nobody can see.
  tabIndex,
}: IconButtonProps) {
  const { t } = useTranslation()
  const held = useEditorHeld()
  // The chassis names a rail icon's panel by its title alone. Only the no-project hint reads it:
  // the other states spare every rail icon a pass over every panel's title.
  const panel =
    held === 'noProject' ? PANELS_ONCE.find(id => t(panelSpec(id).title) === label) : undefined
  // A close button stays: nothing is open while the editor is held, and a panel open says so.
  const heldKey = acts === true ? null : panelHeldHintKey(panel, held)

  return (
    <ToolButton
      // `mdiClose` rather than the glyph the library draws for itself: the studio spends one
      // shape per meaning, and this one is already the close of every dialog and every tab.
      icon={acts === true ? mdiClose : undefined}
      label={acts === true ? t('panels.closePanel') : label}
      description={heldKey === null ? undefined : t(heldKey)}
      disabled={heldKey !== null}
      tooltip={acts === true ? TIP_BOTTOM : TIP_RIGHT}
      variant={acts === true ? 'header' : 'bar'}
      active={active}
      accented={accented}
      acts={acts}
      onClick={onClick}
      tabIndex={tabIndex}
      iconSize={acts === true ? undefined : 22}
      className={acts === true ? undefined : 'size-(--sc-rail-button) rounded-(--radius-sc-md)'}
    >
      {acts === true ? undefined : icon}
    </ToolButton>
  )
}
