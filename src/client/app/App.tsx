import { useEffect } from 'react';
import type { ProfileSummary } from '../../core/profile.ts';
import { Centered } from '../components/Screen.tsx';
import { FocusButton } from '../components/FocusButton.tsx';
import { useRemoteKeys } from '../input/useRemoteKeys.ts';
import { resumeOnVisible } from '../audio/cues.ts';
import { History } from '../screens/History.tsx';
import { Home } from '../screens/Home.tsx';
import { Player } from '../screens/player/Player.tsx';
import { Preview } from '../screens/Preview.tsx';
import { ProfilesScreen } from '../screens/profiles/ProfilesScreen.tsx';
import { Progress } from '../screens/progress/Progress.tsx';
import { Settings } from '../screens/Settings.tsx';
import { StretchDone } from '../screens/stretch/StretchDone.tsx';
import { StretchPlayer } from '../screens/stretch/StretchPlayer.tsx';
import { StretchPreview } from '../screens/stretch/StretchPreview.tsx';
import { Summary } from '../screens/Summary.tsx';
import { api } from './api.ts';
import { AppDataProvider } from './AppData.tsx';
import { BootError, BootLoading } from './BootScreens.tsx';
import { PROFILE_IDLE_MS, ProfilesProvider, useProfiles } from './Profiles.tsx';
import { RouterProvider, useRouter } from './router.tsx';
import { paths, type Route } from './routes.ts';
import { useAsync } from './useAsync.ts';
import { useIdleReturn } from './useIdleReturn.ts';

function Routes() {
  const { route, navigate } = useRouter();

  switch (route.name) {
    case 'home':
      return <Home />;
    case 'preview':
      return <Preview key={route.id} id={route.id} />;
    case 'play':
      return <Player key={route.id} id={route.id} />;
    case 'summary':
      return <Summary key={route.id} id={route.id} />;
    case 'stretchPreview':
      return <StretchPreview key={route.id} id={route.id} />;
    case 'stretchPlay':
      return <StretchPlayer key={route.id} id={route.id} />;
    case 'stretchDone':
      return <StretchDone key={route.id} id={route.id} />;
    case 'settings':
      return <Settings />;
    case 'history':
      return <History />;
    case 'progress':
      // No key: switching tabs must not remount (and refetch) the screen.
      return <Progress tab={route.tab} />;
    case 'profiles':
      // The gate shows the picker for this route before a profile's screens are mounted.
      return null;
    case 'notFound':
      return (
        <Centered>
          <p className="text-dim">That page doesn’t exist.</p>
          <FocusButton autoFocus onPress={() => navigate(paths.home(), { replace: true })} className="rounded-2xl bg-surface-2 px-10 py-4">
            Go home
          </FocusButton>
        </Centered>
      );
  }
}

const isPlayer = (route: Route) => route.name === 'play' || route.name === 'stretchPlay';
const overlayOpen = (): boolean => (window.history.state as { readonly overlay?: boolean } | null)?.overlay === true;

/** Whether the picker is on screen instead of a profile's own screens. */
function usePickerShowing(): boolean {
  const { route } = useRouter();
  const { active, asking } = useProfiles();
  return asking || !active || route.name === 'profiles';
}

/**
 * Desktop/keyboard Back (Escape/Backspace). On the TV, Back usually arrives as a history pop.
 * The players own Back themselves (it opens their pause menu). Lives above the gate so it
 * also works on the picker, where no profile's screens are mounted; there it only has an
 * open sheet's history entry to give back.
 */
function BackKey() {
  const { route } = useRouter();
  const picker = usePickerShowing();
  // Asked by the app (load, idle) rather than opened from Home: there is nothing to go back to.
  const forcedPicker = picker && route.name !== 'profiles';
  useRemoteKeys((action) => {
    if (action !== 'BACK') return;
    const leavesScreen = route.name !== 'home' && !forcedPicker;
    if (overlayOpen() || leavesScreen) window.history.back();
  }, picker || !isPlayer(route));
  return null;
}

/** With two or more profiles, a TV left alone asks who's training before the next workout. */
function IdlePicker() {
  const { route } = useRouter();
  const { profiles, ask } = useProfiles();
  const picker = usePickerShowing();
  useIdleReturn(ask, PROFILE_IDLE_MS, profiles.length > 1 && !picker && !isPlayer(route));
  return null;
}

/** One profile's app. Keyed by profile id, so switching starts from that profile's data. */
function ProfileApp(props: { readonly profile: ProfileSummary }) {
  const boot = useAsync(() => Promise.all([api.settings(), api.prefs()]), []);
  if (boot.error) return <BootError message={boot.error} onRetry={boot.reload} />;
  if (!boot.data) return <BootLoading />;
  const [settings, prefs] = boot.data;
  return (
    <AppDataProvider profileId={props.profile.id} initial={{ settings, prefs }}>
      <Routes />
    </AppDataProvider>
  );
}

function Gate() {
  const { active } = useProfiles();
  const picker = usePickerShowing();
  if (picker || !active) return <ProfilesScreen />;
  return <ProfileApp key={active.id} profile={active} />;
}

export function App() {
  useEffect(() => resumeOnVisible(), []);
  return (
    <RouterProvider>
      <ProfilesProvider>
        <BackKey />
        <IdlePicker />
        <Gate />
      </ProfilesProvider>
    </RouterProvider>
  );
}
