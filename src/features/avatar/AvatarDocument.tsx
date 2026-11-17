import { SceneDocumentTab } from '@/features/document/SceneDocumentTab'
import { avatarScenes } from './avatarScene'

/** An avatar's tab: its actors in the scene editor's own view, as a model open as a scene is shown. */
export function AvatarDocument({ path }: { path: string }) {
  return <SceneDocumentTab scene={avatarScenes} path={path} />
}
