import { PropertyLine } from '@/components/PropertyLine'
import type { FadeStop } from '../moduleFields'

type ParticleGradientFieldProps = {
  label: string
  hint?: Record<string, string>
  /** At birth, from Initialize Particle; at death, what this module really plays (`playedEnd`). */
  start: FadeStop
  end: FadeStop
}

/** `#rrggbb` and an opacity as a CSS colour. */
function cssColour({ color, opacity }: FadeStop): string {
  const channel = (at: number) => parseInt(color.slice(at, at + 2), 16)
  return `rgb(${channel(1)} ${channel(3)} ${channel(5)} / ${opacity})`
}

/**
 * A particle's colour over its life, as the engine plays it: one straight run from the colour it is
 * born with to the one it dies with, opacity included, laid over the surface so a fade shows. It is
 * what the two stops below it draw, not a control: the engine fades linearly, between two stops.
 */
export function ParticleGradientField({ label, hint, start, end }: ParticleGradientFieldProps) {
  return (
    <PropertyLine label={label} root="div" hint={hint}>
      <div
        role="img"
        aria-label={label}
        className="border-border bg-surface h-(--sc-control-inline) min-w-0 flex-1 rounded-(--radius-sc-sm) border"
        // The two stops are the file's colours: data drawn, not a design value.
        style={{
          backgroundImage: `linear-gradient(to right, ${cssColour(start)}, ${cssColour(end)})`,
        }}
      />
    </PropertyLine>
  )
}
