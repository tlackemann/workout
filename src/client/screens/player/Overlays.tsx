import type { PlanItem } from '../../../core/plan.ts';
import type { Notice } from '../../../core/session/types.ts';
import { useAppData } from '../../app/AppData.tsx';
import { ExerciseThumb } from '../../components/ExerciseDemo.tsx';
import { SheetTouch } from '../../components/TouchControls.tsx';
import { cx } from '../../lib/cx.ts';
import { formatLoad } from '../../lib/format.ts';
import { Overlay } from '../PreviewSheet.tsx';
import type { MenuItem } from './menuItems.ts';

const WORKOUT_NOTICES: Record<Exclude<Notice, null>, string> = {
  welcome_back: 'Welcome back. Your workout is paused.',
  caught_up: 'Paused while you were away.',
};

/**
 * The players' overlays are driven two ways. With the remote, the highlighted row follows an
 * index held by the player and OK picks it. On a phone every row is a button: a tap picks it
 * directly, and a tap on the dimmed backdrop does what BACK does.
 */

/** In phone mode every row reads as a button, not only the one the D-pad is on. */
const ROW = 'focusable focus-flat rounded-[1rem] phone:bg-surface-2';

function Option(props: {
  readonly selected: boolean;
  readonly children: React.ReactNode;
  readonly testId?: string;
  readonly onPick?: () => void;
  /** Ends or discards something. On a phone it is marked by colour (there is no focus to show the safe default). */
  readonly danger?: boolean;
}) {
  return (
    <div
      data-testid={props.testId}
      data-selected={props.selected ? 'true' : 'false'}
      role={props.onPick ? 'button' : undefined}
      onClick={props.onPick}
      className={cx(
        ROW,
        'px-8 py-4 text-[2.5rem] phone:flex phone:min-h-[6.5rem] phone:items-center phone:px-6 phone:py-3 phone:text-[2.25rem]',
        props.danger ? 'phone:text-work' : 'phone:text-text',
        props.selected ? 'is-focused bg-surface-2' : 'text-dim',
      )}
    >
      {props.children}
    </div>
  );
}

export function workoutNotice(notice: Notice): string | null {
  return notice ? WORKOUT_NOTICES[notice] : null;
}

export function PauseMenu<A extends string>(props: {
  readonly items: readonly MenuItem<A>[];
  readonly index: number;
  readonly notice: string | null;
  /** A row was tapped. */
  readonly onPick?: (action: A) => void;
  /** The backdrop was tapped: resume. */
  readonly onDismiss?: () => void;
}) {
  const { onPick } = props;
  return (
    <Overlay title="Paused" testId="pause-menu" onDismiss={props.onDismiss}>
      {props.notice && <p className="mb-6 text-[2rem] text-ready">{props.notice}</p>}
      <div className="grid gap-2 phone:gap-3">
        {props.items.map((item, i) => (
          <Option
            key={item.action}
            selected={i === props.index}
            testId={`menu-${item.action}`}
            onPick={onPick && (() => onPick(item.action))}
            danger={(item.action as string) === 'end'}
          >
            {item.label}
          </Option>
        ))}
      </div>
    </Overlay>
  );
}

export function SwapPicker(props: {
  readonly alternatives: readonly PlanItem[] | null;
  readonly error: string | null;
  readonly index: number;
  readonly onPick?: (item: PlanItem) => void;
  /** Back to the pause menu (BACK on the remote). */
  readonly onBack?: () => void;
}) {
  const { library } = useAppData();
  const { onPick, onBack } = props;
  return (
    <Overlay title="Swap for…" testId="swap-picker" onDismiss={onBack}>
      {props.error && <p className="text-work">{props.error}</p>}
      {!props.alternatives && !props.error && <p className="text-dim">Finding alternatives…</p>}
      {props.alternatives?.length === 0 && (
        <p className="text-dim">
          Nothing else fits with your equipment.<span className="phone:hidden"> Press BACK.</span>
        </p>
      )}
      <div className="grid gap-2 phone:gap-3">
        {props.alternatives?.map((alt, i) => {
          const ex = library.get(alt.exerciseId);
          const load = alt.sets.find((s) => s.kind === 'working')?.targetLoad ?? 0;
          return (
            <div
              key={alt.exerciseId}
              data-testid={`swap-${alt.exerciseId}`}
              role={onPick ? 'button' : undefined}
              onClick={onPick && (() => onPick(alt))}
              className={cx(ROW, 'flex items-center gap-6 px-6 py-3 phone:gap-4 phone:px-4 phone:text-text', i === props.index ? 'is-focused bg-surface-2' : 'text-dim')}
            >
              <ExerciseThumb exerciseId={alt.exerciseId} className="h-[4.5rem] phone:h-[5.5rem]" />
              <span className="flex-1 font-display text-[2.5rem] font-semibold phone:text-[2.25rem] phone:leading-tight">{ex?.name ?? alt.exerciseId}</span>
              <span className="tabular text-[1.75rem] phone:text-dim">{ex ? formatLoad(load, ex.load) : ''}</span>
            </div>
          );
        })}
      </div>
      {onBack && <SheetTouch label="Keep this exercise" onPress={onBack} testId="swap-back" />}
    </Overlay>
  );
}

const WORKOUT_END = {
  title: 'End this workout?',
  body: 'Logged sets are kept. Skipped exercises won’t count toward progression.',
  endLabel: 'End workout',
} as const;

export function ConfirmEnd(props: {
  readonly endSelected: boolean;
  readonly copy?: { readonly title: string; readonly body: string; readonly endLabel: string };
  /** A choice was tapped: true ends the session. */
  readonly onChoose?: (end: boolean) => void;
  /** The backdrop was tapped: back to the menu, nothing ended. */
  readonly onDismiss?: () => void;
}) {
  const copy = props.copy ?? WORKOUT_END;
  const { onChoose } = props;
  return (
    <Overlay title={copy.title} testId="confirm-end" onDismiss={props.onDismiss}>
      <p className="mb-6 text-[2rem] text-dim">{copy.body}</p>
      <div className="grid grid-cols-2 gap-4">
        <Option selected={!props.endSelected} testId="confirm-cancel" onPick={onChoose && (() => onChoose(false))}>
          Keep going
        </Option>
        <Option selected={props.endSelected} testId="confirm-end-yes" onPick={onChoose && (() => onChoose(true))} danger>
          {copy.endLabel}
        </Option>
      </div>
    </Overlay>
  );
}
