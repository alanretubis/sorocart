import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { NavigationEditor } from '@/components/builder/NavigationEditor';
import { MAX_LABEL, MAX_LINKS } from '@/lib/storeContent';
import { chooseOption } from './selectHelpers';
import userEvent from '@testing-library/user-event';
import { NavLink, StoreNavigation, StorePage } from '@/types/store';

beforeAll(() => {
  // jsdom has no crypto.randomUUID
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'new-id' }, configurable: true });
});

const pages: StorePage[] = [{ id: 'p1', title: 'About', slug: 'about', components: [] }];
const link = (id: string, label: string): NavLink => ({ id, label, target: { kind: 'page', pageId: 'home' } });
const makeNav = (links: NavLink[] = []): StoreNavigation => ({ style: 'navbar', brand: 'Acme', links });

const setup = (navigation: StoreNavigation | null) => {
  const onChange = jest.fn();
  render(<NavigationEditor navigation={navigation} pages={pages} onChange={onChange} />);
  return onChange;
};

test('notes that navigation appears in Preview and on the live store', () => {
  setup(null);
  expect(screen.getByText(/appears in Preview and on the live store/)).toBeInTheDocument();
});

test('add link appends a link targeting Home with a generated id', () => {
  const onChange = setup(makeNav([link('a', 'First')]));
  fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
  expect(onChange).toHaveBeenCalledWith({
    ...makeNav(),
    links: [link('a', 'First'), { id: 'new-id', label: '', target: { kind: 'page', pageId: 'home' } }],
  });
});

test('editing a label calls onChange with the new label', () => {
  const onChange = setup(makeNav([link('a', 'First'), link('b', 'Second')]));
  fireEvent.change(screen.getByLabelText('Label for link 2'), { target: { value: 'Two' } });
  expect(onChange).toHaveBeenCalledWith(makeNav([link('a', 'First'), link('b', 'Two')]));
});

test('editing the brand calls onChange', () => {
  const onChange = setup(makeNav());
  fireEvent.change(screen.getByLabelText('Brand'), { target: { value: 'Shop' } });
  expect(onChange).toHaveBeenCalledWith({ ...makeNav(), brand: 'Shop' });
});

test('changing a link target calls onChange', async () => {
  const onChange = setup(makeNav([link('a', 'First')]));
  await chooseOption('Link', 'About');
  expect(onChange).toHaveBeenCalledWith(
    makeNav([{ id: 'a', label: 'First', target: { kind: 'page', pageId: 'p1' } }]),
  );
});

test('move up and move down reorder links', () => {
  const links = [link('a', 'A'), link('b', 'B'), link('c', 'C')];
  const onChange = setup(makeNav(links));
  fireEvent.click(screen.getByRole('button', { name: 'Move B up' }));
  expect(onChange).toHaveBeenLastCalledWith(makeNav([links[1], links[0], links[2]]));
  fireEvent.click(screen.getByRole('button', { name: 'Move B down' }));
  expect(onChange).toHaveBeenLastCalledWith(makeNav([links[0], links[2], links[1]]));
});

const dragLink = async (name: string, keys: string[]) => {
  const user = userEvent.setup();
  screen.getByRole('button', { name: `Drag to reorder ${name}` }).focus();
  await user.keyboard(' ');
  for (const k of keys) await user.keyboard(k);
  await user.keyboard(' ');
};

