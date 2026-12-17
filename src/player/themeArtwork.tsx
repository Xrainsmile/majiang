import { useId } from 'react';
import { motifByName, themeScene, inkColor, type ArtPlacement, type ArtStroke } from './themeArt';

function placeTransform(place: ArtPlacement): string {
  const item = motifByName(place.motif);
  const { x, y, scale } = place;
  if (!place.flipX && !place.flipY) return `translate(${x} ${y}) scale(${scale})`;
  const ox = place.flipX ? item.w * scale : 0;
  const oy = place.flipY ? item.h * scale : 0;
  const sx = place.flipX ? -scale : scale;
  const sy = place.flipY ? -scale : scale;
  return `translate(${x + ox} ${y + oy}) scale(${sx} ${sy})`;
}

function pathD(line: ArtStroke): string {
  if (!line.closed) return line.d;
  return /[zZ]\s*$/.test(line.d) ? line.d : `${line.d} Z`;
}

function FeltStops({ id, gradient }: { id: string; gradient: readonly [string, string, string] }): React.JSX.Element {
  if (id === 'rosewood') {
    return (
      <>
        <stop offset='0%' stopColor='#6e3425' />
        <stop offset='42%' stopColor='#4a251c' />
        <stop offset='78%' stopColor='#2a120e' />
        <stop offset='100%' stopColor='#240d09' />
      </>
    );
  }
  if (id === 'festival') {
    return (
      <>
        <stop offset='0%' stopColor='#94252f' />
        <stop offset='40%' stopColor='#6b1d24' />
        <stop offset='100%' stopColor='#360a10' />
      </>
    );
  }
  return (
    <>
      <stop offset='0%' stopColor={gradient[2]} />
      <stop offset='48%' stopColor={gradient[1]} />
      <stop offset='100%' stopColor={gradient[0]} />
    </>
  );
}

/** 桌布。card 是装扮卡上的完整小景，backdrop 铺在首页边距。 */
export function ThemeArtwork({
  themeId,
  variant = 'card',
}: {
  themeId: string;
  variant?: 'card' | 'backdrop';
}): React.JSX.Element {
  const scene = themeScene(themeId, variant);
  const gradId = `felt-${scene.id}-${variant}-${useId().replace(/:/g, '')}`;
  const inkOpacity = variant === 'card' ? 1 : scene.id === 'classic' ? 0.72 : 0.84;
  return (
    <svg
      className={variant === 'backdrop' ? 'theme-backdrop-svg' : 'theme-card-svg'}
      viewBox={`0 0 ${scene.w} ${scene.h}`}
      preserveAspectRatio={variant === 'backdrop' ? 'xMidYMid slice' : 'xMidYMid meet'}
      aria-hidden='true'
    >
      <defs>
        <radialGradient id={gradId} cx='50%' cy='42%' r='72%'>
          <FeltStops id={scene.id} gradient={scene.gradient} />
        </radialGradient>
      </defs>
      <rect width={scene.w} height={scene.h} fill={`url(#${gradId})`} />
      <g opacity={inkOpacity}>
        {scene.placements.map((place, index) => {
          const item = motifByName(place.motif);
          const mag = Math.abs(place.scale) || 1;
          return (
            <g key={`${place.motif}-${index}`} transform={placeTransform(place)} opacity={place.opacity ?? 1}>
              {item.strokes.map((line, strokeIndex) => {
                const tone = line.stroke === 'none' ? undefined : (line.stroke ?? line.ink);
                return (
                  <path
                    key={strokeIndex}
                    d={pathD(line)}
                    fill={line.fill ? inkColor(scene.id, line.fill) : 'none'}
                    fillOpacity={line.fill ? line.fillOpacity ?? 1 : undefined}
                    stroke={tone ? inkColor(scene.id, tone) : 'none'}
                    strokeWidth={tone && line.width > 0 ? line.width / mag : undefined}
                    strokeDasharray={line.dash?.length ? line.dash.map((seg) => seg / mag).join(' ') : undefined}
                    strokeLinecap='round'
                    strokeLinejoin='round'
                    opacity={line.opacity ?? 1}
                  />
                );
              })}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
