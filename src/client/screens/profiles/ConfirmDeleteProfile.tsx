import type { ProfileSummary } from '../../../core/profile.ts';
import { FocusButton } from '../../components/FocusButton.tsx';
import { FocusGroup } from '../../components/FocusGroup.tsx';
import { Overlay } from '../PreviewSheet.tsx';

const OPTION = 'rounded-[1rem] bg-surface-2 px-8 py-4 text-[2.25rem] phone:py-6';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What goes with the profile, in the user's terms. */
export function lossText(profile: ProfileSummary): string {
  const logged = [
    profile.workouts > 0 ? count(profile.workouts, 'workout', 'workouts') : null,
    profile.stretches > 0 ? count(profile.stretches, 'stretch session', 'stretch sessions') : null,
  ].filter((part) => part !== null);
  const history = logged.length > 0 ? logged.join(' and ') : 'Their history';
  return `${history}, their progress, favourites and personal settings are removed for good.`;
}

/** Deleting a profile takes its whole history: the safe choice is focused, and the stakes are spelled out. */
export function ConfirmDeleteProfile(props: {
  readonly profile: ProfileSummary;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <Overlay title={`Delete ${props.profile.name}?`} testId="confirm-delete-profile" onDismiss={props.onCancel}>
      <p className="mb-2 text-[2.25rem]">{lossText(props.profile)}</p>
      <p className="mb-6 text-[2rem] text-dim">The gym’s equipment settings are shared and stay. This can’t be undone.</p>
      <FocusGroup focusKey="confirm-delete-profile" boundary className="grid grid-cols-2 gap-4">
        <FocusButton autoFocus onPress={props.onCancel} testId="confirm-delete-profile-cancel" flat className={OPTION}>
          Keep {props.profile.name}
        </FocusButton>
        <FocusButton
          onPress={(info) => {
            if (!info.repeat) props.onConfirm();
          }}
          testId="confirm-delete-profile-yes"
          flat
          className={`${OPTION} text-work`}
        >
          {props.busy ? 'Deleting…' : 'Delete'}
        </FocusButton>
      </FocusGroup>
      {props.error && (
        <p className="mt-4 text-work" role="alert">
          {props.error}
        </p>
      )}
    </Overlay>
  );
}
