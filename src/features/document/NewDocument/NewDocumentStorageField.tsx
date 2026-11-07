import { useTranslation } from 'react-i18next'
import { greyed } from '@/components/fieldDisabled'
import { Radio } from '@/components/Radio'
import { WINDOW_HELP, WINDOW_ROW } from '@/components/windowStyles'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'
import type { NewProject } from '@/project/projects'
import { canPickFolder } from '@/vfs/handleFs'

type ProjectStorage = NewProject['storage']

const STORAGES: readonly ProjectStorage[] = ['opfs', 'folder']

const WORDS: Record<ProjectStorage, { label: string; hint: string }> = {
  opfs: { label: 'project.storageOpfs', hint: 'project.storageOpfsHint' },
  folder: { label: 'project.storageFolder', hint: 'project.storageFolderHint' },
}

type NewDocumentStorageFieldProps = {
  value: ProjectStorage
  onChange: (storage: ProjectStorage) => void
}

/**
 * Where a new project lives — the one question ADS's system dialog answers by itself, a folder of
 * the disk, and a page has to ask: the browser's own storage, or a folder it is granted.
 *
 * In the place the document kinds keep their folder picker, the radio rows of ADS's choice lists
 * (`AiChoiceRow`): dimmed where the browser cannot open a folder. Through `aria-disabled` and not the
 * radio's own `disabled`: the row has to be able to say why.
 */
export function NewDocumentStorageField({ value, onChange }: NewDocumentStorageFieldProps) {
  const { t } = useTranslation()

  return (
    <fieldset className="m-0 flex flex-col gap-1.5 border-none p-0">
      <legend className="text-muted mb-1.5 p-0 text-xs">{t('project.storage')}</legend>
      <ul className="m-0 flex list-none flex-col p-0">
        {STORAGES.map(storage => {
          const refused = storage === 'folder' && !canPickFolder()
          const grey = greyed(refused)
          return (
            <li key={storage} className={WINDOW_ROW}>
              <label
                className={cn('flex flex-1 items-start gap-2', grey.className)}
                {...(refused ? HINT_TOP(t('project.storageFolderRefused')) : undefined)}
              >
                <Radio
                  name="newProject.storage"
                  data-sc={`newProject.storage.${storage}`}
                  className="mt-0.5"
                  checked={value === storage}
                  aria-disabled={grey['aria-disabled']}
                  onChange={() => {
                    if (!refused) onChange(storage)
                  }}
                />
                <span className="flex flex-col text-xs">
                  <span>{t(WORDS[storage].label)}</span>
                  <span className={WINDOW_HELP}>{t(WORDS[storage].hint)}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}
