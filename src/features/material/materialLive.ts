import { create } from 'zustand'
import { drawnKeyOf } from '@/model/materialDrawn'
import type { GraphFault } from '@/runtime/materialGraph'
import {
  forgetMaterials,
  materialChanged,
  onMaterialBuilt,
  pictureChanged,
} from '@/runtime/materialFiles'
import { onPictureLook } from '@/stores/livePictures'
import { useProjectStore } from '@/stores/project'
import { materialDocuments } from './materialDocuments'

/**
 * The scene wears what the material editor holds, unsaved edits included — a change reaches
 * every actor wearing the material, and so an instance's children:
 * - the runtime reads a material as every game document, held first (`editorAssets.read`), and
 *   a file written from outside is read again as every held document is (`documentKinds.ts`);
 * - an edit of what a document draws (`drawnKeyOf`) builds again every material whose chain
 *   holds it (`materialChanged`);
 * - a picture written, or painted and not saved yet, builds again every material that read it
 *   (`pictureChanged`): what the image editor paints shows on what wears it;
 * - another project lets go of the builds the last one held.
 */

/** What the last build of each material said, by path: the faults its graph shows on its nodes. */
export const useMaterialFaults = create<Record<string, readonly GraphFault[]>>(() => ({}))

let started = false

export function startMaterialLive(): void {
  if (started) return
  started = true
  onMaterialBuilt((path, faults) => useMaterialFaults.setState({ [path]: faults }))

  materialDocuments.useEntries.subscribe(({ entries }, previous) => {
    for (const [path, entry] of Object.entries(entries)) {
      const before = previous.entries[path]?.value
      // A node moved, a comment box, the preview's shape: nothing a wearer draws, no rebuild.
      if (before && before !== entry.value && drawnKeyOf(before) !== drawnKeyOf(entry.value))
        materialChanged(path)
    }
  })

  onPictureLook(pictureChanged)

  useProjectStore.subscribe((state, previous) => {
    if (state.fs === previous.fs) return
    useMaterialFaults.setState({}, true)
    forgetMaterials()
  })
}
