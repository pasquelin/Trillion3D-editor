import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  registerAssetPicker,
  type AssetPicker as Picker,
  type AssetPickRequest,
} from '../assetPicker'
import { AssetPickerBody } from './AssetPickerBody'

type Asked = { request: AssetPickRequest; answer: (assetId: string | null) => void }

/**
 * The long way to fill a field — AI Desktop Studio's `AssetPicker`: everything the project holds
 * of the kinds it takes, by folder and by kind, as tiles or as a list.
 *
 * The field's own list is the SHORT way and stays — a material is usually dressed from the four
 * textures beside it, and opening a window for that would be a window per texture. This one is
 * reached from « Browse… » at the foot of that list, and from the field's menu.
 */
export const AssetPicker = memo(function AssetPicker() {
  const [asked, setAsked] = useState<Asked | null>(null)
  /** For `pick`, a closure fixed at mount that cannot see the state — only ever read. */
  const pending = useRef<Asked | null>(null)

  const pick = useCallback<Picker>(
    request =>
      new Promise(answer => {
        // One at a time, and the second is called off rather than stacked: the first is on
        // screen, and answering it for the newcomer would fill a field nobody was looking at.
        if (pending.current) {
          answer(null)
          return
        }

        const question = { request, answer }
        pending.current = question
        setAsked(question)
      }),
    [],
  )

  useEffect(() => registerAssetPicker(pick), [pick])

  if (!asked) return null

  return (
    <AssetPickerBody
      request={asked.request}
      settle={chosen => {
        pending.current = null
        setAsked(null)
        asked.answer(chosen)
      }}
    />
  )
})
