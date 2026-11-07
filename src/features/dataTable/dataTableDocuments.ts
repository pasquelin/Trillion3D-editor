import { dataTableOf, type DataTable } from '@/model/dataTable'
import { createFileDocuments } from '@/stores/fileDocuments'

/** The data tables the editor holds, by path: what the tab shows, what `dataTable.*` edits, and
 *  what Play reads before it is saved. */
export const dataTableDocuments = createFileDocuments<DataTable>({ parse: dataTableOf })
