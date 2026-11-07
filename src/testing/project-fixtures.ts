import { useProjectStore } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'

/**
 * `fs` opened in the store as the project `id`, its record beside it as an opening sets both: what
 * long work aims at (`aimAtProject`). The same `id` with other files is that project opened again;
 * `null` closes it.
 */
export function openInStore(fs: FileSystem | null, id = 'project'): void {
  useProjectStore.setState({
    fs,
    record: fs && { id, name: id, storage: fs.storage, created: 0, opened: 0 },
  })
}
