import { mdiRobotOutline } from '@mdi/js'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { MenuRow } from '@/components/MenuRow'
import { StatusFlyout } from '@/components/StatusFlyout'
import { UiIcon } from '@/components/UiIcon'
import { act, onAction, type ActionEvent } from '@/core/actions/registry'
import { timeAgo } from '@/helpers/relativeTime'
import { HINT_TOP } from '@/helpers/tooltip'
import {
  bridgeChoice,
  bridgeLink,
  isLooking,
  onBridgeChoice,
  onBridgeLink,
} from '@/mcp/bridgeClient'
import { useEditorStore, type BridgeState } from '@/stores/editor'
import { COMMANDS } from './commands'

const subscribeLink = (change: () => void) => onBridgeLink(() => change())

/** What the panel says of each state, at more length than the status line. */
const STATE_LINE: Record<BridgeState, string> = {
  connected: 'mcp.connected',
  connecting: 'status.bridgeLooking',
  off: 'mcp.unavailable',
  disabled: 'status.bridgeStopped',
}

/**
 * The AI connection, in the status line. Hidden only on the published site before anyone chose
 * « Connecter Claude »: once it has been turned off, it stays, so it can be turned on again here.
 */
export function BridgeStatus() {
  const { t } = useTranslation()
  const bridge = useEditorStore(state => state.bridge)
  const chosen = useSyncExternalStore(onBridgeChoice, bridgeChoice)
  const activity = useEditorStore(state => state.agentActivity)
  const [last, setLast] = useState<ActionEvent | null>(null)
  // Bumped to close the panel: its button opens a modal, and the flyout would sit over it.
  const [shut, setShut] = useState(0)

  useEffect(
    () =>
      onAction(event => {
        if (event.source === 'mcp' || event.source === 'webmcp') setLast(event)
      }),
    [],
  )

  if (!isLooking(bridge) && chosen === null) return null

  return (
    <StatusFlyout
      key={shut}
      label={t('status.bridgeOpen')}
      hint={t('status.bridgeOpenHint')}
      face={
        <>
          <UiIcon path={mdiRobotOutline} size={12} />
          <span className="max-w-48 truncate">{activity ?? t(`status.bridge.${bridge}`)}</span>
        </>
      }
      panel={
        <BridgePanel
          bridge={bridge}
          last={last}
          onSetup={() => {
            setShut(count => count + 1)
            COMMANDS.mcpSetup()
          }}
        />
      }
    />
  )
}

function BridgePanel({
  bridge,
  last,
  onSetup,
}: {
  bridge: BridgeState
  last: ActionEvent | null
  onSetup: () => void
}) {
  const { t, i18n } = useTranslation()
  const link = useSyncExternalStore(subscribeLink, bridgeLink)
  const looking = isLooking(bridge)
  // Only the connected line has a hole: the bridge's version.
  const state = t(STATE_LINE[bridge], { version: link?.version ?? '?' })

  return (
    <div className="text-tiny flex w-80 flex-col gap-2 p-2">
      <p className="text-text">{state}</p>
      <p className="text-muted">
        {last
          ? t('status.lastAction', {
              action: last.name,
              when: timeAgo(new Date(last.at).toISOString(), i18n.language),
            })
          : t('status.noAction')}
      </p>
      {/* Settings › « Connecter Claude », through the same action: one choice, two ways to it. */}
      <MenuRow
        label={t('help.mcp.connect')}
        tick="on-off"
        checked={looking}
        tip={HINT_TOP(t('status.bridgeSwitchHint'))}
        onSelect={() => act('editor.setSetting', { path: 'mcp.connect', value: !looking })}
      />
      <Button className="self-start" {...HINT_TOP(t('menus.hints.mcpSetup'))} onClick={onSetup}>
        {t('menus.items.mcpSetup')}
      </Button>
    </div>
  )
}
