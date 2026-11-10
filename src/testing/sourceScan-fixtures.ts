/**
 * The options of a test that parses every source file of the editor (`known-keys`,
 * `no-hardcoded-text`): alone it takes a second or two, beside the whole suite on a busy machine
 * it passed the default five seconds, with nothing wrong.
 */
export const READS_EVERY_FILE = { timeout: 30_000 }
