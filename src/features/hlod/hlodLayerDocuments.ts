import { hlodLayerOf, type HlodLayerFile } from '@/model/hlodLayer'
import { createFileDocuments } from '@/stores/fileDocuments'

/** The HLOD layers the editor holds, by path: what the tab shows and what `hlodLayer.*` edits. */
export const hlodLayerDocuments = createFileDocuments<HlodLayerFile>({ parse: hlodLayerOf })
