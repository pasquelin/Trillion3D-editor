import type { AssetKind } from '@/model/project'
import { sectionOf } from '@/features/content/kindStyle'
import { useProjectStore } from '@/stores/project'

/**
 * Which role a folder SERVES, read by its path — ported from AI Desktop Studio, where a marker in
 * the folder names the role. The project store holds where each marker was found; the editor
 * draws a role by the asset kind its folder serves.
 *
 * For DRAWING only, as in ADS: where a file is written is `landingFolder`, and nothing here
 * decides that.
 */
export function useRoleOfFolder(): (path: string) => AssetKind | null {
  const roles = useProjectStore(state => state.roles)
  return path => sectionOf(path, roles) ?? null
}
