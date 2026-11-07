import { readRecents, rememberRecent } from '@/helpers/recents'

/** The Palette's two sections that are no family of nodes, as Place Actors has them. */
export const RECENT_SECTION = 'recent'
export const BASIC_SECTION = 'basic'

/** What most graphs start from: a Basic section lists these first, whatever their family. */
const BASIC_KINDS = [
  'constant',
  'scalarParameter',
  'vectorParameter',
  'textureSample',
  'texCoord',
  'multiply',
  'add',
  'lerp',
]

const RECENT_KEY = 't3d-editor.recentNodes'

/** Of the kinds this graph can hold, those of the Basic section. */
export const basicKinds = (kinds: readonly string[]): string[] =>
  BASIC_KINDS.filter(kind => kinds.includes(kind))

/** Of the kinds this graph can hold, those last added, the latest first. */
export const recentKinds = (kinds: readonly string[]): string[] =>
  readRecents(RECENT_KEY).filter(kind => kinds.includes(kind))

export const rememberKind = (kind: string): void => rememberRecent(RECENT_KEY, kind)
