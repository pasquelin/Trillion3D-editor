import type { Material, Object3D } from 'trillion3d'
import { isColour } from './fieldOwners'
import { ownMaterialFile } from './materialFiles'

/**
 * The materials of their own a play gives the meshes whose material it writes — a sequence's
 * material tracks, a script's colour: a mesh wearing a material file shares one build with every
 * other wearer of the file in its scene, so the one written wears a copy of its own while the play
 * holds it (`ownMaterialFile`), the others the shared build. Asked once a mesh, whatever the
 * play's remakes, each copy keeps the fields written through its file's rebuilds. Nothing here
 * knows React or the editor: it ships in the exported player.
 */
export type OwnedMaterials = {
  /** `object` wears a material of its own, `field` kept through its file's rebuilds. */
  own(object: Object3D, field: string): void
  /** Every copy given back — the shared build worn again where no other play holds it —, and
   *  none asked after: a play let go asks none. */
  release(): void
}

export function ownedMaterials(): OwnedMaterials {
  const held = new Map<Object3D, { fields: Set<string>; giveBack: () => void }>()
  let released = false
  return {
    own(object, field) {
      if (released) return
      const known = held.get(object)
      if (known) return void known.fields.add(field)
      // A node gone — a spawn a stop took away, built again at the next play — gives its own back.
      for (const [node, one] of held)
        if (!node._alive) {
          held.delete(node)
          one.giveBack()
        }
      const fields = new Set([field])
      const giveBack = ownMaterialFile(object, (from, to) => carry(from, to, fields))
      held.set(object, { fields, giveBack })
    },
    release() {
      released = true
      const all = [...held.values()]
      held.clear()
      for (const one of all) one.giveBack()
    },
  }
}

/**
 * What `from` holds of `fields`, written on `to`: a colour into its own, never shared with it. A
 * field `from` holds none of — the mesh's own material, of another kind than its file's — or a
 * value `to` refuses leaves it the build's.
 */
function carry(from: Material, to: Material, fields: ReadonlySet<string>): void {
  for (const field of fields) {
    const value: unknown = Reflect.get(from, field)
    // Written, it would unset the field on `to`.
    if (value === undefined) continue
    const into: unknown = Reflect.get(to, field)
    if (isColour(value) && isColour(into)) into.setRGB(value.r, value.g, value.b)
    else if (value !== into)
      try {
        Reflect.set(to, field, value)
      } catch {
        // Refused by its rule: the build's value stands.
      }
  }
}
