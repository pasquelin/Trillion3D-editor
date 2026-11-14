import { useTranslation } from 'react-i18next'
import type { NewProject } from '@/project/projects'
import { canPickFolder } from '@/vfs/handleFs'
import { NewDocumentChoiceField } from './NewDocumentChoiceField'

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
 * the disk, and a page has to ask: the browser's own storage, or a folder it is granted. In the
 * place the document kinds keep their folder picker; a folder dimmed where the browser cannot
 * open one.
 */
export function NewDocumentStorageField({ value, onChange }: NewDocumentStorageFieldProps) {
  const { t } = useTranslation()
  return (
    <NewDocumentChoiceField
      name="newProject.storage"
      legend={t('project.storage')}
      choices={STORAGES.map(storage => ({
        value: storage,
        label: t(WORDS[storage].label),
        hint: t(WORDS[storage].hint),
        refused:
          storage === 'folder' && !canPickFolder() ? t('project.storageFolderRefused') : undefined,
      }))}
      value={value}
      onChange={onChange}
    />
  )
}
