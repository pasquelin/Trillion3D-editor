// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { onAction } from '@/core/actions/registry'
import { clearLog, useLogStore, writeLog } from '@/stores/editor'
import { ActivityToasts } from './ActivityToasts'

beforeEach(() => {
  clearLog()
})

describe('the toasts of the journal', () => {
  it('says a failure out loud, with what broke under it', () => {
    writeLog('error', 'cmd', 'The command failed\nUnexpected token')

    render(<ActivityToasts />)

    expect(screen.getByText('The command failed')).toBeInTheDocument()
    expect(screen.getByText('Unexpected token')).toBeInTheDocument()
  })

  it('stays silent over information and warnings', () => {
    writeLog('info', 'mcp', 'Connected')
    writeLog('warning', 'engine', 'Shadows are off')

    render(<ActivityToasts />)

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  // The viewport's bar already counts a running game's errors; a script throwing every frame
  // would bury the corner.
  it('leaves a running game’s errors to the viewport', () => {
    writeLog('error', 'game', 'player.ts: x is undefined')

    render(<ActivityToasts />)

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  // What a person pressed and waited on: it ends out of sight, and the way to it is on the toast.
  it('announces what a writer asks to, and offers the file it names on a press', async () => {
    writeLog('info', 'skybox', 'Sky exported', {
      reveal: 'Skyboxes/Dusk/Dusk_Rt.png',
      announce: true,
    })
    const revealed: unknown[] = []
    const stop = onAction(event => revealed.push(event.name))
    render(<ActivityToasts />)

    expect(screen.getByText('Sky exported')).toBeInTheDocument()
    expect(revealed).toEqual([])

    await userEvent.click(
      screen.getByRole('button', { name: 'Afficher dans le Navigateur de contenu' }),
    )
    stop()

    expect(revealed).toEqual(['files.reveal'])
    expect(useLogStore.getState().unread).toEqual([])
  })

  it('leaves a line that only names a file to the journal', () => {
    writeLog('info', 'skybox', 'Sky exported', { reveal: 'Skyboxes/Dusk/Dusk_Rt.png' })

    render(<ActivityToasts />)

    expect(screen.queryByText('Sky exported')).toBeNull()
  })

  it('goes once dismissed, and the line stays in the journal', async () => {
    writeLog('error', 'cmd', 'The command failed')
    render(<ActivityToasts />)

    await userEvent.click(screen.getByRole('button', { name: 'Masquer' }))

    expect(screen.queryByText('The command failed')).not.toBeInTheDocument()
    expect(useLogStore.getState().entries).toHaveLength(1)
  })
})
