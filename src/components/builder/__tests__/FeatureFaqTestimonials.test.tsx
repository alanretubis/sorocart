import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { FaqItem, FeatureItem, StoreComponent, TestimonialItem } from '@/types/store';

const theme = THEME_PRESETS[0].theme;

let uuid = 0;
beforeEach(() => {
  uuid = 0;
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => `uuid-${++uuid}` }, configurable: true });
});

const renderBlock = (component: StoreComponent, interactive = true) =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={[]}
      basePath="/s/gabc"
      interactive={interactive}
    />,
  );

type Of<T extends StoreComponent['type']> = Extract<StoreComponent, { type: T }>;
const strip = (items: FeatureItem[]): Of<'FEATURE_STRIP'> => ({ id: 's1', position: 0, type: 'FEATURE_STRIP', props: { items } });
const faq = (items: FaqItem[], heading = 'Questions'): Of<'FAQ'> => ({ id: 'q1', position: 0, type: 'FAQ', props: { heading, items } });
const tms = (items: TestimonialItem[], heading = 'Kind words'): Of<'TESTIMONIALS'> => ({ id: 't1', position: 0, type: 'TESTIMONIALS', props: { heading, items } });
const fi = (id: string, extra: Partial<FeatureItem> = {}): FeatureItem => ({ id, icon: 'truck', title: `Title ${id}`, text: `Text ${id}`, ...extra });
const qi = (id: string, extra: Partial<FaqItem> = {}): FaqItem => ({ id, question: `Question ${id}?`, answer: `Answer ${id}.`, ...extra });
const ti = (id: string, extra: Partial<TestimonialItem> = {}): TestimonialItem => ({ id, quote: `Quote ${id}`, name: `Name ${id}`, place: `Place ${id}`, ...extra });

describe('FeatureStripBlock', () => {
  test('renders each title and text with its icon hidden from screen readers', () => {
    const { container } = renderBlock(strip([fi('a'), fi('b', { icon: 'gift' })]));
    expect(screen.getByText('Title a')).toBeInTheDocument();
    expect(screen.getByText('Text b')).toBeInTheDocument();
    const icons = container.querySelectorAll('svg');
    expect(icons).toHaveLength(2);
    icons.forEach((svg) => expect(svg).toHaveAttribute('aria-hidden', 'true'));
  });

  test('is a wrapping grid', () => {
    const { container } = renderBlock(strip([fi('a')]));
    expect(container.querySelector('ul')).toHaveClass('grid', 'grid-cols-1', 'sm:grid-cols-2', 'lg:grid-cols-3');
  });

  test('with no items renders nothing on the storefront and a placeholder on the canvas', () => {
    const { container, unmount } = renderBlock(strip([]));
    expect(container.firstElementChild).toBeEmptyDOMElement();
    unmount();
    renderBlock(strip([]), false);
    expect(screen.getByText(/add features/i)).toBeInTheDocument();
  });

  test('items with neither a title nor a text are skipped; a block of only those is empty', () => {
    const { container } = renderBlock(strip([fi('a', { title: ' ', text: '' })]));
    expect(container.firstElementChild).toBeEmptyDOMElement();
  });

  test('owner text stays literal', () => {
    renderBlock(strip([fi('a', { title: '<b>x</b>', text: '<i>y</i>' })]));
    expect(screen.getByText('<b>x</b>')).toBeInTheDocument();
    expect(screen.getByText('<i>y</i>')).toBeInTheDocument();
  });
});

