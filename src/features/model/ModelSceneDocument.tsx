import { AnimationMode } from '@/features/character/components/AnimationMode'
import { SceneDocumentTab } from '@/features/document/SceneDocumentTab'
import { showsBones } from '@/features/viewport/documentModes'
import { useEditorStore } from '@/stores/editor'
import { modelScenes } from './modelScene'
import { useModelSkeleton } from './modelSkeleton'

/** A model's tab: the model open as a scene, its skeleton's bones among its actors, in the scene
 *  editor's own view. */
export function ModelSceneDocument({ path }: { path: string }) {
  const mode = useEditorStore(state => state.mode)
  useModelSkeleton(path, showsBones(mode))
  return (
    <SceneDocumentTab
      scene={modelScenes}
      path={path}
      // Its Animation mode's transport, over the view (the motions are its panel, the retarget
      // and the notifies its Details).
      overlay={mode === 'animation' && <AnimationMode path={path} />}
    />
  )
}
