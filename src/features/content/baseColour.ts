import type { Level } from '@/model/level'

/** Why no selected mesh can take a picture as its base colour, said on the greyed row. */
type BaseColourRefusal = 'nothing' | 'notMesh' | 'fileMaterial'

/**
 * Where ADS's « Utiliser comme couleur de base » lands (`ASSET_INTENTS`' `materials.channel`), in
 * the editor: the material of the meshes selected in the scene, where ADS fills the material
 * document open. A mesh that wears a material FILE is left out: its own material is not what is
 * seen, and the file is a document of its own to open.
 */
export function baseColourTargets(
  level: Level | null,
  selection: readonly string[],
): { ids: string[] } | { refused: BaseColourRefusal } {
  const chosen = new Set(selection)
  const actors = (level?.actors ?? []).filter(actor => chosen.has(actor.id))
  if (actors.length === 0) return { refused: 'nothing' }
  const meshes = actors.flatMap(actor => (actor.kind === 'mesh' ? [actor] : []))
  if (meshes.length === 0) return { refused: 'notMesh' }
  const own = meshes.filter(mesh => !mesh.materialFile).map(mesh => mesh.id)
  return own.length > 0 ? { ids: own } : { refused: 'fileMaterial' }
}
