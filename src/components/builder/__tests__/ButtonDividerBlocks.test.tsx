import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { contrastRatio } from '@/lib/blockLayout';
import { createComponent } from '@/lib/storeContent';
import { StoreComponent, StorePage } from '@/types/store';
import { chooseOption } from './selectHelpers';

const theme = THEME_PRESETS[0].theme;
const pages: StorePage[] = [{ id: 'p1', title: 'About', slug: 'about', components: [] }];

const renderBlock = (component: StoreComponent, interactive = true) =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/s/gabc"
      interactive={interactive}
    />,
  );

const button = (props: Partial<Extract<StoreComponent, { type: 'BUTTON' }>['props']> = {}): Extract<StoreComponent, { type: 'BUTTON' }> => {
  const base = createComponent('BUTTON', 'b1', 0);
  if (base.type !== 'BUTTON') throw new Error('unreachable');
  return { ...base, props: { ...base.props, link: { kind: 'page', pageId: 'p1' }, ...props } };
};
const divider = (props: Partial<Extract<StoreComponent, { type: 'DIVIDER' }>['props']> = {}): Extract<StoreComponent, { type: 'DIVIDER' }> => {
  const base = createComponent('DIVIDER', 'd1', 0);
  if (base.type !== 'DIVIDER') throw new Error('unreachable');
  return { ...base, props: { ...base.props, ...props } };
};

