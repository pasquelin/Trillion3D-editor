import { readRecents, rememberRecent } from '@/helpers/recents'

const RECENT_KEY = 't3d-editor.recentAssets'

/** The files last picked in an asset field, the latest first: the list opens on them. */
export const recentAssets = (): string[] => readRecents(RECENT_KEY)

export const rememberAsset = (path: string): void => rememberRecent(RECENT_KEY, path)
