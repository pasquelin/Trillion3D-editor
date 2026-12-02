import { WithStartScreen } from '@/features/shell/EditorStartScreen'
import { Shell } from '@/features/shell/Shell'
import { followDocumentFamily } from '@/features/generation/documentFamily'
import { connectLanding } from '@/features/generation/landing'
import { connectPictureLanding } from '@/features/image/aiLanding'
import { useAppearance } from '@/hooks/useAppearance'
import { useConnections } from '@/hooks/useConnections'
import { useAccounts } from '@/stores/accounts'
import { useSettings } from '@/stores/appearance'
import { useJobs } from '@/stores/jobs'

/** Where generated results land: followed for the life of the window, as the stores are. */
const landResults = async () => connectLanding()
/** A picture's own generations, landing back in it as layers. */
const landInPictures = async () => connectPictureLanding()
/** What the generator makes, following the tab in front. */
const followFamily = async () => followDocumentFamily()

export function App() {
  const connectSettings = useSettings(state => state.connect)
  const connectAccounts = useAccounts(state => state.connect)
  const connectJobs = useJobs(state => state.connect)
  useConnections([
    connectSettings,
    connectAccounts,
    connectJobs,
    landResults,
    landInPictures,
    followFamily,
  ])
  useAppearance()

  return (
    <WithStartScreen>
      <Shell />
    </WithStartScreen>
  )
}
