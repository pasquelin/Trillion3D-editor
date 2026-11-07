import { useEffect, useState } from 'react'
import type { PageBlock } from './compileRoute'
import { pageBlock, pageBlockNow } from './compileAvailability'

/** Why the page cannot compile, read again once `engine.json` says whether the module is there. */
export function usePageBlock(): PageBlock | null {
  const [block, setBlock] = useState(pageBlockNow)
  useEffect(() => {
    let alive = true
    void pageBlock().then(read => alive && setBlock(read))
    return () => {
      alive = false
    }
  }, [])
  return block
}
