import { useState } from 'react';
import { normalizeProfileName, PROFILE_NAME_MAX, profileNameSchema, sameProfileName } from '../../../core/profile.ts';
import { FocusButton, type PressInfo } from '../../components/FocusButton.tsx';
import { FocusGroup } from '../../components/FocusGroup.tsx';
import { KeyLegend } from '../../components/KeyLegend.tsx';
import { SheetTouch } from '../../components/TouchControls.tsx';
import { cx } from '../../lib/cx.ts';
import { Overlay } from '../PreviewSheet.tsx';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
/** Shape only: colour and size are added per key (two utilities for one property don't override reliably). */
const KEY = 'flex h-[4.75rem] items-center justify-center rounded-[0.75rem] font-display font-semibold phone:h-[5.75rem]';
const LETTER_KEY = `${KEY} bg-surface-2 text-[2.75rem]`;
const WIDE_KEY = `${KEY} col-span-3 text-[2rem]`;

/** What has been typed, shown the way it will be saved ("SAM S" → "Sam S"). */
function preview(raw: string): string {
  const tidy = normalizeProfileName(raw);
  return raw.endsWith(' ') && tidy ? `${tidy} ` : tidy;
}

function typed(raw: string, char: string): string {
  if (raw.length >= PROFILE_NAME_MAX) return raw;
  if (char === ' ' && (raw === '' || raw.endsWith(' '))) return raw;
  return raw + char;
}

/**
 * Name a new profile with the remote: a letter grid, because the TV has no keyboard and
 * the remote's Backspace means BACK. OK types the focused key; BACK cancels.
 */
export function NameEntry(props: {
  readonly taken: readonly string[];
  readonly busy: boolean;
  readonly error: string | null;
  readonly onSubmit: (name: string) => void;
  /** Phone only: the sheet's Cancel button. The TV cancels with BACK. */
  readonly onCancel?: () => void;
}) {
  const [raw, setRaw] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  /** A held OK (the press that opened this sheet, usually) must not type. */
  const once = (run: () => void) => (info: PressInfo) => {
    if (info.repeat || props.busy) return;
    setProblem(null);
    run();
  };

  function submit() {
    const parsed = profileNameSchema.safeParse(raw);
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? 'Enter a name');
      return;
    }
    if (props.taken.some((name) => sameProfileName(name, parsed.data))) {
      setProblem(`There’s already a profile called ${parsed.data}`);
      return;
    }
    props.onSubmit(parsed.data);
  }

  const shown = preview(raw);
  const message = problem ?? props.error;
  return (
    <Overlay title="New profile" testId="name-entry">
      <div className="mb-6 flex items-baseline justify-between gap-6 rounded-[1rem] border-2 border-line px-6 py-3">
        <span data-testid="profile-name" data-value={shown} className={cx('font-display text-[3.5rem] font-semibold leading-none', !shown && 'text-faint')}>
          {shown || 'Name'}
        </span>
        <span className="tabular text-[1.75rem] text-faint">
          {raw.length} / {PROFILE_NAME_MAX}
        </span>
      </div>
      {/*
        One flat group: rows of their own would drag ▲▼ back to each row's last key.
        Nine across on the TV. Seven on a phone, so every key is a full fingertip wide:
        Space finishes the last letter row, Delete and Done share the row under it.
      */}
      <FocusGroup focusKey="name-keys" boundary className="grid grid-cols-9 gap-2 phone:grid-cols-7">
        {LETTERS.map((letter, i) => (
          <FocusButton
            key={letter}
            focusKey={`name-key-${letter}`}
            testId={`key-${letter.toLowerCase()}`}
            autoFocus={i === 0}
            flat
            label={letter}
            onPress={once(() => setRaw((r) => typed(r, letter)))}
            className={LETTER_KEY}
          >
            {letter}
          </FocusButton>
        ))}
        <span className="phone:hidden" />
        <FocusButton focusKey="name-key-space" testId="key-space" flat onPress={once(() => setRaw((r) => typed(r, ' ')))} className={cx(WIDE_KEY, 'bg-surface-2 phone:col-span-2')}>
          Space
        </FocusButton>
        <FocusButton
          focusKey="name-key-backspace"
          testId="key-backspace"
          flat
          label="Delete last letter"
          onPress={once(() => setRaw((r) => r.slice(0, -1)))}
          className={cx(WIDE_KEY, 'bg-surface-2')}
        >
          ⌫ Delete
        </FocusButton>
        <FocusButton focusKey="name-key-done" testId="key-done" flat onPress={once(submit)} className={cx(WIDE_KEY, 'bg-good text-bg phone:col-span-4')}>
          {props.busy ? 'Saving…' : 'Done'}
        </FocusButton>
      </FocusGroup>
      {message && (
        <p className="mt-4 text-work" role="alert">
          {message}
        </p>
      )}
      <div className="mt-6 phone:mt-0">
        <KeyLegend items={[{ keys: 'OK', label: 'Type' }, { keys: 'BACK', label: 'Cancel' }]} />
      </div>
      {props.onCancel && <SheetTouch label="Don’t add a profile" onPress={props.onCancel} testId="name-cancel" />}
    </Overlay>
  );
}
