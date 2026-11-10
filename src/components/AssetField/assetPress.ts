/**
 * A press, as the button wears it and as the menu reads it: what it is called, what it explains,
 * and the glyph a row of the list draws beside it.
 *
 * Its own module because both halves of the field need it — a type the parent declared and the
 * child re-imported is what `import-cycles.test.ts` catches.
 */
export type AssetPress = { label: string; hint: string; run: () => void; icon?: string }
