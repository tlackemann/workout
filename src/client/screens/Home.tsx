import { useEffect, useState } from 'react';
import { DAYS, DAY_LABELS, type Day } from '../../core/days.ts';
import type { Settings } from '../../core/settings.ts';
import type { Library } from '../../core/library/index.ts';
import { TEMPLATES } from '../../data/templates.ts';
import { api, type SessionDto } from '../app/api.ts';
import { useAppData } from '../app/AppData.tsx';
import { useProfiles } from '../app/Profiles.tsx';
import { useRouter } from '../app/router.tsx';
import { paths } from '../app/routes.ts';
import { useAsync } from '../app/useAsync.ts';
import { FocusButton, type PressInfo } from '../components/FocusButton.tsx';
import { FocusGroup } from '../components/FocusGroup.tsx';
import { KeyLegend } from '../components/KeyLegend.tsx';
import { Centered, Screen } from '../components/Screen.tsx';
import { formatAgo, formatMinutes } from '../lib/format.ts';
import { cx } from '../lib/cx.ts';

const DAY_BG: Record<Day, string> = { push: 'bg-push', pull: 'bg-pull', legs: 'bg-legs' };
/** Variant classes win over the base bg-surface regardless of stylesheet order. */
const DAY_FOCUS_BG: Record<Day, string> = {
  push: 'data-[focused=true]:bg-push',
  pull: 'data-[focused=true]:bg-pull',
  legs: 'data-[focused=true]:bg-legs',
};
const DAY_TEXT: Record<Day, string> = { push: 'text-push', pull: 'text-pull', legs: 'text-legs' };

/**
 * Home is where a profile choice lands: an OK held a moment too long on the picker must not
 * also plan or resume a workout here.
 */
const fresh = (run: () => void) => (info: PressInfo) => {
  if (!info.repeat) run();
};

/** The links under the tiles: a row on the TV, a two-by-two of thumb-sized buttons on a phone. */
const LINK = 'rounded-2xl bg-surface-2 px-8 py-4 text-[2rem] phone:flex phone:min-h-[6.5rem] phone:items-center phone:justify-center phone:px-4 phone:text-center';

function anchorNames(day: Day, settings: Settings, library: Library): string[] {
  return TEMPLATES[day].slots
    .filter((s) => s.role === 'anchor')
    .map((s) => library.get(settings.anchors[day][s.id] ?? s.candidates[0] ?? '')?.name ?? s.label);
}

function DayTile(props: {
  readonly day: Day;
  readonly isNext: boolean;
  readonly last: number | null;
  readonly anchors: readonly string[];
  readonly busy: boolean;
  readonly autoFocus: boolean;
  readonly onPress: (info: PressInfo) => void;
}) {
  const { day } = props;
  return (
    <FocusButton
      focusKey={`day-${day}`}
      autoFocus={props.autoFocus}
      onPress={props.onPress}
      testId={`day-${day}`}
      label={`${DAY_LABELS[day]} day`}
      className={cx(
        'group relative flex h-full flex-col justify-between overflow-hidden rounded-[1.75rem] bg-surface p-10 phone:h-auto phone:gap-1 phone:rounded-[1.5rem] phone:px-8 phone:pb-6 phone:pt-7',
        DAY_FOCUS_BG[day],
      )}
    >
      <div className={cx('absolute inset-x-0 top-0 h-3', DAY_BG[day])} />
      <div className="flex items-center justify-between">
        <span className="text-[2rem] font-semibold text-dim group-data-[focused=true]:text-text">
          {props.isNext ? 'Next up' : ' '}
        </span>
        <span className="text-[1.75rem] text-faint group-data-[focused=true]:text-text">
          {props.last ? formatAgo(props.last, Date.now()) : 'Not yet'}
        </span>
      </div>
      <div>
        <div className={cx('font-display text-[9rem] font-bold uppercase leading-[0.9] phone:text-[5rem]', DAY_TEXT[day], 'group-data-[focused=true]:text-text')}>
          {props.busy ? '…' : DAY_LABELS[day]}
        </div>
        {/* A phone card has one line for the lifts: "Bench Press · Military Press". */}
        <ul className="mt-6 space-y-1 text-[2rem] text-dim group-data-[focused=true]:text-text phone:mt-2 phone:truncate">
          {props.anchors.map((name) => (
            <li key={name} className="phone:inline phone:[&:not(:first-child)]:before:content-['_·_']">
              {name}
            </li>
          ))}
        </ul>
      </div>
    </FocusButton>
  );
}

/** Recovery, not training: a quieter full-width band below the day tiles. Never "Next up". */
function StretchBand(props: {
  readonly lastEndedAt: number | null;
  readonly estimatedSec: number;
  readonly resuming: boolean;
  readonly autoFocus: boolean;
  readonly busy: boolean;
  readonly onPress: (info: PressInfo) => void;
}) {
  return (
    <FocusButton
      focusKey="stretch"
      autoFocus={props.autoFocus}
      onPress={props.onPress}
      testId="stretch-band"
      label={props.resuming ? 'Resume stretch session' : 'Stretch day'}
      className="group mt-8 flex items-center justify-between gap-10 overflow-hidden rounded-[1.5rem] border-l-[0.75rem] border-stretch bg-surface px-10 py-6 data-[focused=true]:bg-stretch phone:mt-4 phone:flex-wrap phone:gap-x-4 phone:gap-y-1 phone:px-8 phone:py-5"
    >
      {/* Phone: the name over its caption, with the time beside them when there is room. */}
      <span className="flex items-baseline gap-6 phone:flex-col phone:items-start phone:gap-1">
        <span className="font-display text-[4rem] font-bold uppercase leading-none text-stretch group-data-[focused=true]:text-bg phone:text-[3.5rem]">
          {props.busy ? '…' : props.resuming ? 'Resume stretch' : 'Stretch'}
        </span>
        <span className="text-[2rem] text-dim group-data-[focused=true]:text-bg">{props.resuming ? 'Pick up where you left off' : 'Recovery · full body'}</span>
      </span>
      <span className="tabular text-[2rem] text-dim group-data-[focused=true]:text-bg">
        ≈ {formatMinutes(props.estimatedSec)} · {props.lastEndedAt ? formatAgo(props.lastEndedAt, Date.now()) : 'Not yet'}
      </span>
    </FocusButton>
  );
}

