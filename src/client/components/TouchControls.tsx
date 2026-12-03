import { cx } from '../lib/cx.ts';
import { MenuIcon, MinusIcon, PlusIcon } from './icons.tsx';

/**
 * The players' on-screen controls for a phone. Plain buttons, shown only in phone mode:
 * the TV never renders them and the D-pad can't reach them.
 */

/** Round − / + beside a number: what ◀ ▶ and ▲ ▼ do on the remote. */
export function StepTouch(props: { readonly direction: 1 | -1; readonly label: string; readonly onStep: () => void; readonly testId?: string }) {
  const Glyph = props.direction === 1 ? PlusIcon : MinusIcon;
  return (
    <button
      type="button"
      onClick={props.onStep}
      aria-label={props.label}
      data-testid={props.testId}
      className="tap hidden h-[6.5rem] w-[6.5rem] shrink-0 items-center justify-center rounded-full bg-surface-2 text-text phone:flex"
    >
      <Glyph className="h-[3rem] w-[3rem]" />
    </button>
  );
}

const TONE = {
  work: 'bg-work text-bg',
  ready: 'bg-ready text-bg',
  /** Optional, not urgent (skipping a rest, moving on before a hold ends): outlined so it doesn't shout. */
  rest: 'border-2 border-rest text-rest',
  hold: 'border-2 border-stretch text-stretch',
} as const;

export type TouchTone = keyof typeof TONE;

/** The big button under the thumb: what OK does on the remote. */
export function PrimaryTouch(props: { readonly label: string; readonly tone: TouchTone; readonly onPress: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onPress}
      data-testid="touch-primary"
      className={cx(
        'tap mt-4 hidden h-[8rem] w-full shrink-0 items-center justify-center rounded-[1.5rem] font-display text-[3rem] font-bold uppercase tracking-wide phone:flex',
        TONE[props.tone],
      )}
    >
      {props.label}
    </button>
  );
}

/** Opens the pause menu: what BACK does on the remote. */
export function MenuTouch(props: { readonly onPress: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onPress}
      aria-label="Pause and open the menu"
      data-testid="touch-menu"
      className="tap -mr-2 hidden h-[5.5rem] w-[5.5rem] shrink-0 items-center justify-center rounded-full text-dim phone:flex"
    >
      <MenuIcon className="h-[3.25rem] w-[3.25rem]" />
    </button>
  );
}

/** A quiet full-width button inside a sheet (Back, Cancel). */
export function SheetTouch(props: { readonly label: string; readonly onPress: () => void; readonly testId?: string }) {
  return (
    <button
      type="button"
      onClick={props.onPress}
      data-testid={props.testId}
      className="tap mt-3 hidden h-[6.5rem] w-full items-center justify-center rounded-[1rem] border-2 border-line text-[2.25rem] text-dim phone:flex"
    >
      {props.label}
    </button>
  );
}
