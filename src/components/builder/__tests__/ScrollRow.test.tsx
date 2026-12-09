import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ScrollRow } from '@/components/builder/ScrollRow';

interface Metrics {
  scrollWidth: number;
  clientWidth: number;
  scrollLeft: number;
}

let metrics: Metrics;
let scrollBy: jest.Mock;
let reduced: boolean;

const originals = {
  scrollWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'),
  clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'),
  scrollLeft: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft'),
};

beforeEach(() => {
  metrics = { scrollWidth: 300, clientWidth: 300, scrollLeft: 0 };
  reduced = false;
  scrollBy = jest.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => metrics.scrollWidth });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => metrics.clientWidth });
  Object.defineProperty(Element.prototype, 'scrollLeft', {
    configurable: true,
    get: () => metrics.scrollLeft,
    set: (value: number) => { metrics.scrollLeft = value; },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollBy', { configurable: true, writable: true, value: scrollBy });
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  for (const [key, descriptor] of Object.entries(originals)) {
    const target = key === 'scrollLeft' ? Element.prototype : HTMLElement.prototype;
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else delete (target as unknown as Record<string, unknown>)[key];
  }
});

const overflow = () => {
  metrics.scrollWidth = 1000;
  metrics.clientWidth = 300;
};

const row = () => (
  <ScrollRow label="Featured products">
    <a href="#a">One</a>
    <a href="#b">Two</a>
    <a href="#c">Three</a>
  </ScrollRow>
);

describe('ScrollRow', () => {
  it('renders a region named by label with its children', () => {
    render(row());
    const region = screen.getByRole('region', { name: 'Featured products' });
    expect(region).toBeInTheDocument();
    expect(screen.getByText('Two')).toBeInTheDocument();
  });

  it('shows no buttons when the content fits', () => {
    render(row());
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows both buttons when it overflows; left is disabled at the start, right at the end', () => {
    overflow();
    const { unmount } = render(row());
    expect(screen.getByRole('button', { name: /scroll left/i })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: /scroll right/i })).not.toHaveAttribute('aria-disabled');
    unmount();
    metrics.scrollLeft = 700;
    render(row());
    expect(screen.getByRole('button', { name: /scroll left/i })).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('button', { name: /scroll right/i })).toHaveAttribute('aria-disabled', 'true');
  });

  it('clicking Scroll right calls scrollBy with a positive left offset about one width, behavior smooth', async () => {
    overflow();
    render(row());
    await userEvent.click(screen.getByRole('button', { name: /scroll right/i }));
    expect(scrollBy).toHaveBeenCalledTimes(1);
    const arg = scrollBy.mock.calls[0][0] as ScrollToOptions;
    expect(arg.left).toBeGreaterThan(0);
    expect(arg.left).toBeGreaterThanOrEqual(200);
    expect(arg.left).toBeLessThanOrEqual(300);
    expect(arg.behavior).toBe('smooth');
  });

  it('clicking Scroll left scrolls by a negative offset', async () => {
    overflow();
    metrics.scrollLeft = 400;
    render(row());
    await userEvent.click(screen.getByRole('button', { name: /scroll left/i }));
    expect((scrollBy.mock.calls[0][0] as ScrollToOptions).left).toBeLessThan(0);
  });

  it('with prefers-reduced-motion the behavior is auto', async () => {
    overflow();
    reduced = true;
    render(row());
    await userEvent.click(screen.getByRole('button', { name: /scroll right/i }));
    expect((scrollBy.mock.calls[0][0] as ScrollToOptions).behavior).toBe('auto');
  });

  it('the focusable track is a group with the same name as the region, so the tab stop is named', () => {
    overflow();
    render(row());
    const track = screen.getByRole('group', { name: 'Featured products' });
    expect(track).toHaveAttribute('data-scroll-track');
    expect(track).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('region', { name: 'Featured products' })).toContainElement(track);
  });

  it('after scrolling, button disabled states update', () => {
    overflow();
    render(row());
    const track = screen.getByRole('region', { name: 'Featured products' }).querySelector('[data-scroll-track]') as HTMLElement;
    act(() => {
      metrics.scrollLeft = 350;
      fireEvent.scroll(track);
    });
    expect(screen.getByRole('button', { name: /scroll left/i })).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('button', { name: /scroll right/i })).not.toHaveAttribute('aria-disabled');
    act(() => {
      metrics.scrollLeft = 700;
      fireEvent.scroll(track);
    });
    expect(screen.getByRole('button', { name: /scroll right/i })).toHaveAttribute('aria-disabled', 'true');
  });

  it('the buttons sit inside the labelled row and control the track', () => {
    overflow();
    render(row());
    const track = screen.getByRole('region', { name: 'Featured products' }).querySelector('[data-scroll-track]') as HTMLElement;
    const right = screen.getByRole('button', { name: /scroll right/i });
    expect(screen.getByRole('region', { name: 'Featured products' })).toContainElement(right);
    expect(right).toHaveAccessibleName('Scroll right');
    expect(right).toHaveAttribute('aria-controls', track.id);
    expect(track.id).not.toBe('');
  });

  it('the track is focusable (tabIndex 0) only while it overflows', () => {
    const fits = render(row());
    expect(fits.container.querySelector('[data-scroll-track]')).not.toHaveAttribute('tabindex');
    fits.unmount();
    overflow();
    const over = render(row());
    expect(over.container.querySelector('[data-scroll-track]')).toHaveAttribute('tabindex', '0');
  });

  it('children keep their tab order', async () => {
    overflow();
    render(row());
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('region').querySelector('[data-scroll-track]')).toHaveFocus();
    await user.tab();
    expect(screen.getByText('One')).toHaveFocus();
    await user.tab();
    expect(screen.getByText('Two')).toHaveFocus();
    await user.tab();
    expect(screen.getByText('Three')).toHaveFocus();
  });

  it('leaves arrow keys to native scrolling on a focusable track', async () => {
    overflow();
    render(row());
    const track = screen.getByRole('region').querySelector('[data-scroll-track]') as HTMLElement;
    expect(track).toHaveAttribute('tabindex', '0');
    const user = userEvent.setup();
    await user.tab();
    expect(track).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowLeft}');
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('keeps focus on the arrow at the end and the dead arrow does nothing', async () => {
    overflow();
    scrollBy.mockImplementation(({ left }: ScrollToOptions) => {
      metrics.scrollLeft = Math.min(700, metrics.scrollLeft + (left ?? 0));
    });
    render(row());
    const right = screen.getByRole('button', { name: /scroll right/i });
    right.focus();
    const track = screen.getByRole('region').querySelector('[data-scroll-track]') as HTMLElement;
    const user = userEvent.setup();
    for (let i = 0; i < 4 && right.getAttribute('aria-disabled') !== 'true'; i += 1) {
      await user.keyboard('{Enter}');
      act(() => { fireEvent.scroll(track); });
    }
    expect(right).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(right);
    expect(document.activeElement).not.toBe(document.body);
    const calls = scrollBy.mock.calls.length;
    await user.keyboard('{Enter}');
    expect(scrollBy).toHaveBeenCalledTimes(calls);
  });
});
