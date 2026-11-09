import { isInCompiledCache } from '@/model/compiledModel'
import { isUnder } from '@shared/domain/folder'
import { eachJsonString } from '@shared/text'

/** A glTF names its images relatively: they sit in its folder, or under it. */
const GLTF = /\.gltf$/i

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/**
 * Whether what `value` describes — an actor, a document — draws the file at `path`: one of its
 * strings names it, or (`folders`) names a glTF that reads its images from the folder `path` sits
 * in. What a written picture is looked up by, so the objects that show it are built again from the
 * file. A compiled model's cache is no glTF's: only what names its manifest draws it.
 */
export function drawsFile(value: unknown, path: string, folders: boolean): boolean {
  const byFolder = folders && !isInCompiledCache(path)
  let found = false
  eachJsonString(value, text => {
    if (found) return
    if (text === path) found = true
    else if (byFolder && GLTF.test(text)) {
      // One at the project's root would claim every file of the project.
      const folder = folderOf(text)
      found = folder !== '' && isUnder(path, folder)
    }
  })
  return found
}