function ResumeBar(props: { readonly session: SessionDto; readonly onPress: (info: PressInfo) => void }) {
  const state = props.session.state;
  const total = props.session.plan.items.reduce((n, i) => n + i.sets.length, 0);
  const done = state ? state.logs.length + state.skipped.length : 0;
  return (
    <FocusButton
      focusKey="resume"
      autoFocus
      onPress={props.onPress}
      testId="resume"
      className="mb-8 flex items-center justify-between rounded-[1.5rem] border-4 border-ready bg-surface px-10 py-6 phone:mb-5 phone:gap-4 phone:px-7 phone:py-5"
    >
      <span className="font-display text-[3.5rem] font-semibold uppercase phone:text-[3rem]">Resume {DAY_LABELS[props.session.day]}</span>
      <span className="tabular text-[2rem] text-dim">
        {done} of {total} sets done
      </span>
    </FocusButton>
  );
}

export function Home() {
  const { navigate } = useRouter();
  const { settings, library } = useAppData();
  const { active, reload: reloadProfiles } = useProfiles();
  const home = useAsync(() => Promise.all([api.home(), api.sessions(30)]), []);
  const [busy, setBusy] = useState<Day | 'stretch' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Another device may have added a profile: then this one starts asking who's training too.
  useEffect(() => void reloadProfiles(), [reloadProfiles]);

  async function pick(day: Day) {
    if (busy) return;
    setBusy(day);
    setError(null);
    try {
      const session = await api.createSession(day, settings.defaultLength);
      navigate(paths.preview(session.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not plan that workout');
      setBusy(null);
    }
  }

  async function pickStretch() {
    if (busy) return;
    setBusy('stretch');
    setError(null);
    try {
      const session = await api.createStretch(settings.defaultLength);
      navigate(paths.stretchPreview(session.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not plan a stretch session');
      setBusy(null);
    }
  }

  if (home.error) {
    return (
      <Centered>
        <p className="text-dim">{home.error}</p>
        <FocusButton autoFocus onPress={home.reload} className="rounded-2xl bg-surface-2 px-10 py-4 phone:py-6">
          Try again
        </FocusButton>
      </Centered>
    );
  }
  if (!home.data) return <Centered><p className="text-dim">Loading…</p></Centered>;

  const [info, recent] = home.data;
  const lastByDay = (day: Day) => recent.find((s) => s.day === day)?.endedAt ?? null;

  return (
    <Screen testId="home" title="Gym TV">
      {info.active && <ResumeBar session={info.active} onPress={fresh(() => navigate(paths.play(info.active!.id)))} />}
      <h1 className="mb-6 font-display text-[3rem] font-semibold text-dim phone:mb-4" data-testid="home-heading">
        What are we training{active ? `, ${active.name}` : ''}?
      </h1>
      <FocusGroup focusKey="days" className="grid min-h-0 flex-1 grid-cols-3 gap-10 phone:flex-none phone:grid-cols-1 phone:gap-4">
        {DAYS.map((day) => (
          <DayTile
            key={day}
            day={day}
            isNext={info.nextDay === day}
            last={lastByDay(day)}
            anchors={anchorNames(day, settings, library)}
            busy={busy === day}
            autoFocus={!info.active && !info.stretch.activeId && info.nextDay === day}
            onPress={fresh(() => void pick(day))}
          />
        ))}
      </FocusGroup>
      <StretchBand
        lastEndedAt={info.stretch.lastEndedAt}
        estimatedSec={info.stretch.estimatedSec}
        resuming={info.stretch.activeId !== null}
        autoFocus={!info.active && info.stretch.activeId !== null}
        busy={busy === 'stretch'}
        onPress={fresh(() => (info.stretch.activeId ? navigate(paths.stretchPlay(info.stretch.activeId)) : void pickStretch()))}
      />
      {error && <p className="mt-6 text-work" role="alert">{error}</p>}
      <div className="mt-10 flex items-end justify-between phone:mt-6 phone:block">
        <FocusGroup focusKey="home-links" className="flex gap-6 phone:grid phone:grid-cols-2 phone:gap-3">
          <FocusButton onPress={() => navigate(paths.history())} testId="go-history" className={LINK}>
            History
          </FocusButton>
          <FocusButton onPress={() => navigate(paths.progress())} testId="go-progress" className={LINK}>
            Progress
          </FocusButton>
          <FocusButton onPress={() => navigate(paths.settings())} testId="go-settings" className={LINK}>
            Settings
          </FocusButton>
          {/* Last in the row. Always there: it is also how the first extra profile gets added. */}
          <FocusButton
            onPress={() => navigate(paths.profiles())}
            testId="go-profiles"
            label="Switch profile"
            className={LINK}
          >
            {active ? `${active.name} · Switch` : 'Profiles'}
          </FocusButton>
        </FocusGroup>
        <KeyLegend items={[{ keys: '◀ ▶ ▼', label: 'Choose' }, { keys: 'OK', label: 'Plan workout' }]} />
      </div>
    </Screen>
  );
}
