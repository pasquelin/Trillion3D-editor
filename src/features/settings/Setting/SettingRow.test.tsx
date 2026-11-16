// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render } from '@/testing/library-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { useSettingsDraft } from '@/stores/settingsDraft'
import { descriptorAt } from '../registry'
import { SettingRow } from './SettingRow'

afterEach(() => useSettingsDraft.getState().cancel())

describe('a setting’s row', () => {
  // The Output Log names a value it drops — its module switched off, the value refused — by what
  // the person reads on the row, never by the key it is stored under.
  it('stages its value under its title as the person reads it, and its page’s module', () => {
    const descriptor = descriptorAt('audio.master.maxCount')
    if (!descriptor) throw new Error('no setting audio.master.maxCount')
    render(<SettingRow descriptor={descriptor} waitsOn={undefined} />)

    const control = document.getElementById(`setting-${descriptor.path}`)
    if (!control) throw new Error('no control for audio.master.maxCount')
    fireEvent.change(control, { target: { value: '8' } })

    const staged = useSettingsDraft.getState().staged[descriptor.path]
    expect(staged?.value).toBe(8)
    expect(staged?.label).toBe(i18n.t(descriptor.titleKey))
    expect(staged?.label).not.toBe(descriptor.titleKey)
    expect(staged?.module).toBe('audio')
  })
})
