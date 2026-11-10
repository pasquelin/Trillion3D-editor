import { inputMapOf, type InputMap } from '@shared/domain/inputMap'
import { i18n } from '@/i18n/i18n'
import { createFileDocuments } from '@/stores/fileDocuments'
import { isDuplicateInputMapId, projectInputMaps } from './projectInputMaps'

/**
 * The control maps the editor holds, by path: what the tab shows and what `inputMap.*` edits.
 *
 * 🛑 The duplicate is asked of THIS id, AFTER the write, from the disk (ADS's `duplicateOf`): a
 * Play is the only place that used to say it, and only once it had already dropped the context.
 */
export const inputMapDocuments = createFileDocuments<InputMap>({
  parse: inputMapOf,
  afterSave: async (_path, map) =>
    isDuplicateInputMapId((await projectInputMaps()).maps, map.id)
      ? i18n.t('game.inputMap.duplicateId', { id: map.id })
      : null,
})
