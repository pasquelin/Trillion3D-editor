import { safeFileName } from '@/model/project'
import { basename, dirname, joinPath } from '@/vfs/types'
import { splitName } from './fileOps'

/** What a bulk rename does to each name: a prefix, a suffix, a text found and replaced. */
export type RenameRule = {
  prefix?: string
  suffix?: string
  find?: string
  replace?: string
  /** Whether `find` matches only its own capitals; by default it ignores case. */
  matchCase?: boolean
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A name under `rule`, its extension kept — a `.scene.json` stays a scene, a `.png` an image:
 * only the stem a person reads is rewritten, then made a name every file system takes.
 */
export function renamedName(name: string, rule: RenameRule): string {
  const [stem, extension] = splitName(name)
  // A function, not a string: a replacement string reads `$&`, `$1`, `$$` as patterns, and the
  // text typed is what the name must hold.
  const replace = () => rule.replace ?? ''
  const found = rule.find
    ? stem.replace(new RegExp(escaped(rule.find), rule.matchCase ? 'g' : 'gi'), replace)
    : stem
  const raw = `${rule.prefix ?? ''}${found}${rule.suffix ?? ''}`
  // A rule that would leave no name at all leaves the name as it was.
  return `${safeFileName(raw.trim() ? raw : stem)}${extension}`
}

/** Every path's new path under `rule`, beside where it is. */
export function renamedPaths(
  paths: readonly string[],
  rule: RenameRule,
): { from: string; to: string }[] {
  return paths.map(from => ({
    from,
    to: joinPath(dirname(from), renamedName(basename(from), rule)),
  }))
}
