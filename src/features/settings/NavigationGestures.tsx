import type { TFunction } from 'i18next'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { schemeFor, type GestureChord } from '@shared/domain/navigationPreset'
import { WINDOW_CAPTION, WINDOW_GROUP_LABEL } from '@/components/windowStyles'
import { cn } from '@/helpers/cn'
import { useStagedNavigation } from './useStagedNavigation'

const BUTTONS = ['left', 'middle', 'right']

/** A chord in words: `Alt + clic gauche`. */
function chordText(chord: GestureChord, t: TFunction): string {
  const button = t(`settings.navigationGestures.${BUTTONS[chord.button] ?? 'left'}`)
  const modifiers = [chord.ctrl && 'ctrl', chord.alt && 'alt', chord.shift && 'shift']
    .filter((part): part is string => typeof part === 'string')
    .map(part => t(`settings.navigationGestures.${part}`))
  const pressed =
    chord.held === undefined ? button : t('settings.navigationGestures.ontoLeft', { button })
  const text = [...modifiers, pressed].join(' + ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const chordsText = (chords: readonly GestureChord[], t: TFunction): string =>
  chords.map(chord => chordText(chord, t)).join(t('settings.navigationGestures.or'))

/**
 * What the mouse does under the scheme being edited, read off the very table the viewport reads.
 * The editor's own, under ADS's rows: a scheme is chosen by name, and the name alone does not say
 * which button turns the view.
 */
export function NavigationGestures() {
  const { t } = useTranslation()
  const [preset, custom] = useStagedNavigation()
  const scheme = useMemo(() => schemeFor(preset, custom), [preset, custom])
  const marquee = chordsText(scheme.marquee, t)
  const walks = scheme.walk.length > 0
  const walk: [string, string][] = walks ? [['walk', chordsText(scheme.walk, t)]] : []
  const rows: [string, string][] = [
    ['orbit', chordsText(scheme.orbit, t)],
    ['pan', chordsText(scheme.pan, t)],
    ['dolly', chordsText(scheme.dolly, t)],
    ...walk,
    // A flat view, which a walk cannot move, draws the rectangle on the walk's chord.
    [
      'marquee',
      walks ? t('settings.navigationGestures.marqueeFlat', { chords: marquee }) : marquee,
    ],
    ['wheel', t('settings.navigationGestures.wheelValue')],
    ['look', t('settings.navigationGestures.lookValue')],
    ['fly', t(`settings.navigationCustomFly.${scheme.fly}`)],
  ]
  return (
    <section className="mt-5">
      <h3 className={WINDOW_GROUP_LABEL}>{t('settings.navigationGestures.title')}</h3>
      <dl className={cn(WINDOW_CAPTION, 'grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5')}>
        {rows.map(([gesture, value]) => (
          <div key={gesture} className="contents">
            <dt>{t(`settings.navigationGestures.${gesture}`)}</dt>
            <dd className="text-base-content">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
