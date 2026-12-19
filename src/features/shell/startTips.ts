/**
 * The tips the start screen turns through while the editor loads, each said by
 * `editorStart.tips.<tip>.title` and `.body`, in the order of the bundles; `docs/loading-tips.md`
 * says what each picture shows.
 *
 * No import: the build reads this module too, to write the start page of each language
 * (`scripts/language-pages.ts`).
 */
export const START_TIPS: readonly string[] = [
  'playInEditor',
  'startFromTemplate',
  'moveRotateScale',
  'frameSelection',
  'quadView',
  'snapToFloor',
  'isolateSelection',
  'cameraBookmarks',
  'duplicateAndGroup',
  'sculptTerrain',
  'paintAndScatter',
  'addLights',
  'skyDocument',
  'renderQuality',
  'collisionPreset',
  'triggerZone',
  'writeScripts',
  'buildInterface',
  'animateSequence',
  'exportWebPage',
  'connectAiAgent',
  'undoHistory',
]

/** How long a tip stands before the next one comes: the time to read two sentences, unhurried. */
export const TIP_MS = 7000

/**
 * The size every tip's picture is taken at (`scripts/capture-tips.ts`), written on its `<img>` so
 * the card holds its room before the picture arrives.
 */
export const TIP_PICTURE = { width: 800, height: 450 }

/** A tip's picture: one for every language, taken in English. */
export const tipPicture = (tip: string): string => `/tips/${tip}.webp`

/**
 * Every tip once, in a random order (Fisher–Yates) that begins with `first` when it is one: the
 * tip the page already shows before the editor draws its own screen, so the card does not change
 * under the reader's eyes as it does.
 */
export function tipOrder(first: string | null, random: () => number = Math.random): string[] {
  const order = START_TIPS.filter(tip => tip !== first)
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1))
    const kept = order[index]
    order[index] = order[other]
    order[other] = kept
  }
  return first !== null && START_TIPS.includes(first) ? [first, ...order] : order
}
