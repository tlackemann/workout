import type { ReactNode } from 'react';
import { FocusButton } from '../../components/FocusButton.tsx';
import { cx } from '../../lib/cx.ts';

const ROW = 'flex items-center justify-between gap-8 rounded-[1rem] bg-surface px-8 py-4 phone:min-h-[6.5rem] phone:gap-4 phone:px-5 phone:py-3';
/** Phone, when the value is a name rather than a number: the label gets its own line above the control. */
const STACKED = 'phone:flex-col phone:items-stretch phone:gap-2 phone:py-4';

/** Labels a run of sections by whose settings they are: one profile's, or the shared gym's. */
export function GroupHeading(props: { readonly title: string; readonly hint: string; readonly testId?: string }) {
  return (
    <header className="mb-6 border-b-2 border-line pb-3" data-testid={props.testId}>
      <h2 className="font-display text-[3.5rem] font-bold uppercase leading-tight tracking-wide">{props.title}</h2>
      <p className="text-[1.75rem] text-faint">{props.hint}</p>
    </header>
  );
}

export function Section(props: { readonly title: string; readonly hint?: string; readonly children: ReactNode }) {
  return (
    <section className="mb-10">
      <h3 className="font-display text-[3rem] font-semibold uppercase tracking-wide text-dim">{props.title}</h3>
      {props.hint && <p className="mb-3 text-[1.75rem] text-faint">{props.hint}</p>}
      <div className="grid gap-3">{props.children}</div>
    </section>
  );
}

export function ToggleRow(props: { readonly label: string; readonly on: boolean; readonly onToggle: () => void; readonly testId?: string }) {
  return (
    <FocusButton flat onPress={props.onToggle} testId={props.testId} className={ROW}>
      <span className="text-[2.25rem] phone:leading-tight">{props.label}</span>
      <span
        className={cx(
          'rounded-full px-6 py-1 text-[1.75rem] font-semibold phone:shrink-0',
          props.on ? 'bg-good text-bg' : 'border-2 border-line text-faint',
        )}
      >
        {props.on ? 'On' : 'Off'}
      </span>
    </FocusButton>
  );
}

function StepButton(props: { readonly label: string; readonly onPress: () => void }) {
  return (
    <span
      role="button"
      onClick={(e) => {
        e.stopPropagation();
        props.onPress();
      }}
      className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 font-display text-[2.5rem] text-dim phone:h-[5.5rem] phone:w-[5.5rem] phone:shrink-0 phone:text-[3rem]"
    >
      {props.label}
    </span>
  );
}

/** ◀▶ adjusts the value (and the − / + buttons do the same for touch). ▲▼ moves between rows. */
export function StepperRow(props: {
  readonly label: ReactNode;
  readonly value: string;
  readonly onStep: (direction: 1 | -1) => void;
  readonly testId?: string;
  /** Phone only: label above, control across the full width (for values too long to share a line). */
  readonly stacked?: boolean;
}) {
  return (
    <FocusButton
      flat
      testId={props.testId}
      onArrow={(direction) => {
        if (direction === 'left' || direction === 'right') {
          props.onStep(direction === 'right' ? 1 : -1);
          return false;
        }
        return true;
      }}
      className={cx(ROW, props.stacked && STACKED)}
    >
      <span className="text-[2.25rem] phone:leading-tight">{props.label}</span>
      <span className={cx('flex items-center gap-5 phone:shrink-0 phone:gap-2', props.stacked && 'phone:justify-between')}>
        <StepButton label="−" onPress={() => props.onStep(-1)} />
        <span className={cx('tabular min-w-[9rem] text-center font-display text-[2.75rem] font-semibold phone:min-w-[7rem] phone:leading-tight', props.stacked && 'phone:flex-1')}>
          {props.value}
        </span>
        <StepButton label="+" onPress={() => props.onStep(1)} />
      </span>
    </FocusButton>
  );
}

/** Cycle through options with ◀▶ (or the − / + buttons by touch). */
export function ChoiceRow<T extends string>(props: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly testId?: string;
}) {
  const index = Math.max(0, props.options.findIndex((o) => o.value === props.value));
  const move = (direction: 1 | -1) => {
    const n = props.options.length;
    const next = props.options[(index + direction + n) % n];
    if (next) props.onChange(next.value);
  };
  return (
    <StepperRow label={props.label} value={props.options[index]?.label ?? '–'} onStep={move} testId={props.testId} stacked />
  );
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