describe('FaqBlock', () => {
  test('renders one details per item, closed by default, with the question as the summary', () => {
    const { container } = renderBlock(faq([qi('a'), qi('b')]));
    const details = container.querySelectorAll('details');
    expect(details).toHaveLength(2);
    details.forEach((d) => expect(d).not.toHaveAttribute('open'));
    expect(container.querySelectorAll('details > summary')[0]).toHaveTextContent('Question a?');
    expect(screen.getByText('Answer a.')).toBeInTheDocument();
  });

  test('the heading renders only when set', () => {
    const { unmount } = renderBlock(faq([qi('a')]));
    expect(screen.getByRole('heading', { name: 'Questions' })).toBeInTheDocument();
    unmount();
    renderBlock(faq([qi('a')], ' '));
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  test('answers keep their line breaks', () => {
    renderBlock(faq([qi('a', { answer: 'one\ntwo' })]));
    expect(screen.getByText(/one/)).toHaveClass('whitespace-pre-wrap');
  });

  test('owner text stays literal', () => {
    renderBlock(faq([qi('a', { question: '<b>q</b>', answer: '<i>a</i>' })]));
    expect(screen.getByText('<b>q</b>')).toBeInTheDocument();
    expect(screen.getByText('<i>a</i>')).toBeInTheDocument();
  });

  test('with no usable items renders nothing on the storefront and a placeholder on the canvas', () => {
    const { container, unmount } = renderBlock(faq([qi('a', { question: '  ' })]));
    expect(container.firstElementChild).toBeEmptyDOMElement();
    unmount();
    renderBlock(faq([]), false);
    expect(screen.getByText(/add questions/i)).toBeInTheDocument();
  });
});

describe('TestimonialsBlock', () => {
  test('renders blockquotes with the name and place in a footer line', () => {
    const { container } = renderBlock(tms([ti('a'), ti('b', { place: '' })]));
    const quotes = container.querySelectorAll('blockquote');
    expect(quotes).toHaveLength(2);
    expect(quotes[0]).toHaveTextContent('Quote a');
    expect(quotes[0].querySelector('footer')).toHaveTextContent('Name a, Place a');
    expect(quotes[1].querySelector('footer')).toHaveTextContent(/^Name b$/);
    expect(screen.getByRole('heading', { name: 'Kind words' })).toBeInTheDocument();
  });

  test('is a wrapping grid', () => {
    const { container } = renderBlock(tms([ti('a')]));
    expect(container.querySelector('ul')).toHaveClass('grid', 'grid-cols-1', 'md:grid-cols-2');
  });

  test('owner text stays literal', () => {
    renderBlock(tms([ti('a', { quote: '<b>q</b>', name: '<i>n</i>' })]));
    expect(screen.getByText('<b>q</b>')).toBeInTheDocument();
    expect(screen.getByText(/<i>n<\/i>/)).toBeInTheDocument();
  });

  test('with no quotes renders nothing on the storefront and a placeholder on the canvas', () => {
    const { container, unmount } = renderBlock(tms([ti('a', { quote: '' })]));
    expect(container.firstElementChild).toBeEmptyDOMElement();
    unmount();
    renderBlock(tms([]), false);
    expect(screen.getByText(/add quotes/i)).toBeInTheDocument();
  });
});

describe('list settings', () => {
  const setup = (component: StoreComponent) => {
    const onChange = jest.fn();
    render(<BlockSettings component={component} pages={[]} onChange={onChange} />);
    return onChange;
  };

  test('feature strip: edit title and text, choose an icon, add, remove and reorder', async () => {
    const c = strip([fi('a'), fi('b')]);
    const onChange = setup(c);
    fireEvent.change(screen.getAllByLabelText('Title')[1], { target: { value: 'New' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { items: [c.props.items[0], { ...c.props.items[1], title: 'New' }] } });
    fireEvent.change(screen.getAllByLabelText('Text')[0], { target: { value: 'Hi' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { items: [{ ...c.props.items[0], text: 'Hi' }, c.props.items[1]] } });
    await userEvent.click(screen.getAllByRole('combobox', { name: 'Icon' })[0]);
    await userEvent.click(await screen.findByRole('option', { name: 'Gift' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { items: [{ ...c.props.items[0], icon: 'gift' }, c.props.items[1]] } });
    await userEvent.click(screen.getByRole('button', { name: 'Add feature' }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...c,
      props: { items: [...c.props.items, { id: 'uuid-1', icon: 'star', title: '', text: '' }] },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Remove feature 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { items: [c.props.items[1]] } });
    screen.getByRole('button', { name: 'Drag to reorder feature 1' }).focus();
    await userEvent.keyboard(' {ArrowDown} ');
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { items: [c.props.items[1], c.props.items[0]] } });
  });

  test('faq: edit heading, question and answer, add and remove', async () => {
    const c = faq([qi('a'), qi('b')]);
    const onChange = setup(c);
    fireEvent.change(screen.getByLabelText('Heading'), { target: { value: 'Help' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, heading: 'Help' } });
    fireEvent.change(screen.getAllByLabelText('Question')[0], { target: { value: 'Why?' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [{ ...c.props.items[0], question: 'Why?' }, c.props.items[1]] } });
    fireEvent.change(screen.getAllByLabelText('Answer')[1], { target: { value: 'Because' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [c.props.items[0], { ...c.props.items[1], answer: 'Because' }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Add question' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [...c.props.items, { id: 'uuid-1', question: '', answer: '' }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Remove question 2' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [c.props.items[0]] } });
  });

  test('testimonials: edit quote, name and place, add and remove', async () => {
    const c = tms([ti('a')]);
    const onChange = setup(c);
    fireEvent.change(screen.getByLabelText('Quote'), { target: { value: 'Wow' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [{ ...c.props.items[0], quote: 'Wow' }] } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bo' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [{ ...c.props.items[0], name: 'Bo' }] } });
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: 'Rome' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [{ ...c.props.items[0], place: 'Rome' }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Add testimonial' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [c.props.items[0], { id: 'uuid-1', quote: '', name: '', place: '' }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Remove testimonial 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, items: [] } });
  });

  test('add disables at the limit', () => {
    const six = Array.from({ length: 6 }, (_, i) => fi(`f${i}`));
    const { unmount } = render(<BlockSettings component={strip(six)} pages={[]} onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Add feature' })).toBeDisabled();
    expect(screen.getByText('Limit of 6 reached')).toBeVisible();
    unmount();
    const twelve = Array.from({ length: 12 }, (_, i) => qi(`q${i}`));
    const r2 = render(<BlockSettings component={faq(twelve)} pages={[]} onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Add question' })).toBeDisabled();
    r2.unmount();
    render(<BlockSettings component={tms(six.map((f) => ti(f.id)))} pages={[]} onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Add testimonial' })).toBeDisabled();
  });
});
