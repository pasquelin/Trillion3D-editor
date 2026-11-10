import { readStored, writeStored } from '@/helpers/storage'

/**
 * The scene last open in each project, kept in this browser beside its tabs
 * (`features/shell/documentsMemory.ts`): the editor opens the project on it again unless its
 * settings name one (`editor.startLevel`). Never in the project's files, so no export carries it.
 */
const keyOf = (projectId: string) => `trillion3d.openScene.${projectId}`

export const rememberedScene = (projectId: string): string | null => readStored(keyOf(projectId))

export const rememberScene = (projectId: string, path: string): void =>
  void writeStored(keyOf(projectId), path)

/** A deleted project's memory goes with it. */
export const forgetScene = (projectId: string): void => void writeStored(keyOf(projectId), null)
