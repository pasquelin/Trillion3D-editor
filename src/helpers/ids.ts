/** Identifiers for anything the user creates, as ADS mints them. One place to swap the generator. */
export function newId(): string {
  return crypto.randomUUID()
}
