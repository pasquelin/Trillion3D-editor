import { useTranslation } from 'react-i18next'
import { WindowButton } from '@/components/WindowButton'
import { WindowNote } from '@/components/WindowNote'
import { showModules } from '@/features/shell/dialogStore'
import { HINT_TOP } from '@/helpers/tooltip'
import { moduleNameOf } from './moduleOff'

/**
 * What a window shows in place of a page of module `name`, switched off for the project: that it
 * is, and the Modules window a click away — the same words a file of it opened says
 * (`offerModules`).
 */
export function ModuleOffNote({ name }: { name: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-start gap-2">
      <WindowNote>{t('modules.off.message', { name: moduleNameOf(t, name) })}</WindowNote>
      <WindowButton {...HINT_TOP(t('modules.off.openHint'))} onClick={() => void showModules()}>
        {t('modules.off.open')}
      </WindowButton>
    </div>
  )
}
