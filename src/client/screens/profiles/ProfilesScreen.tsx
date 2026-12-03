import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useState } from 'react';
import { MAX_PROFILES, type ProfileSummary } from '../../../core/profile.ts';
import { useProfiles } from '../../app/Profiles.tsx';
import { useRouter } from '../../app/router.tsx';
import { paths } from '../../app/routes.ts';
import { useOverlayHistory } from '../../app/useOverlayHistory.ts';
import { FocusButton, type PressInfo } from '../../components/FocusButton.tsx';
import { FocusGroup } from '../../components/FocusGroup.tsx';
import { KeyLegend } from '../../components/KeyLegend.tsx';
import { Screen } from '../../components/Screen.tsx';
import { formatAgo } from '../../lib/format.ts';
import { ConfirmDeleteProfile } from './ConfirmDeleteProfile.tsx';
import { NameEntry } from './NameEntry.tsx';

const rowKey = (id: number) => `profile-${id}`;
const deleteKey = (id: number) => `profile-delete-${id}`;
const ADD_KEY = 'profile-add';
const focusLater = (key: string) => window.setTimeout(() => void setFocus(key), 0);
const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

function trainedText(profile: ProfileSummary): string {
  if (profile.lastTrainedAt === null) return 'No workouts yet';
  const workouts = `${profile.workouts} ${profile.workouts === 1 ? 'workout' : 'workouts'}`;
  return `${workouts} · ${formatAgo(profile.lastTrainedAt, Date.now())}`;
}

function ProfileRow(props: {
  readonly profile: ProfileSummary;
  readonly current: boolean;
  readonly deletable: boolean;
  readonly autoFocus: boolean;
  readonly onChoose: (info: PressInfo) => void;
  readonly onDelete: (info: PressInfo) => void;
}) {
  const { profile } = props;
  return (
    <div className="flex items-center gap-4 phone:gap-1">
      <FocusButton
        focusKey={rowKey(profile.id)}
        testId={`profile-${profile.id}`}
        autoFocus={props.autoFocus}
        flat
        onPress={props.onChoose}
        className="flex flex-1 items-center gap-10 rounded-[1rem] bg-surface px-8 py-5 phone:min-w-0 phone:flex-wrap phone:gap-x-3 phone:gap-y-1 phone:px-5 phone:py-4"
      >
        <span className="w-[22rem] truncate font-display text-[3.5rem] font-semibold uppercase leading-none phone:order-1 phone:w-auto phone:min-w-0 phone:flex-1 phone:text-[3rem]">{profile.name}</span>
        <span className="tabular flex-1 text-[2rem] text-dim phone:order-3 phone:flex-none phone:basis-full">{trainedText(profile)}</span>
        {props.current && <span className="text-[1.75rem] text-good phone:order-2">In use</span>}
      </FocusButton>
      {props.deletable && (
        <FocusButton
          focusKey={deleteKey(profile.id)}
          testId={`delete-profile-${profile.id}`}
          label={`Delete ${profile.name}`}
          flat
          onPress={props.onDelete}
          className="flex items-center self-stretch rounded-[1rem] px-6 text-[1.75rem] text-faint phone:px-4 phone:text-dim"
          focusedClassName="bg-surface-2 text-text"
        >
          Delete
        </FocusButton>
      )}
    </div>
  );
}

/**
 * "Who's training?": choose a profile, add one, or delete one. Shown when the app asks
 * (on load and after idling, with two or more profiles) and from the Home link.
 */
