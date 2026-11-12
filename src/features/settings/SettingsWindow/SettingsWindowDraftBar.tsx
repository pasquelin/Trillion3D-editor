import { useTranslation } from 'react-i18next'
import { HINT_TOP } from '@/helpers/tooltip'
import { isSettingsDraftDirty, useSettingsDraft } from '@/stores/settingsDraft'
import { WindowButton } from '@/components/WindowButton'

/**
 * Apply, Cancel, OK — and nothing at all while nothing is waiting, so the window is not a form
 * when it has nothing to submit.
 *
 * Without Cancel there is no way back from a session of changes, only a per-row return to the
 * factory value. OK closes only when nothing was refused: a refused value stays staged and said in
 * the Output Log, and closing on it would leave it staged with no window to correct it in.
 */
export function SettingsWindowDraftBar({ onClose }: { onClose: () => Promise<void> }) {
  const { t } = useTranslation()
  const dirty = useSettingsDraft(isSettingsDraftDirty)
  const writing = useSettingsDraft(state => state.writing)
  const apply = useSettingsDraft(state => state.apply)
  const cancel = useSettingsDraft(state => state.cancel)

  // OK writes, then asks to close: the window decides (`close`), and a value left refused is
  // asked about there, not decided twice.
  const confirm = async () => {
    if (await apply()) await onClose()
  }

  if (!dirty && !writing) return null

  return (
    <footer className="border-base-300 flex shrink-0 items-center justify-end gap-2 border-t px-4 py-2">
      <WindowButton
        variant="secondary"
        disabled={writing}
        {...HINT_TOP(t('settings.cancelHint'))}
        onClick={cancel}
      >
        {t('settings.cancel')}
      </WindowButton>
      <WindowButton
        disabled={writing}
        {...HINT_TOP(t('settings.applyHint'))}
        onClick={() => void apply()}
      >
        {t('settings.apply')}
      </WindowButton>
      <WindowButton
        disabled={writing}
        {...HINT_TOP(t('settings.confirmHint'))}
        onClick={() => void confirm()}
      >
        {t('settings.confirm')}
      </WindowButton>
    </footer>
  )
}