describe('ButtonBlock outline contrast', () => {
  test.each(THEME_PRESETS.map((p) => [p.name, p] as const))('the outline label is at least 4.5:1 on the page background in %s', (_name, preset) => {
    render(
      <ComponentRenderer component={button({ style: 'outline', label: 'Outline' })} theme={preset.theme} store={{ handle: 'gabc', ownerWallet: 'GABC' }} products={[]} productsLoading={false} pages={pages} basePath="/s/gabc" />,
    );
    const el = screen.getByRole('link', { name: 'Outline' });
    expect(el).toHaveStyle({ color: preset.theme.textColor, borderColor: preset.theme.primaryColor });
    expect(contrastRatio(preset.theme.textColor, preset.theme.backgroundColor)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('ButtonBlock', () => {
  test('renders a link with the label for a page target', () => {
    renderBlock(button());
    const link = screen.getByRole('link', { name: 'Shop now' });
    expect(link).toHaveAttribute('href', '/s/gabc/about');
    expect(link).not.toHaveAttribute('target');
  });

  test('renders an anchor with rel="noopener noreferrer" for an outside address', () => {
    renderBlock(button({ link: { kind: 'url', href: 'https://shop.example.com/x' } }));
    const link = screen.getByRole('link', { name: 'Shop now' });
    expect(link).toHaveAttribute('href', 'https://shop.example.com/x');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test('renders nothing without a label or a resolvable link', () => {
    for (const c of [
      button({ label: '' }),
      button({ label: '   ' }),
      button({ link: null }),
      button({ link: { kind: 'url', href: 'javascript:alert(1)' } }),
      button({ link: { kind: 'page', pageId: 'gone' } }),
    ]) {
      const { container, unmount } = renderBlock(c);
      // Only the grid cell the renderer always supplies is left; it holds nothing.
      expect(container.firstElementChild).toBeEmptyDOMElement();
      unmount();
    }
  });

  test('the outline style and the size and alignment classes are literal', () => {
    const { container } = renderBlock(button({ style: 'outline', size: 'lg', align: 'right' }));
    const link = screen.getByRole('link');
    expect(link).toHaveClass('px-8', 'py-3', 'text-lg', 'bg-transparent');
    expect(link).not.toHaveClass('border-transparent');
    expect(container.firstElementChild?.firstElementChild).toHaveClass('text-right');
  });

  test('the solid style fills with a readable colour; small and left classes', () => {
    const { container } = renderBlock(button({ size: 'sm', align: 'left' }));
    const link = screen.getByRole('link');
    expect(link).toHaveClass('px-4', 'py-1.5', 'text-sm', 'border-transparent');
    expect(link.style.backgroundColor).not.toBe('');
    expect(container.firstElementChild?.firstElementChild).toHaveClass('text-left');
  });

  test('on the canvas (interactive false) it renders a span, never navigating', () => {
    renderBlock(button(), false);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Shop now').tagName).toBe('SPAN');
  });

  test('on the canvas an empty button shows a placeholder so it can be selected', () => {
    renderBlock(button({ label: '', link: null }), false);
    expect(screen.getByText(/add a label and a link/i)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('owner text is rendered as text, not HTML', () => {
    renderBlock(button({ label: '<b>x</b>' }));
    expect(screen.getByRole('link')).toHaveTextContent('<b>x</b>');
  });
});

describe('DividerBlock', () => {
  test('line renders an hr hidden from screen readers', () => {
    const { container } = renderBlock(divider({ kind: 'line' }));
    const hr = container.querySelector('hr');
    expect(hr).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  test.each([
    ['sm', 'my-2'],
    ['md', 'my-4'],
    ['lg', 'my-8'],
  ] as const)('line height %s uses %s', (height, cls) => {
    const { container } = renderBlock(divider({ kind: 'line', height }));
    expect(container.querySelector('hr')).toHaveClass(cls);
  });

  test.each([
    ['sm', 'h-4'],
    ['md', 'h-8'],
    ['lg', 'h-16'],
  ] as const)('space height %s renders an empty block of %s with no text', (height, cls) => {
    const { container } = renderBlock(divider({ kind: 'space', height }));
    expect(container.querySelector('hr')).toBeNull();
    const space = container.querySelector(`.${cls}`);
    expect(space).not.toBeNull();
    expect(space).toBeEmptyDOMElement();
    expect(container).toHaveTextContent('');
  });
});

describe('Button and Divider settings', () => {
  test('typing the label changes only the label', () => {
    const onChange = jest.fn();
    const b = button();
    render(<BlockSettings component={b} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'Buy' } });
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, label: 'Buy' } });
  });

  test('choosing a link reports it', async () => {
    const onChange = jest.fn();
    const b = button({ link: null });
    render(<BlockSettings component={b} pages={pages} onChange={onChange} />);
    await chooseOption('Link', 'About');
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, link: { kind: 'page', pageId: 'p1' } } });
  });

  test.each([
    ['Style', 'Outline', { style: 'outline' }],
    ['Size', 'Large', { size: 'lg' }],
    ['Alignment', 'Right', { align: 'right' }],
  ])('%s is chosen from a labelled select', async (label, option, patch) => {
    const onChange = jest.fn();
    const b = button();
    render(<BlockSettings component={b} pages={pages} onChange={onChange} />);
    await chooseOption(label, option);
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, ...patch } });
  });

  test('a button without a label or link shows a hint; a complete one does not', () => {
    const { rerender } = render(<BlockSettings component={button({ link: null })} pages={pages} onChange={jest.fn()} />);
    expect(screen.getByText(/won.t show until it has a label and a link/i)).toBeInTheDocument();
    rerender(<BlockSettings component={button()} pages={pages} onChange={jest.fn()} />);
    expect(screen.queryByText(/won.t show until/i)).not.toBeInTheDocument();
  });

  test.each([
    ['Kind', 'Empty space', { kind: 'space' }],
    ['Height', 'Large', { height: 'lg' }],
  ])('divider %s is chosen from a labelled select', async (label, option, patch) => {
    const onChange = jest.fn();
    const d = divider();
    render(<BlockSettings component={d} pages={pages} onChange={onChange} />);
    await chooseOption(label, option);
    expect(onChange).toHaveBeenCalledWith({ ...d, props: { ...d.props, ...patch } });
  });
});

test('Button settings label is reachable with userEvent', async () => {
  const onChange = jest.fn();
  render(<BlockSettings component={button({ label: '' })} pages={pages} onChange={onChange} />);
  await userEvent.type(screen.getByLabelText('Button label'), 'Go');
  expect(onChange).toHaveBeenCalled();
});
