import { PANEL_SCROLL } from '@/components/panelStyles'
import { cn } from '@/helpers/cn'
import { CharacterModelInfo } from './CharacterModelInfo'

/** The Details of a character's tab: what the model is made of. Its motions have their window. */
export function CharacterDetails({ path }: { path: string }) {
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <CharacterModelInfo path={path} />
    </div>
  )
}
