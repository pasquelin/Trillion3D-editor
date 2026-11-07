import { assetKindOf, type AssetKind } from '@/model/project'
import { useProjectPaths } from './useProjectPaths'

/** The project's files of the kinds given — its sounds, its pictures — read again when files change. */
export function useProjectAssets(...kinds: readonly AssetKind[]): readonly string[] {
  // Named by kind, apart from the other pickers' keys: every picker of these kinds shares one list.
  return useProjectPaths(path => kinds.includes(assetKindOf(path)), `kinds:${kinds.join()}`)
}
