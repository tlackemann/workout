import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_QUERY } from './phone.ts';
import { useChartWidth, type ChartWidthOptions } from './useChartWidth.ts';

/** jsdom has no layout: give the measured column a width, and the root a font size. */
function Probe(props: { readonly design: number; readonly columnPx: number; readonly options?: ChartWidthOptions }) {
  const column = useRef<HTMLDivElement>(null);
  const width = useChartWidth(column, props.design, props.options);
  return (
    <div
      ref={(node) => {
        column.current = node;
        if (node) Object.defineProperty(node, 'clientWidth', { configurable: true, value: props.columnPx });
      }}
      data-testid="column"
    >
      <output data-testid="width">{width}</output>
    </div>
  );
}

const shown = (container: HTMLElement) => Number(container.querySelector('[data-testid="width"]')?.textContent);

let observers: (() => void)[] = [];

function usePhone(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: query === PHONE_QUERY && matches, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
}

beforeEach(() => {
  observers = [];
  document.documentElement.style.fontSize = '8px';
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe() {
        observers.push(this.callback);
      }
      disconnect() {
        observers = observers.filter((cb) => cb !== this.callback);
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.style.fontSize = '';
});

describe('useChartWidth', () => {
  it('keeps the design width on the TV, whatever the column measures', () => {
    usePhone(false);
    const { container } = render(<Probe design={1180} columnPx={358} />);
    expect(shown(container)).toBe(1180);
    expect(observers).toHaveLength(0);
  });

  it('keeps the design width where matchMedia is missing (tests, old WebViews)', () => {
    const { container } = render(<Probe design={1180} columnPx={358} />);
    expect(shown(container)).toBe(1180);
  });

  it('draws for the column on a phone: 358px at an 8px root is 716 units', () => {
    usePhone(true);
    const { container } = render(<Probe design={1180} columnPx={358} />);
    expect(shown(container)).toBe(716);
  });

  it('never goes beyond the design width unless told to fill', () => {
    usePhone(true);
    expect(shown(render(<Probe design={520} columnPx={358} />).container)).toBe(520);
    expect(shown(render(<Probe design={520} columnPx={358} options={{ fill: true }} />).container)).toBe(716);
  });

  it('leaves room for the measured element’s own padding', () => {
    usePhone(true);
    const { container } = render(<Probe design={520} columnPx={358} options={{ fill: true, inset: 32 }} />);
    expect(shown(container)).toBe(684);
  });

  it('follows the column when it resizes (the phone is turned)', () => {
    usePhone(true);
    const { container } = render(<Probe design={1180} columnPx={358} />);
    const column = container.querySelector('[data-testid="column"]')!;
    Object.defineProperty(column, 'clientWidth', { configurable: true, value: 500 });
    act(() => observers.forEach((notify) => notify()));
    expect(shown(container)).toBe(1000);
  });

  it('still measures once without ResizeObserver', () => {
    usePhone(true);
    vi.stubGlobal('ResizeObserver', undefined);
    const { container } = render(<Probe design={1180} columnPx={358} />);
    expect(shown(container)).toBe(716);
  });

  it('falls back to the design width while the column has no size yet', () => {
    usePhone(true);
    const { container } = render(<Probe design={1180} columnPx={0} />);
    expect(shown(container)).toBe(1180);
  });
});
