/**
 * Which desktop this page runs on. Keyboard shortcuts are the whole reason it is asked: ⌘ is the
 * command key on macOS and Ctrl everywhere else.
 */
function isMacUserAgent(userAgent: string, platform = ''): boolean {
  return /Mac|iPhone|iPad/.test(platform) || userAgent.includes('Mac OS')
}

/** Read once: a keydown cannot wait, and every chord of a session is signed with it. */
export const IS_MAC =
  typeof navigator !== 'undefined' && isMacUserAgent(navigator.userAgent, navigator.platform)
