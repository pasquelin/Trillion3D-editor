import type { TFunction } from 'i18next'

/**
 * A part of a ragdoll as its asset or its compile lists it: its bone, the rank of its parent part
 * (-1 the root), its role, its side.
 */
export type BodyPart = {
  bone: number
  boneName?: unknown
  parent: number
  role: string
  side: number
}

/**
 * A part's name as the ragdoll asset editor's tree and Details › Ragdoll read it: its role and its
 * side in the reader's words, and the rank of its bone, which tells two parts of one role apart.
 */
export const partName = (t: TFunction, part: BodyPart): string =>
  t('physics.details.partName', {
    role: t(`engineFields.values.ragdoll.part.role.${part.role}`, { defaultValue: part.role }),
    side: t(`engineFields.values.ragdoll.part.side.${part.side}`),
    bone: part.bone,
  })
