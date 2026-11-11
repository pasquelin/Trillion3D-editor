import type { AssetSource } from '@/runtime/build'

/** Assets no test serves: a path is its own URL, and no file is read. */
export const NO_ASSETS: AssetSource = { url: async path => path, read: async () => null }
