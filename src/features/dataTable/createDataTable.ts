import { DATA_TABLE_EXTENSION, type DataTable } from '@/model/dataTable'
import { dataTableTemplate, type DataTableTemplate } from '@/model/dataTableTemplates'
import { createFromTemplate } from '@/features/library/createFromTemplate'
import { templateStem } from '@/features/library/templateWords'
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
  const { path, value } = await createFromTemplate({
    role: 'data',
    extension: DATA_TABLE_EXTENSION,
    stem: templateStem('dataTable', options.template),
    name: options.name,
    folder: options.folder,
    value: dataTableTemplate(options.template),
    create: dataTableDocuments.create,
  })
  return { path, table: value }
}
