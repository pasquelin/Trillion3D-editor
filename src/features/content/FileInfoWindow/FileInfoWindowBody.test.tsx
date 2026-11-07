// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, within } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import type { FileInfo } from '../fileInfo'
import { FileInfoWindowBody } from './FileInfoWindowBody'

const SCRIPT: FileInfo = {
  path: 'Scripts/A.ts',
  name: 'A.ts',
  kind: 'file',
  type: 'script',
  bytes: 2048,
  modified: Date.UTC(2026, 10, 6),
  usedBy: [{ path: 'Scenes/Main.scene.json', type: 'level', bytes: 10 }],
  document: true,
  uses: [{ path: 'Audio/hit.wav', type: 'audio', bytes: 1024 }],
  totalBytes: 3072,
}

const ignore = () => undefined

describe("the file information window's runs", () => {
  it('reads the file out, its size with what it uses beside its own', () => {
    const { getByText } = within(
      render(<FileInfoWindowBody id="general" info={SCRIPT} onFollow={ignore} />).container,
    )

    expect(getByText('Scripts/A.ts')).toBeTruthy()
    expect(getByText(/^2,0\sKio$/)).toBeTruthy()
    expect(getByText('Avec ce qu’il utilise')).toBeTruthy()
    expect(getByText(/^3,0\sKio$/)).toBeTruthy()
  })

  /** ADS's « Utilisé par »: each document labelled by its kind. */
  it('lists who uses it, each by its kind, and what it uses', () => {
    const used = within(
      render(<FileInfoWindowBody id="uses" info={SCRIPT} onFollow={ignore} />).container,
    )
    expect(used.getByText('Scène')).toBeTruthy()
    expect(used.getByText('Scenes/Main.scene.json')).toBeTruthy()

    const uses = within(
      render(<FileInfoWindowBody id="dependencies" info={SCRIPT} onFollow={ignore} />).container,
    )
    expect(uses.getByText('Son')).toBeTruthy()
    expect(uses.getByText('Audio/hit.wav')).toBeTruthy()
  })

  it('says in words that nothing uses it, rather than drawing an empty run', () => {
    const { getByText } = within(
      render(<FileInfoWindowBody id="uses" info={{ ...SCRIPT, usedBy: [] }} onFollow={ignore} />)
        .container,
    )

    expect(getByText('Aucun document du projet ne cite ce fichier.')).toBeTruthy()
  })

  /** A citation is a node one walks to. */
  it('follows a citation when its path is pressed', () => {
    const followed: string[] = []
    const { getByText } = within(
      render(<FileInfoWindowBody id="uses" info={SCRIPT} onFollow={path => followed.push(path)} />)
        .container,
    )

    fireEvent.click(getByText('Scenes/Main.scene.json'))
    expect(followed).toEqual(['Scenes/Main.scene.json'])
  })
})
