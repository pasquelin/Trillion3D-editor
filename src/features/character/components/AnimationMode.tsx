import { useEffect, useMemo } from 'react'
import type { Clip } from 'trillion3d'
import { useEditedViewport } from '@/hooks/useEditedViewport'
import { levelDocumentState, modelDocumentKey } from '@/stores/level'
import { applyTransform } from '@/runtime/build'
import { writeLog } from '@/stores/editor'
import { projectFs } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'
import { messageOf } from '@shared/guards'
import { useFrontPath } from '@/features/shell/documents'
import { useDocumentKeys } from '@/hooks/useDocumentKeys'
import { characterViewOf, lookAt, registerModelMotion } from '../characterDocs'
import { CHARACTER_KEY_SCOPES, characterKeys } from '../characterKeys'
import { createModelMotion, motionOfModelFile } from '../modelMotion'
import { CharacterTransport } from './CharacterTransport'

/**
 * The model's motion player, on its tab's view, while the Animation mode stands: made once the view
 * is there, its file's clips laid on the view's tree of nodes, and let go with the mode or the view.
 */
function useModelMotion(path: string): void {
  const key = modelDocumentKey(path)
  const viewport = useEditedViewport(key)
  useEffect(() => {
    if (!viewport) return
    let gone = false
    let release = () => {}
    const none: Clip[] = []
    const model = Object.assign(viewport.root, { animations: none })
    // A motion stopped leaves its last pose: every node it moved — a bone, or a part its own clip
    // swings — goes back where the document has it.
    const rest = () => {
      for (const actor of levelDocumentState(key)?.level?.actors ?? []) {
        const node = viewport.objectOf(actor.id)
        if (node) applyTransform(node, actor.transform)
      }
      viewport.world.invalidate()
    }
    void projectFs()
      .read(path)
      .then(bytes => {
        if (gone) return
        // The view's root is the model's tree; its file's clips and skeleton ride it, as a
        // loaded model's do.
        const { clips, bones } = motionOfModelFile(viewport.engine, bytes)
        Object.assign(model, { animations: clips, skeleton: { bones } })
        const motion = createModelMotion({
          engine: viewport.engine,
          world: viewport.world,
          path,
          model,
          rest,
          assets: editorAssets,
        })
        const held = registerModelMotion(motion)
        // A motion looked at before the player was made again is shown again on it.
        const shown = characterViewOf(path).source
        if (shown) void lookAt(path, shown).catch(() => undefined)
        release = () => {
          held()
          motion.dispose()
        }
      })
      .catch((error: unknown) => writeLog('warning', 'character', messageOf(error)))
    return () => {
      gone = true
      release()
      // The clips and the skeleton leave the view's tree with the player that played them.
      Object.assign(model, { animations: none, skeleton: { bones: [] } })
    }
  }, [key, path, viewport])
}

/**
 * A model's Animation mode over its tab's view: the motion player and the transport of the motion
 * shown. The motions are the mode's panel; the retarget and the notifies its Details.
 */
export function AnimationMode({ path }: { path: string }) {
  useModelMotion(path)
  const keys = useMemo(() => characterKeys(path), [path])
  useDocumentKeys(useFrontPath('model') === path, path, CHARACTER_KEY_SCOPES, keys)
  return <CharacterTransport path={path} />
}
