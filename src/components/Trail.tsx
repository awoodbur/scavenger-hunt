/**
 * The signature progress device: a winding trail with one lantern per stop.
 * Solved stops are lit; the current stop glows. Never reveals puzzle content.
 */
export function Trail({
  total,
  solved,
  color = '#ffb627',
  size = 'lg',
  tone = 'night',
}: {
  total: number;
  solved: number;
  color?: string;
  size?: 'sm' | 'lg';
  tone?: 'night' | 'chalk';
}) {
  const W = 300;
  const H = size === 'lg' ? 44 : 30;
  const r = size === 'lg' ? 7 : 5;
  const pad = r + 3;
  const amp = H / 2 - pad;
  const pts = Array.from({ length: total }, (_, i) => ({
    x: total === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (total - 1),
    y: H / 2 + (i % 2 === 0 ? -amp : amp) * (total > 1 ? 1 : 0),
  }));
  const d = pts.reduce((acc, p, i) => {
    if (i === 0) return `M${p.x},${p.y}`;
    const prev = pts[i - 1];
    const mx = (prev.x + p.x) / 2;
    return `${acc} C${mx},${prev.y} ${mx},${p.y} ${p.x},${p.y}`;
  }, '');
  const dim = tone === 'night' ? 'rgb(255 255 255 / 0.22)' : 'rgb(24 34 48 / 0.18)';
  const hollow = tone === 'night' ? '#10233a' : '#ffffff';

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full overflow-visible" role="img" aria-label={`${solved} of ${total} stops solved`}>
      <path d={d} fill="none" stroke={dim} strokeWidth={size === 'lg' ? 2.5 : 2} strokeDasharray="5 6" strokeLinecap="round" />
      {pts.map((p, i) => {
        const lit = i < solved;
        const current = i === solved && solved < total;
        return (
          <g key={i}>
            {current && <circle cx={p.x} cy={p.y} r={r * 2} fill={color} opacity={0.28} className="animate-flicker" />}
            <circle
              cx={p.x}
              cy={p.y}
              r={r}
              fill={lit ? color : current ? hollow : dim}
              stroke={lit || current ? color : 'none'}
              strokeWidth={2}
              style={{ transition: 'fill 500ms ease' }}
            />
            {lit && size === 'lg' && <circle cx={p.x - r * 0.3} cy={p.y - r * 0.3} r={r * 0.32} fill="#fff" opacity={0.7} />}
          </g>
        );
      })}
    </svg>
  );
}
