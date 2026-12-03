import { useLayoutEffect, useState, type RefObject } from 'react';
import { UNITS_PER_REM } from '../components/charts/ChartFrame.tsx';
import { useIsPhone } from './phone.ts';

export interface ChartWidthOptions {
  /** Take all the room there is, even beyond the design width (small panels that would look lost). */
  readonly fill?: boolean;
  /** Units to leave free inside the measured element (its own padding). */
  readonly inset?: number;
}

/** How many chart units fit across `element` right now, or null if that can't be known. */
function availableUnits(element: HTMLElement | null): number | null {
  if (!element) return null;
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  if (!Number.isFinite(rem) || rem <= 0 || element.clientWidth <= 0) return null;
  return (element.clientWidth / rem) * UNITS_PER_REM;
}

/**
 * The width to draw a chart at, in chart units.
 *
 * On the TV this is always `designWidth`: the charts were laid out for that canvas and must not move.
 * On a phone it is the width of `ref`'s element (a column the chart sits in), so the chart is drawn
 * for the space it has and its text keeps its size, instead of a TV-sized drawing being squeezed.
 * The charts themselves never shrink (`shrink-0`), so measure the column, not the chart.
 */
export function useChartWidth(ref: RefObject<HTMLElement | null>, designWidth: number, options: ChartWidthOptions = {}): number {
  const phone = useIsPhone();
  const [available, setAvailable] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!phone || !element) {
      setAvailable(null);
      return undefined;
    }
    const measure = () => setAvailable(availableUnits(element));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [phone, ref]);

  if (!phone || available === null) return designWidth;
  const room = Math.max(0, Math.floor(available - (options.inset ?? 0)));
  return options.fill ? room : Math.min(designWidth, room);
}
