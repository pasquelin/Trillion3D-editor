import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'

/** An employment's name on screen: its family, and its capability. */
export function roleLabel(role: AiRoleId, translate: (key: string) => string): string {
  const parts = partsOfRole(role)
  if (parts === null) return role
  return `${translate(`families.${parts.family}`)} · ${translate(`capabilities.${parts.capability}`)}`
}