test('each link has a drag handle named after it', () => {
  setup(makeNav([link('a', 'A'), link('b', '')]));
  expect(screen.getByRole('button', { name: 'Drag to reorder A' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Drag to reorder link 2' })).toBeInTheDocument();
});

test('dragging a link reorders navigation.links', async () => {
  const links = [link('a', 'A'), link('b', 'B'), link('c', 'C')];
  const onChange = setup(makeNav(links));
  await dragLink('C', ['{ArrowUp}', '{ArrowUp}']);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith(makeNav([links[2], links[0], links[1]]));
});

test('after a drag the move buttons still work on the new order', async () => {
  const Parent = ({ spy }: { spy: (n: StoreNavigation | null) => void }) => {
    const [nav, setNav] = useState<StoreNavigation | null>(makeNav([link('a', 'A'), link('b', 'B'), link('c', 'C')]));
    return <NavigationEditor navigation={nav} pages={pages} onChange={(n) => { spy(n); setNav(n); }} />;
  };
  const spy = jest.fn();
  render(<Parent spy={spy} />);
  await dragLink('A', ['{ArrowDown}']);
  expect(spy).toHaveBeenLastCalledWith(makeNav([link('b', 'B'), link('a', 'A'), link('c', 'C')]));
  expect(screen.getByLabelText('Label for link 1')).toHaveValue('B');
  fireEvent.click(screen.getByRole('button', { name: 'Move A down' }));
  expect(spy).toHaveBeenLastCalledWith(makeNav([link('b', 'B'), link('c', 'C'), link('a', 'A')]));
});

test('the first link cannot move up and the last cannot move down', () => {
  setup(makeNav([link('a', 'A'), link('b', 'B')]));
  expect(screen.getByRole('button', { name: 'Move A up' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Move B down' })).toBeDisabled();
});

test('remove drops the link', () => {
  const onChange = setup(makeNav([link('a', 'A'), link('b', 'B')]));
  fireEvent.click(screen.getByRole('button', { name: 'Remove A' }));
  expect(onChange).toHaveBeenCalledWith(makeNav([link('b', 'B')]));
});

test('buttons for an unlabelled link are named by position', () => {
  setup(makeNav([link('a', '')]));
  expect(screen.getByRole('button', { name: 'Remove link 1' })).toBeInTheDocument();
});

test('choosing None calls onChange(null)', () => {
  const onChange = setup(makeNav());
  fireEvent.click(screen.getByRole('radio', { name: 'None' }));
  expect(onChange).toHaveBeenCalledWith(null);
});

test('choosing a style when there is no navigation creates an empty one', () => {
  const onChange = setup(null);
  fireEvent.click(screen.getByRole('radio', { name: 'Sidebar' }));
  expect(onChange).toHaveBeenCalledWith({ style: 'sidebar', brand: '', links: [] });
});

test('switching style keeps brand and links', () => {
  const onChange = setup(makeNav([link('a', 'A')]));
  fireEvent.click(screen.getByRole('radio', { name: 'Sidebar' }));
  expect(onChange).toHaveBeenCalledWith({ ...makeNav([link('a', 'A')]), style: 'sidebar' });
});

test('no link editing is shown while navigation is off', () => {
  setup(null);
  expect(screen.queryByRole('button', { name: 'Add link' })).not.toBeInTheDocument();
});

test('Add link is disabled at the 12-link limit, with a message', () => {
  const links = Array.from({ length: MAX_LINKS }, (_, i) => link(`l${i}`, `L${i}`));
  const onChange = setup(makeNav(links));
  expect(screen.getByRole('button', { name: 'Add link' })).toBeDisabled();
  expect(screen.getByText(`You can add up to ${MAX_LINKS} links.`)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
  expect(onChange).not.toHaveBeenCalled();
});

test('label and brand fields are limited in length', () => {
  setup(makeNav([link('a', 'A')]));
  expect(screen.getByLabelText('Brand')).toHaveAttribute('maxLength', String(MAX_LABEL));
  expect(screen.getByLabelText('Label for link 1')).toHaveAttribute('maxLength', String(MAX_LABEL));
});

test('each link has uniquely identified fields', () => {
  setup(makeNav([link('a', 'A'), link('b', 'B')]));
  const ids = [screen.getByLabelText('Label for link 1'), screen.getByLabelText('Label for link 2')].map((e) => e.id);
  expect(new Set(ids).size).toBe(2);
});

test('an empty label explains the link will not show', () => {
  setup(makeNav([link('a', '')]));
  expect(screen.getByText("Add a label or this link won't show.")).toBeInTheDocument();
});

test('a label hides the empty-label note', () => {
  setup(makeNav([link('a', 'Shop')]));
  expect(screen.queryByText(/Add a label/)).not.toBeInTheDocument();
});

describe('with a controlled parent', () => {
  const Parent = ({ spy }: { spy: (n: StoreNavigation | null) => void }) => {
    const [nav, setNav] = useState<StoreNavigation | null>(makeNav([link('a', 'Home link')]));
    return (
      <NavigationEditor
        navigation={nav}
        pages={pages}
        onChange={(n) => {
          spy(n);
          setNav(n);
        }}
      />
    );
  };
  const note = /Enter an address; until then this link points to Home/;

  test('a blank Outside address says the link still points to Home', async () => {
    render(<Parent spy={jest.fn()} />);
    await chooseOption('Link', 'Outside address');
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  test('unsafe text keeps the note and never stores the text', async () => {
    const spy = jest.fn();
    render(<Parent spy={spy} />);
    await chooseOption('Link', 'Outside address');
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'javascript:alert(1)' } });
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/javascript/);
  });

  test('a valid address stores it, hides the note, and switching to a page works', async () => {
    const spy = jest.fn();
    render(<Parent spy={spy} />);
    await chooseOption('Link', 'Outside address');
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'https://example.com' } });
    expect(screen.queryByText(/until then/)).not.toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith(
      makeNav([{ id: 'a', label: 'Home link', target: { kind: 'url', href: 'https://example.com' } }]),
    );
    await chooseOption('Link', 'About');
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith(
      makeNav([{ id: 'a', label: 'Home link', target: { kind: 'page', pageId: 'p1' } }]),
    );
  });

  test('a kept outside address is named in the note, not Home', () => {
    const Url = () => {
      const [nav, setNav] = useState<StoreNavigation | null>(
        makeNav([{ id: 'a', label: 'Out', target: { kind: 'url', href: 'https://a.com' } }]),
      );
      return <NavigationEditor navigation={nav} pages={pages} onChange={setNav} />;
    };
    render(<Url />);
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: '' } });
    expect(screen.getByText(/until then this link points to https:\/\/a\.com/)).toBeInTheDocument();
  });
});

test('the navigation editor offers Header with search', () => {
  const onChange = setup(makeNav([link('a', 'First')]));
  fireEvent.click(screen.getByRole('radio', { name: 'Header with search' }));
  expect(onChange).toHaveBeenCalledWith({ ...makeNav([link('a', 'First')]), style: 'header' });
});

describe('the "products" page and the header search', () => {
  const productsPage: StorePage = { id: 'pp', title: 'Our products', slug: 'products', components: [] };
  const renderEditor = (navigation: StoreNavigation | null, withPages: StorePage[]) =>
    render(<NavigationEditor navigation={navigation} pages={withPages} onChange={jest.fn()} />);

  test('warns that a page at /products takes over the header search, and names it', () => {
    renderEditor({ ...makeNav(), style: 'header' }, [...pages, productsPage]);
    const warning = screen.getByRole('note');
    expect(warning).toHaveTextContent('Our products');
    expect(warning).toHaveTextContent('opens that page instead of the search results');
    expect(warning).toHaveTextContent('delete it and add a page with another title');
  });

  test('no warning for the navbar, or without such a page', () => {
    const { unmount } = renderEditor(makeNav(), [...pages, productsPage]);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    unmount();
    renderEditor({ ...makeNav(), style: 'header' }, pages);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});
