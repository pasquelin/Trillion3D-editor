import { CAPABILITIES_BY_FAMILY, type ModelFamily } from './model'

/**
 * What an AI is FOR — `<family>/<capability>`, the vocabulary of the Scenario catalogue, as in AI
 * Desktop Studio. Image alone has six roles, and `inpaint` is not `txt2img`.
 *
 * Branded: it keys a stored preference, and a malformed key reads as "no choice made" rather
 * than reddening anywhere.
 */
export type AiRoleId = string & { readonly brand: unique symbol }

/**
 * The only way to name a role. It throws rather than answering null: a role is composed from
 * constants at a call site, so a malformed one is a programming error.
 */
export function aiRoleId(family: ModelFamily, capability: string): AiRoleId {
  if (!CAPABILITIES_BY_FAMILY[family].includes(capability)) {
    throw new Error(`not a capability of ${family}: ${capability}`)
  }

  // `as`: the brand is unforgeable here alone, once the capability is checked above.
  return `${family}/${capability}` as AiRoleId
}

/** The employment a family generates with when only the family is named. */
export function primaryRoleOf(family: ModelFamily): AiRoleId | null {
  const [capability] = CAPABILITIES_BY_FAMILY[family]
  return capability === undefined ? null : aiRoleId(family, capability)
}

/** What the role is made of, for a caller that needs to label it. */
export function partsOfRole(role: AiRoleId): { family: ModelFamily; capability: string } | null {
  const [family, capability, ...rest] = role.split('/')
  if (rest.length > 0 || family === undefined || capability === undefined) return null
  if (!(family in CAPABILITIES_BY_FAMILY)) return null

  // `as`: `family in CAPABILITIES_BY_FAMILY` above is exactly the `ModelFamily` test.
  return { family: family as ModelFamily, capability }
}
