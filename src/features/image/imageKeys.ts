import type { DocumentKeys } from '@/hooks/useDocumentKeys'
import { refusalAt } from './imageMenus'
import { pictureOperation, type PictureOperationId } from './layerRules'

/** A verb of Édition on the picture: its operation's action, refused where `refusalAt` says. */
const verb = (operation: PictureOperationId) => ({
  action: pictureOperation(operation).action,
  refuses: (path: string) => refusalAt(path, operation),
})

/**
 * Édition's verbs a picture's tab answers, each the action an agent would call: ⌘Z and ⇧⌘Z of its
 * own history (the level's is not reached; greyed with no step to take, as every document's are),
 * Select All and Deselect of its selection, Duplicate and Delete of its selected layers, and ⌘G and
 * ⇧⌘G grouping them as the level groups actors — each greyed in Édition, its key doing nothing,
 * where its action would refuse (`useDocumentVerbs`, following the picture's stores). Every one is
 * a row of Édition, so the page-wide listener brings its key there; the picture's own keys are the
 * Image and Window menus' rows.
 */
export const IMAGE_KEYS: DocumentKeys = {
  'scene.undo': { action: 'image.undo' },
  'scene.redo': { action: 'image.redo' },
  'scene.selectAll': verb('selectAll'),
  'scene.deselect': verb('deselect'),
  'scene.duplicate': verb('duplicate'),
  'scene.delete': verb('remove'),
  'scene.group': verb('group'),
  'scene.ungroup': verb('ungroup'),
}
