import { mdiPlus } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { ToolButton } from '@/components/ToolButton'
import { runCommand } from './commandRunner'
import { useEditorHeld } from './editorHeld'

/**
 * Above the tool icons rather than in the Content Browser's header: it stays reachable when every
 * panel is closed.
 *
 * It makes the same thing everywhere: the one window that offers both a project and a document,
 * ordered by the document in front — and it is never disabled once the editor has loaded, a
 * project being makeable with no project; greyed while it loads, as every control is. It runs
 * `app.new`, File › New…'s own command, so the two are one gesture.
 */
export function RailNewButton() {
  const { t } = useTranslation()
  const starting = useEditorHeld() === 'starting'

  return (
    <ToolButton
      icon={mdiPlus}
      iconSize={22}
      label={t('documents.new')}
      // The command's own help under the name: a tooltip saying « New document » alone repeats
      // what the glyph is called, and the window it opens makes projects too.
      description={t(starting ? 'editorStart.heldStarting' : 'commands.appNew.help')}
      disabled={starting}
      tooltip={TIP_RIGHT}
      onClick={() => void runCommand('app.new')}
      // Filled, unlike every tool icon around it: this one acts, the others only switch what is
      // shown. A grey plus among grey glyphs is a plus nobody finds.
      className="bg-create hover:bg-create-hover text-create-content hover:text-create-content size-(--sc-rail-button) rounded-(--radius-sc-md)"
    />
  )
}
