import { cx, initials, monogramTone } from '../lib/format';

const SIZES = {
  sm: 'h-9 w-9 rounded-xl text-[11px]',
  md: 'h-11 w-11 rounded-[14px] text-sm',
  lg: 'h-14 w-14 rounded-2xl text-base',
  xl: 'h-20 w-20 rounded-[22px] text-2xl',
};

export function Monogram({
  name,
  seed,
  size = 'md',
  className,
}: {
  name: string;
  seed?: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const tone = monogramTone(seed || name);
  return (
    <span
      aria-hidden="true"
      className={cx('inline-flex shrink-0 select-none items-center justify-center font-display font-semibold tracking-tight', SIZES[size], className)}
      style={{ backgroundColor: tone.bg, color: tone.fg }}
    >
      {initials(name)}
    </span>
  );
}
