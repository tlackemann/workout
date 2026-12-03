import type { ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

/**
 * Classes for a row that is already the last thing on a screen (Summary's Done): in phone mode
 * it stays at the bottom edge while the page scrolls under it. It reaches down through the
 * screen's bottom padding and brings its own, so the home indicator never covers the button.
 */
export const PHONE_STICKY = [
  'phone:sticky phone:bottom-0 phone:z-10 phone:-mb-[max(2rem,env(safe-area-inset-bottom))] phone:mt-auto phone:bg-bg phone:pb-[max(2rem,env(safe-area-inset-bottom))] phone:pt-3',
  // The list fades out under the bar instead of being cut by it: there is more to scroll to.
  'phone:before:pointer-events-none phone:before:absolute phone:before:inset-x-0 phone:before:bottom-full phone:before:h-8 phone:before:bg-linear-to-t phone:before:from-bg phone:before:to-transparent',
].join(' ');

/**
 * Phone only: a screen's main action pinned to the bottom edge, within thumb reach while the
 * list above scrolls. On the TV the same action is a focusable button at the top of the screen.
 */
export function PhoneBar(props: { readonly children: ReactNode }) {
  return <div className={cx('hidden phone:block', PHONE_STICKY)}>{props.children}</div>;
}

const TONE = { work: 'bg-work text-bg', stretch: 'bg-stretch text-bg' } as const;

/** The button inside a `PhoneBar`. Plain on purpose: the D-pad must never land on it. */
export function PhoneAction(props: {
  readonly label: string;
  readonly tone: keyof typeof TONE;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly testId: string;
}) {
  return (
    <button
      type="button"
      onClick={props.onPress}
      disabled={props.disabled}
      data-testid={props.testId}
      className={cx(
        'tap flex h-[7.5rem] w-full items-center justify-center rounded-[1.25rem] font-display text-[3rem] font-bold uppercase tracking-wide disabled:opacity-50',
        TONE[props.tone],
      )}
    >
      {props.label}
    </button>
  );
}

/**
 * Phone only: a way out of a screen that failed to load. The TV has BACK on the remote;
 * a phone opened from the Home Screen has nothing.
 */
export function PhoneBack(props: { readonly onPress: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onPress}
      data-testid="phone-back"
      className="tap hidden h-[6.5rem] items-center justify-center rounded-2xl bg-surface-2 px-10 text-[2.25rem] phone:flex"
    >
      Go back
    </button>
  );
}
