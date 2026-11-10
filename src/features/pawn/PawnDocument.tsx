import { SceneDocumentTab } from '@/features/document/SceneDocumentTab'
import { pawnScenes } from './pawnScene'

/** A pawn's tab: its actors in the scene editor's own view, as a model open as a scene is shown. */
export function PawnDocument({ path }: { path: string }) {
  return <SceneDocumentTab scene={pawnScenes} path={path} />
}