export function ProfilesScreen() {
  const { route, navigate, back } = useRouter();
  const { profiles, active, lastUsedId, asking, select, create, remove, reload } = useProfiles();
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<ProfileSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusWhenShown, setFocusWhenShown] = useState<number | null>(null);

  // Another device may have added or removed a profile since this one last looked.
  useEffect(() => void reload(), [reload]);

  // TV Back closes whichever sheet is open and puts focus back where it came from.
  useOverlayHistory(adding, () => closeAdding());
  useOverlayHistory(pending !== null, () => closeConfirm(pending));

  // A profile just created: focus its row once the list shows it (no auto-select: see addProfile).
  useEffect(() => {
    if (focusWhenShown === null || !profiles.some((p) => p.id === focusWhenShown)) return;
    focusLater(rowKey(focusWhenShown));
    setFocusWhenShown(null);
  }, [focusWhenShown, profiles]);

  function choose(id: number) {
    select(id);
    navigate(paths.home(), { replace: true });
  }

  function closeAdding() {
    setAdding(false);
    setError(null);
    focusLater(ADD_KEY);
  }

  function closeConfirm(profile: ProfileSummary | null) {
    setPending(null);
    setError(null);
    if (profile) focusLater(deleteKey(profile.id));
  }

  async function addProfile(name: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await create(name);
      // Closing the sheet pops its history entry; choosing (a navigate) in the same tick would
      // lose that race. So: close, land on the new row, and let OK choose it.
      setAdding(false);
      setFocusWhenShown(created.id);
    } catch (err) {
      setError(message(err, 'Could not add that profile'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!pending || busy) return;
    const index = profiles.findIndex((p) => p.id === pending.id);
    const neighbour = profiles[index + 1] ?? profiles[index - 1];
    setBusy(true);
    setError(null);
    try {
      await remove(pending.id);
      setPending(null);
      focusLater(neighbour ? rowKey(neighbour.id) : ADD_KEY);
    } catch (err) {
      setError(message(err, 'Could not delete that profile'));
    } finally {
      setBusy(false);
    }
  }

  const focusId = active?.id ?? lastUsedId ?? profiles[0]?.id ?? null;
  const full = profiles.length >= MAX_PROFILES;
  /** Opened from Home (not asked by the app): BACK returns to the profile already in use. */
  const cancellable = !asking && active !== null && route.name === 'profiles';
  return (
    <Screen testId="profiles" title="Who’s training?" back={cancellable ? back : undefined}>
      <FocusGroup focusKey="profile-list" className="-mx-4 min-h-0 flex-1 space-y-3 overflow-hidden px-4 py-2 phone:flex-none phone:overflow-visible">
        {profiles.map((profile) => (
          <ProfileRow
            key={profile.id}
            profile={profile}
            current={profile.id === active?.id}
            deletable={profiles.length > 1 && profile.id !== active?.id}
            autoFocus={profile.id === focusId}
            onChoose={(info) => {
              if (!info.repeat) choose(profile.id);
            }}
            onDelete={(info) => {
              if (info.repeat) return;
              setError(null);
              setPending(profile);
            }}
          />
        ))}
        {full ? (
          <p className="px-8 py-4 text-[1.75rem] text-faint">That’s all {MAX_PROFILES} profiles. Delete one to add another.</p>
        ) : (
          <FocusButton
            focusKey={ADD_KEY}
            testId="add-profile"
            autoFocus={focusId === null}
            flat
            onPress={(info) => {
              if (info.repeat) return;
              setError(null);
              setAdding(true);
            }}
            className="flex items-center rounded-[1rem] border-2 border-dashed border-line px-8 py-5 text-[2.25rem] text-dim phone:px-5 phone:py-6"
            focusedClassName="text-text"
          >
            + Add profile
          </FocusButton>
        )}
      </FocusGroup>
      <div className="mt-6">
        <KeyLegend
          items={[
            { keys: 'OK', label: 'Choose' },
            ...(profiles.length > 1 ? [{ keys: '▶', label: 'Delete' }] : []),
            ...(cancellable ? [{ keys: 'BACK', label: `Stay as ${active.name}` }] : []),
          ]}
        />
      </div>
      {adding && (
        <NameEntry taken={profiles.map((p) => p.name)} busy={busy} error={error} onSubmit={(name) => void addProfile(name)} onCancel={closeAdding} />
      )}
      {pending && (
        <ConfirmDeleteProfile profile={pending} busy={busy} error={error} onCancel={() => closeConfirm(pending)} onConfirm={() => void confirmDelete()} />
      )}
    </Screen>
  );
}
