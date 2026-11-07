import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { INPUT_MAP_EXTENSION, PLAYED_INPUT_PRESETS, type PlayedContext } from '@/runtime/inputMap'

/**
 * The control map ADS lays beside a played template (`Controls/<context>.input.json`): its
 * `PLAYED_INPUT_PRESETS` entry, binding for binding — the very map the runtime falls back on
 * when the file is gone, so editing the file is how a project rebinds its controls.
 */
export function inputMapFile(context: PlayedContext): Record<string, string> {
  return {
    [`${DEFAULT_ROLE_PATHS.input}/${context}${INPUT_MAP_EXTENSION}`]: `${JSON.stringify(PLAYED_INPUT_PRESETS[context], null, 2)}\n`,
  }
}
