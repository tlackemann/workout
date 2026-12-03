import { useRouter } from '../../app/router.tsx';
import { paths, PROGRESS_TABS, type ProgressTab } from '../../app/routes.ts';
import { FocusButton } from '../../components/FocusButton.tsx';
import { FocusGroup } from '../../components/FocusGroup.tsx';
import { cx } from '../../lib/cx.ts';

export const TAB_LABELS: Record<ProgressTab, string> = {
  lifts: 'Lifts',
  consistency: 'Consistency',
  sessions: 'Sessions',
  muscles: 'Muscles',
};

/**
 * The view follows focus: ◀▶ along the tabs switches views without OK. Tab changes replace
 * the history entry, so BACK always returns Home in one press and a reload keeps the tab.
 */
export function ProgressTabs(props: { readonly active: ProgressTab }) {
  const { navigate } = useRouter();
  const show = (tab: ProgressTab) => {
    if (tab !== props.active) navigate(paths.progress(tab), { replace: true });
  };
  return (
    <FocusGroup
      focusKey="progress-tabs"
      // Phone: one row that swipes sideways if the four don't fit (it reaches the screen edges to show it).
      className="flex gap-4 phone:-mx-[2rem] phone:gap-2 phone:overflow-x-auto phone:px-[2rem] phone:[scrollbar-width:none]"
      preferredChildFocusKey={`tab-${props.active}`}
    >
      {PROGRESS_TABS.map((tab) => (
        <FocusButton
          key={tab}
          focusKey={`tab-${tab}`}
          testId={`tab-${tab}`}
          autoFocus={tab === props.active}
          onFocused={() => show(tab)}
          onPress={() => show(tab)}
          className={cx(
            'rounded-2xl border-b-[0.375rem] px-8 py-3 font-display text-[2.25rem] font-semibold uppercase tracking-wide phone:shrink-0 phone:px-[1.125rem] phone:py-[1.375rem] phone:text-[2rem]',
            tab === props.active ? 'border-text bg-surface-2 text-text' : 'border-transparent text-dim',
          )}
        >
          {TAB_LABELS[tab]}
        </FocusButton>
      ))}
    </FocusGroup>
  );
}
