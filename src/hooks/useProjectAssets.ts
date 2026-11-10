import { isCompiledManifest } from '@/model/compiledModel'
import { assetKindOf, type AssetKind } from '@/model/project'
import { useProjectPaths } from './useProjectPaths'

/** Which of the project's files a picker lists, and the key every picker of them shares it by. */
export type AssetListing = { key: string; keep: (path: string) => boolean }

/** The listing of the files of these kinds: every picker of them shares one list. */
export const ofKinds = (kinds: readonly AssetKind[]): AssetListing => ({
  key: `kinds:${kinds.join()}`,
  keep: path => kinds.includes(assetKindOf(path)),
})

/** The compiled models of the project, each the one asset a model actor draws: its manifest. */
export const COMPILED_MODELS: AssetListing = { key: 'compiledModels', keep: isCompiledManifest }

/** The project's files of the kinds given — its sounds, its pictures — read again when files change. */
export function useProjectAssets(...kinds: readonly AssetKind[]): readonly string[] {
  const { keep, key } = ofKinds(kinds)
  return useProjectPaths(keep, key)
}
