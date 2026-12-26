interface BallBadgeProps {
  badge: string;
  size?: 'sm' | 'md';
}

export function BallBadge({ badge, size = 'md' }: BallBadgeProps) {
  const isWicket = badge === 'W' || badge.startsWith('W+');
  const isSix = badge === '6';
  const isFour = badge === '4';
  const isExtra =
    badge.includes('Wd') || badge.includes('NB') || badge.includes('B') || badge.includes('LB');
  const isDot = badge === '0';

  let styleClass = 'bg-slate-100 text-slate-800 border border-slate-200';
  if (isWicket) {
    styleClass = 'bg-red-600 text-white border border-red-700';
  } else if (isSix) {
    styleClass = 'bg-emerald-700 text-white border border-emerald-800';
  } else if (isFour) {
    styleClass = 'bg-blue-700 text-white border border-blue-800';
  } else if (isExtra) {
    styleClass = 'bg-amber-100 text-amber-900 border border-amber-300';
  } else if (isDot) {
    styleClass = 'bg-slate-100 text-slate-500 border border-slate-200';
  }

  const sizeClass =
    size === 'sm'
      ? 'h-6 min-w-6 px-1.5 text-[11px]'
      : 'h-7 min-w-7 px-2 text-xs';

  return (
    <span
      className={`inline-flex items-center justify-center rounded font-mono-num font-bold whitespace-nowrap shrink-0 ${sizeClass} ${styleClass}`}
      aria-label={isWicket ? `Wicket (${badge})` : `${badge} runs`}
    >
      {badge}
    </span>
  );
}
