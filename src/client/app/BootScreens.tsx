import { FocusButton } from '../components/FocusButton.tsx';
import { Centered } from '../components/Screen.tsx';

/** Shown while the app (or a profile's settings) is still loading. */
export function BootLoading() {
  return (
    <Centered>
      <p className="text-dim">Loading…</p>
    </Centered>
  );
}

/** Nothing can be shown without the server: say so and offer the one useful action. */
export function BootError(props: { readonly message: string; readonly onRetry: () => void }) {
  return (
    <Centered>
      <p className="font-display text-[4rem] font-semibold phone:leading-tight">Can’t reach the gym server</p>
      <p className="text-dim">{props.message}</p>
      <FocusButton autoFocus onPress={props.onRetry} className="rounded-2xl bg-surface-2 px-10 py-4 phone:py-6" testId="retry">
        Try again
      </FocusButton>
    </Centered>
  );
}
