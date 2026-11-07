import { mdiAlertCircleOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { bindingOf, type BindingOverrides, type CommandDescriptor } from '@shared/domain/command'
import type { Signature } from '@shared/domain/shortcut'
import { SettingLine } from '@/components/Setting/SettingLine'
import { SettingRestoreButton } from '@/components/Setting/SettingRestoreButton'
import { UiIcon } from '@/components/UiIcon'
import { WindowButton } from '@/components/WindowButton'
import { WINDOW_HELP } from '@/components/windowStyles'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useChordCapture } from '@/hooks/useChordCapture'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'

export function ShortcutsSettingsCommandRow({
  descriptor,
  overrides,
  resolved,
  clashing,
  capturing,
  onCapture,
  onBind,
}: {
  descriptor: CommandDescriptor
  /** The stored table — what says whether this line is REMAPPED. */
  overrides: BindingOverrides
  /** The same, merged with the preset — what the line SHOWS. */
  resolved: BindingOverrides
  clashing: boolean
  capturing: boolean
  onCapture: () => void
  onBind: (signature: Signature | null) => void
}) {
  const { t } = useTranslation()
  const label = useShortcutLabel()

  useChordCapture(signature => (signature === '' ? onCapture() : onBind(signature)), capturing)

  // Shown from the resolved table, remapped from the stored one: a key the preset gives is not
  // something the user changed.
  const binding = bindingOf(descriptor.id, resolved)
  const remapped = overrides[descriptor.id] !== undefined
  const id = `command-${descriptor.id}`
  const describedBy = `${id}-help`

  return (
    <SettingLine
      title={t(descriptor.titleKey)}
      help={
        <p id={describedBy} className={WINDOW_HELP}>
          {t(descriptor.helpKey)}
        </p>
      }
    >
      <>
        {clashing && (
          <span className="text-error flex" title={t('settings.shortcutConflict')}>
            <UiIcon path={mdiAlertCircleOutline} size={14} />
          </span>
        )}

        <WindowButton
          id={id}
          data-sc={`field:settings.shortcuts.${descriptor.id}`}
          aria-describedby={describedBy}
          aria-label={t(descriptor.titleKey)}
          {...HINT_LEFT(t('settings.captureHint'))}
          onClick={onCapture}
          className={cn('w-40 font-mono')}
          variant={capturing ? 'primary' : clashing ? 'danger' : 'quiet'}
        >
          {capturing ? t('settings.pressAKey') : label(binding) || t('settings.unbound')}
        </WindowButton>

        <SettingRestoreButton
          restorable={remapped}
          of={t(descriptor.titleKey)}
          onRestore={() => onBind(null)}
        />
      </>
    </SettingLine>
  )
}
