import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { shortcutLabel, type Signature } from '@shared/domain/shortcut'
import { IS_MAC } from '@/helpers/platform'
import { bindingOf, type CommandId } from '@shared/domain/command'
import { i18n } from '@/i18n/i18n'
import { currentOverrides, useBindingOverrides } from '@/stores/bindings'

/**
 * `shortcutLabel` with the studio's language behind it. A hook rather than a call at each site:
 * the label feeds `useMemo` dependency lists, and a fresh closure per render would rebuild the
 * toolbars of every space on every keystroke.
 */
export function useShortcutLabel(): (signature: Signature | null) => string {
  const { t } = useTranslation()

  return useCallback(signature => shortcutLabel(signature, code => t(`keys.${code}`), IS_MAC), [t])
}

/**
 * A command's key in the active keymap, for a button or a row drawn by React — never written on
 * it, so a key remapped in the settings moves there too. Undefined for no command, or one unbound.
 */
export function useCommandKey(): (command: CommandId | null | undefined) => string | undefined {
  const bindings = useBindingOverrides()
  const label = useShortcutLabel()
  return useCallback(
    command => (command ? label(bindingOf(command, bindings)) || undefined : undefined),
    [bindings, label],
  )
}

/** A command's key in the active keymap, outside React — a menu row built when it opens. */
export function commandChord(command: CommandId): string | undefined {
  const signature = bindingOf(command, currentOverrides())
  return shortcutLabel(signature, code => i18n.t(`keys.${code}`), IS_MAC) || undefined
}
