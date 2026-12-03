import { useRef } from 'react';
import type { Consistency } from '../../../core/stats/types.ts';
import { useIsPhone } from '../../app/phone.ts';
import { useChartWidth } from '../../app/useChartWidth.ts';
import { LegendKey } from '../../components/charts/ChartFrame.tsx';
import { WeeklyChart } from '../../components/charts/WeeklyChart.tsx';
import { StatTile } from '../../components/StatTile.tsx';
import { formatDecimal, formatWeeks } from '../../lib/format.ts';

const CHART_WIDTH = 1160;
/** A phone column fits half a year's worth of day cells only as dots: show the latest quarter instead. */
const PHONE_WEEKS = 13;

export function ConsistencyView(props: { readonly consistency: Consistency }) {
  const { streak, avgPerWeek } = props.consistency;
  const atRisk = streak.current > 0 && streak.thisWeek === 0;
  const phone = useIsPhone();
  const column = useRef<HTMLElement>(null);
  const width = useChartWidth(column, CHART_WIDTH);
  const weeks = phone ? props.consistency.weeks.slice(-PHONE_WEEKS) : props.consistency.weeks;
  const heatmap = phone ? props.consistency.heatmap.slice(-PHONE_WEEKS) : props.consistency.heatmap;
  return (
    <div className="flex h-full min-h-0 gap-12 phone:h-auto phone:flex-col phone:gap-5">
      <section ref={column} className="flex flex-col gap-4 phone:min-w-0">
        <div className="flex items-center gap-10 phone:flex-wrap phone:gap-x-5 phone:gap-y-1">
          <span className="text-[1.75rem] text-dim">Last {heatmap.length} weeks</span>
          <LegendKey label="1 workout" swatch="fill-dim" />
          <LegendKey label="2 in a day" swatch="fill-text" />
          <LegendKey label="Stretch" swatch="fill-stretch" />
        </div>
        <WeeklyChart weeks={weeks} heatmap={heatmap} width={width} />
        <div className="flex items-center gap-10 phone:flex-wrap phone:gap-x-5 phone:gap-y-1">
          <span className="text-[1.75rem] text-dim">Workouts per week</span>
          <LegendKey label="Push" swatch="fill-push" />
          <LegendKey label="Pull" swatch="fill-pull" />
          <LegendKey label="Legs" swatch="fill-legs" />
        </div>
      </section>
      {/* Phone: the streak is the headline, so the tiles lead and the calendar follows. */}
      <section className="flex flex-1 flex-col gap-4 phone:order-first phone:grid phone:flex-none phone:grid-cols-2 phone:gap-3" data-testid="consistency-tiles">
        <StatTile compact label="Streak" value={formatWeeks(streak.current)} note={atRisk ? 'Train this week to keep it' : undefined} testId="streak" />
        <StatTile compact label="Best streak" value={formatWeeks(streak.best)} />
        <StatTile compact label="This week" value={`${streak.thisWeek}`} />
        <StatTile compact label="Average / week" value={avgPerWeek === null ? '–' : formatDecimal(avgPerWeek)} note={avgPerWeek === null ? 'After your first full week' : 'Last 8 full weeks'} />
      </section>
    </div>
  );
}
