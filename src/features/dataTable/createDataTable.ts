import { DATA_TABLE_EXTENSION, type DataTable } from '@/model/dataTable'
import { dataTableTemplate, type DataTableTemplate } from '@/model/dataTableTemplates'
import { templateStem } from '@/features/library/templateWords'
import { newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import { writeJson } from '@/vfs/types'
import { dataTableDocuments } from './dataTableDocuments'

/**
 * A table written from a template into the folder of the `data` role (`Data/`, laid with its marker
 * if missing) or into `folder`, then held as its tab will show it.
 */
export async function createDataTableFile(options: {
  template: DataTableTemplate
  name?: string
  folder?: string
}): Promise<{ path: string; table: DataTable }> {
  const folder = await writeFolderFor('data', options.folder)
  await projectFs().mkdir(folder)
  const path = await newDocumentPath({
    name: options.name,
    stem: templateStem('dataTable', options.template),
    folder,
    extension: DATA_TABLE_EXTENSION,
  })
  const table = dataTableTemplate(options.template)
  await writeJson(projectFs(), path, table)
  dataTableDocuments.hold(path, table)
  return { path, table }
}
