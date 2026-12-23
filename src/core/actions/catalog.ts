import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { BINDING_ACTIONS } from '@/features/editor/bindingActions'
import { CODE_ACTIONS } from '@/features/code/actions'
import { ENGINE_ACTIONS } from '@/features/engine/actions'
import { EXPORT_ACTIONS } from '@/features/export/actions'
import { FILES_ACTIONS } from '@/features/content/actions'
import { ANIMATION_GRAPH_ACTIONS } from '@/features/animation/actions'
import { AUDIO_ACTIONS } from '@/features/audio/actions'
import { CHARACTER_ACTIONS } from '@/features/character/actions'
import { RAGDOLL_ACTIONS } from '@/features/ragdoll/actions'
import { RAGDOLL_ASSET_ACTIONS } from '@/features/physics/actions'
import { CAMERA_ACTIONS } from '@/features/camera/actions'
import { MODEL_OPEN_ACTIONS } from '@/features/model/openModelAction'
import { MODEL_SAVE_ACTIONS } from '@/features/model/modelSave'
import { SEPARATE_ACTIONS } from '@/features/model/separateAction'
import { AVATAR_ACTIONS } from '@/features/avatar/actions'
import { CLOUD_ACTIONS } from '@/features/cloud/actions'
import { NOTIFY_ACTIONS } from '@/features/character/notifyActions'
import { ACCOUNT_ACTIONS } from '@/features/generation/accountActions'
import { GENERATION_ACTIONS } from '@/features/generation/actions'
import { GUI_ACTIONS } from '@/features/gui/actions'
import { IMAGE_ACTIONS } from '@/features/image/actions'
import { INPUT_MAP_ACTIONS } from '@/features/input/actions'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { PARTITION_ACTIONS } from '@/features/level/partitionActions'
import { BUILD_HLOD_ACTIONS } from '@/features/level/buildHlodAction'
import { LIBRARY_ACTIONS } from '@/features/library/actions'
import { DETAILS_ACTIONS } from '@/features/details/actions'
import { HISTORY_ACTIONS } from '@/features/history/actions'
import { CLIPBOARD_ACTIONS } from '@/features/level/clipboardActions'
import { RELATIVES_ACTIONS } from '@/features/level/relativesActions'
import { MATERIAL_ACTIONS } from '@/features/material/actions'
import { PARTICLE_ACTIONS } from '@/features/particles/actions'
import { SKYBOX_ACTIONS } from '@/features/skybox/actions'
import { DATA_TABLE_ACTIONS } from '@/features/dataTable/actions'
import { HLOD_LAYER_ACTIONS } from '@/features/hlod/actions'
import { TERRAIN_ACTIONS } from '@/features/landscape/actions'
import { FOLIAGE_ACTIONS } from '@/features/foliage/actions'
import { SCULPT_ACTIONS } from '@/features/landscape/sculptActions'
import { SPLINE_ACTIONS } from '@/features/landscape/splineActions'
import { LAYER_INFO_ACTIONS } from '@/features/landscape/layerInfoActions'
import { PLAY_ACTIONS } from '@/features/play/actions'
import { PROJECT_ACTIONS } from '@/features/project/actions'
import { MODULE_ACTIONS } from '@/features/modules/actions'
import { SEQUENCE_ACTIONS } from '@/features/sequenceEditor/actions'
import { SETTINGS_ACTIONS } from '@/features/settings/actions'
import { SOUND_ACTIONS } from '@/features/sound/actions'
import { TASK_ACTIONS } from '@/features/shell/taskActions'
import { VIEWPORT_ACTIONS } from '@/features/viewport/actions'
import { BOOKMARK_ACTIONS } from '@/features/viewport/bookmarkActions'
import { REFERENCE_ACTIONS } from '@/features/viewport/referenceActions'
import { VIEW_ACTIONS } from '@/features/viewport/viewActions'
import { WATER_ACTIONS } from '@/features/water/actions'
import { stageRefusal } from '@/features/sequenceEditor/workingScene'
import { holdLevelCommands } from '@/stores/level'
import { registerActions } from './registry'

/**
 * Every family of actions, registered once at start-up (`main.tsx`), the level's own held from a
 * scene the tab in front does not show: a Level Sequence's stage (`noLevel`).
 */
export function registerAllActions(): void {
  holdLevelCommands(stageRefusal)
  registerActions([
    ...EDITOR_ACTIONS,
    ...BINDING_ACTIONS,
    ...SETTINGS_ACTIONS,
    ...PROJECT_ACTIONS,
    ...MODULE_ACTIONS,
    ...LEVEL_ACTIONS,
    ...PARTITION_ACTIONS,
    ...BUILD_HLOD_ACTIONS,
    ...HISTORY_ACTIONS,
    ...DETAILS_ACTIONS,
    ...CLIPBOARD_ACTIONS,
    ...RELATIVES_ACTIONS,
    ...TERRAIN_ACTIONS,
    ...FOLIAGE_ACTIONS,
    ...SCULPT_ACTIONS,
    ...SPLINE_ACTIONS,
    ...LAYER_INFO_ACTIONS,
    ...VIEWPORT_ACTIONS,
    ...VIEW_ACTIONS,
    ...REFERENCE_ACTIONS,
    ...BOOKMARK_ACTIONS,
    ...ENGINE_ACTIONS,
    ...FILES_ACTIONS,
    ...CODE_ACTIONS,
    ...GUI_ACTIONS,
    ...INPUT_MAP_ACTIONS,
    ...ANIMATION_GRAPH_ACTIONS,
    ...CHARACTER_ACTIONS,
    ...RAGDOLL_ACTIONS,
    ...RAGDOLL_ASSET_ACTIONS,
    ...CAMERA_ACTIONS,
    ...MODEL_OPEN_ACTIONS,
    ...MODEL_SAVE_ACTIONS,
    ...AVATAR_ACTIONS,
    ...SEPARATE_ACTIONS,
    ...NOTIFY_ACTIONS,
    ...SEQUENCE_ACTIONS,
    ...MATERIAL_ACTIONS,
    ...PARTICLE_ACTIONS,
    ...WATER_ACTIONS,
    ...SKYBOX_ACTIONS,
    ...DATA_TABLE_ACTIONS,
    ...HLOD_LAYER_ACTIONS,
    ...LIBRARY_ACTIONS,
    ...AUDIO_ACTIONS,
    ...IMAGE_ACTIONS,
    ...SOUND_ACTIONS,
    ...PLAY_ACTIONS,
    ...EXPORT_ACTIONS,
    ...TASK_ACTIONS,
    ...GENERATION_ACTIONS,
    ...ACCOUNT_ACTIONS,
    ...CLOUD_ACTIONS,
  ])
}
