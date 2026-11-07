import { refusalOfPage, type ApiFailure, type JobFailure } from '@shared/domain/failure'

/** The sentence each failure code is told by — ported from AI Desktop Studio. */
const MESSAGE_KEY: Record<JobFailure, string> = {
  missing: 'errors.missingCredentials',
  'invalid-credentials': 'errors.invalidCredentials',
  forbidden: 'errors.forbidden',
  'plan-restricted': 'errors.planRestricted',
  'link-expired': 'errors.linkExpired',
  'not-found': 'errors.notFound',
  'rate-limited': 'errors.rateLimited',
  server: 'errors.server',
  network: 'errors.network',
  rejected: 'errors.rejected',
  storage: 'errors.storage',
  unexpected: 'errors.unexpected',
}

export function failureMessageKey(failure: JobFailure): string {
  return MESSAGE_KEY[failure]
}

/**
 * What an action tells an agent of each code: what happened, and the call that gets past it. In
 * English, as every action's answer is: an agent reads it, the person reads `MESSAGE_KEY`'s.
 */
const AGENT_REASON: Record<JobFailure, string> = {
  missing:
    'No API key is stored for this cloud: accounts.add stores one (a person: Settings > API keys)',
  'invalid-credentials':
    'The cloud refused the active API key: accounts.add stores another, accounts.activate picks one',
  forbidden: 'The active API key may not do this: accounts.activate picks another',
  'plan-restricted': "The account's plan does not include this: accounts.activate picks another",
  'link-expired':
    'The cloud refused a download link, signed for a time that has passed: call again, and a fresh one is asked for',
  'not-found': 'The cloud does not know this, or no longer has it',
  'rate-limited': 'The cloud is holding this key back after too many calls: call again in a minute',
  server: 'The cloud is unavailable for now: call again later',
  network: 'The connection to the cloud dropped: check the network and call again',
  rejected: 'The cloud ran it and it failed: try other parameters or another model',
  storage:
    'The project could not write the file, or closed or changed meanwhile: check the open project and call again',
  unexpected: 'The cloud answered something unexpected: accounts.readAuthState checks the key',
}

const failureReason = (failure: JobFailure): string => AGENT_REASON[failure]

/** A failure as an action answers it: its code, and the sentence that says what to do about it. */
export const failureAnswer = (failure: JobFailure): { error: JobFailure; reason: string } => ({
  error: failure,
  reason: failureReason(failure),
})

/** Throws, in an agent's words, a page that lists nothing and says why (`refusalOfPage`). */
export function throwPageRefusal(page: { refused?: ApiFailure } | undefined, drawn: number): void {
  const refused = refusalOfPage(page, drawn)
  if (refused) throw new Error(failureReason(refused))
}

const CODES = Object.keys(MESSAGE_KEY).filter(isFailure)

function isFailure(code: string): code is JobFailure {
  return Object.hasOwn(MESSAGE_KEY, code)
}

/**
 * The code a thrown error carries — what the service throws, `missing`, or `…: missing` once an
 * action passed it on — else `unexpected`.
 */
export function failureOf(error: unknown): JobFailure {
  if (!(error instanceof Error)) return 'unexpected'
  const { message } = error
  return CODES.find(code => message === code || message.endsWith(`: ${code}`)) ?? 'unexpected'
}

/** The refusals the keys can settle, where the way forward is the settings rather than a retry. */
const KEY_FAILURES: ReadonlySet<JobFailure> = new Set<JobFailure>([
  'missing',
  'invalid-credentials',
  'forbidden',
  'plan-restricted',
])

export const isKeyFailure = (failure: JobFailure): boolean => KEY_FAILURES.has(failure)
