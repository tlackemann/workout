import type { ReactNode } from 'react';
import { useNow } from '../timer/useNow.ts';
import { formatTimeOfDay } from '../lib/format.ts';
import { cx } from '../lib/cx.ts';
import { ChevronLeftIcon } from './icons.tsx';

export function Clock() {
  const now = useNow(1000);
  return <span className="tabular text-dim">{formatTimeOfDay(now)}</span>;
}

/**
 * Full-screen page inside the 5% TV safe area, with an optional header row.
 * On a phone it is as tall as its content (the page scrolls), the clock goes (the phone has one),
 * and `back` puts a chevron by the title: there is no remote BACK key to leave with.
 */
export function Screen(props: {
  readonly children: ReactNode;
  readonly title?: ReactNode;
  readonly aside?: ReactNode;
  readonly className?: string;
  readonly testId?: string;
  /** Phone only: where the header's back chevron goes. Leave out on screens with their own way out. */
  readonly back?: () => void;
}) {
  return (
    <main data-testid={props.testId} className={cx('safe flex h-full flex-col phone:h-auto phone:min-h-dvh', props.className)}>
      {(props.title || props.aside) && (
        <header className="mb-8 flex items-baseline justify-between gap-8 phone:mb-5 phone:items-center phone:gap-3">
          {props.back && (
            <button
              type="button"
              onClick={props.back}
              aria-label="Back"
              data-testid="back"
              className="tap -ml-3 hidden h-[5.5rem] w-[5.5rem] shrink-0 items-center justify-center rounded-full text-dim phone:flex"
            >
              <ChevronLeftIcon className="h-[3.5rem] w-[3.5rem]" />
            </button>
          )}
          <div className="font-display text-[3rem] font-semibold uppercase tracking-wide text-dim phone:min-w-0 phone:flex-1 phone:truncate">{props.title}</div>
          <div className="flex items-baseline gap-8 text-[1.75rem] phone:shrink-0">
            {props.aside}
            <span className="phone:hidden">
              <Clock />
            </span>
          </div>
        </header>
      )}
      {props.children}
    </main>
  );
}

/** Loading, error and empty states. On a phone it fills the screen it stands in for. */
export function Centered(props: { readonly children: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 text-center phone:min-h-dvh phone:px-[max(2rem,env(safe-area-inset-left))] phone:py-[max(2rem,env(safe-area-inset-top))]">
      {props.children}
    </div>
  );
}
