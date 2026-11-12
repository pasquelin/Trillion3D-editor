/**
 * The part of AI Desktop Studio's `shared/domain/fileName.ts` the editor reads: how two names are
 * told to be the same file. The rest of that module turns a typed title into a file name, which
 * the editor does with its own rule (`safeFileName` in `model/project.ts`).
 */

/**
 * Whether two names are the same FILE, which is not the same question as being equal.
 *
 * Its one caller in each domain used to spell it out: renaming `Ruelle.png` to `ruelle.png` is
 * one file changing case, not a collision with another — and asking the disk would refuse the
 * rename against the very file being renamed.
 */
export function isSameFileName(one: string, other: string): boolean {
  return foldForFileName(one) === foldForFileName(other)
}

/**
 * Two names that would land on the same file, folded together.
 *
 * Case, because APFS and NTFS both ignore it; and NFC, because APFS stores decomposed while
 * most keyboards send composed — `Été` typed twice can arrive as two different strings for the
 * same six bytes on screen.
 *
 * Deliberately NOT `foldForSearch`: stripping diacritics would make `Été` and `Ete` collide, and
 * those are two different files on every system there is.
 */
export function foldForFileName(name: string): string {
  // Lower case first: NFC after it, a folded name folds to itself — a few letters lowered after
  // NFC (`T` with a combining diaeresis) compose anew, and folded twice would read as another.
  return name.toLowerCase().normalize('NFC')
}

/** `2026-11-05_14-03-22`: sortable, and a valid name in every store. */
export function trashStamp(now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  return `${day}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
}
