import { useTranslation } from 'react-i18next'
import { useProjectStore } from '@/stores/project'

/**
 * What the project's root folder is called wherever the browser names it — the folder list's top
 * row, the crumbs: the project's own name, or « Projet » before its record is read.
 */
export function useProjectFolderName(): string {
  const { t } = useTranslation()
  // An empty name too: a root row and a crumb with no word would name nothing.
  return useProjectStore(state => state.record?.name) || t('explorer.projectFolder')
}
