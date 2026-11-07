import {
  mdiAlignHorizontalCenter,
  mdiAlignHorizontalLeft,
  mdiAlignHorizontalRight,
  mdiAlignVerticalBottom,
  mdiAlignVerticalCenter,
  mdiAlignVerticalTop,
  mdiDistributeHorizontalCenter,
  mdiDistributeVerticalCenter,
  mdiRayStartEnd,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { SubmenuRow } from '@/components/SubmenuRow'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { useSubmenus } from '@/hooks/useSubmenus'
import { ALIGN_HOWS, ALIGN_LEAST, ALIGN_SHORTCUTS, type AlignHow } from '../materialGraphAlign'

/** Each « how » as its row draws it: its glyph, its words and what it does. */
const ALIGN_ROWS: Record<AlignHow, { icon: string; label: string; hint: string }> = {
  top: { icon: mdiAlignVerticalTop, label: 'material.alignTop', hint: 'material.alignTopHint' },
  middle: {
    icon: mdiAlignVerticalCenter,
    label: 'material.alignMiddle',
    hint: 'material.alignMiddleHint',
  },
  bottom: {
    icon: mdiAlignVerticalBottom,
    label: 'material.alignBottom',
    hint: 'material.alignBottomHint',
  },
  left: {
    icon: mdiAlignHorizontalLeft,
    label: 'material.alignLeft',
    hint: 'material.alignLeftHint',
  },
  center: {
    icon: mdiAlignHorizontalCenter,
    label: 'material.alignCenter',
    hint: 'material.alignCenterHint',
  },
  right: {
    icon: mdiAlignHorizontalRight,
    label: 'material.alignRight',
    hint: 'material.alignRightHint',
  },
  distributeH: {
    icon: mdiDistributeHorizontalCenter,
    label: 'material.distributeH',
    hint: 'material.distributeHHint',
  },
  distributeV: {
    icon: mdiDistributeVerticalCenter,
    label: 'material.distributeV',
    hint: 'material.distributeVHint',
  },
  straighten: {
    icon: mdiRayStartEnd,
    label: 'material.straighten',
    hint: 'material.straightenHint',
  },
}

type MaterialAlignMenuProps = {
  /** The nodes picked, the material's own among them; comment boxes do not count. */
  count: number
  onAlign: (how: AlignHow) => void
  /** Closes the whole menu, submenu with it. */
  close: () => void
}

/**
 * « Alignment » on a node's menu, the graph editors' submenu: each row runs `material.alignNodes`
 * through `onAlign`, says its key, and is greyed — with why — while too few nodes are picked.
 */
export function MaterialAlignMenu({ count, onAlign, close }: MaterialAlignMenuProps) {
  const { t } = useTranslation()
  const submenus = useSubmenus()
  const chord = useShortcutLabel()
  const rows = ALIGN_HOWS.map((how): MenuRowSpec => {
    const { icon, label, hint } = ALIGN_ROWS[how]
    const least = ALIGN_LEAST[how]
    const disabled = count < least
    const shortcut = ALIGN_SHORTCUTS[how]
    return {
      key: how,
      label: t(label),
      icon,
      ...(shortcut ? { shortcut: chord(shortcut) } : {}),
      disabled,
      tip: HINT_RIGHT(disabled ? t('material.alignNeeds', { least }) : t(hint)),
      onSelect: done => {
        onAlign(how)
        done()
      },
    }
  })
  return (
    <SubmenuRow
      id="align"
      label={t('material.align')}
      icon={mdiAlignHorizontalLeft}
      submenus={submenus}
    >
      {renderMenuRows(rows, close)}
    </SubmenuRow>
  )
}
