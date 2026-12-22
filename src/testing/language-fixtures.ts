/**
 * The language a node suite reads the editor in: French, the reference its words are asserted in,
 * whatever machine runs it. Node's navigator follows the runner's locale (LANG), so those suites
 * failed under another (a shell started with C.UTF-8 read English). jsdom's navigator says en-US
 * on every machine, and is left as its suites were written for. The editor reads `languages`, and
 * `language` only where that list is empty; both are set so the navigator never answers two.
 */
if (typeof document === 'undefined') {
  Object.defineProperty(navigator, 'language', { value: 'fr-FR', configurable: true })
  Object.defineProperty(navigator, 'languages', { value: ['fr-FR'], configurable: true })
}
