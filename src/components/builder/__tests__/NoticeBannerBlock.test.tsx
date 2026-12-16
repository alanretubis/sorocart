import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { contrastRatio } from '@/lib/blockLayout';
import { NOTICE_TONE_COLORS, NOTICE_TONES, createComponent } from '@/lib/storeContent';
import { StoreComponent, StorePage } from '@/types/store';
import { chooseOption } from './selectHelpers';

const theme = THEME_PRESETS[0].theme;
const pages: StorePage[] = [{ id: 'p1', title: 'About', slug: 'about', components: [] }];

type Banner = Extract<StoreComponent, { type: 'NOTICE_BANNER' }>;
const banner = (props: Partial<Banner['props']> = {}, id = 'n1'): Banner => {
  const base = createComponent('NOTICE_BANNER', id, 0);
  if (base.type !== 'NOTICE_BANNER') throw new Error('unreachable');
  return { ...base, props: { ...base.props, ...props } };
};

const renderBlock = (component: StoreComponent, interactive = true, ownerWallet = 'GABC') =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      store={{ handle: 'gabc', ownerWallet }}
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/s/gabc"
      interactive={interactive}
    />,
  );

const KEY = 'sorocart-notice-dismissed:GABC:n1';

beforeEach(() => window.sessionStorage.clear());
afterEach(() => jest.restoreAllMocks());

test("each tone's colour pair is at least 4.5:1", () => {
  expect(NOTICE_TONES).toEqual(['info', 'promo', 'alert']);
  for (const tone of NOTICE_TONES) {
    const { background, text } = NOTICE_TONE_COLORS[tone];
    expect(contrastRatio(background, text)).toBeGreaterThanOrEqual(4.5);
  }
});

describe('NoticeBannerBlock', () => {
  test('shows the text and, when it has a label and a safe link, a link', () => {
    renderBlock(banner({ link: { kind: 'page', pageId: 'p1' }, linkLabel: 'See more' }));
    expect(screen.getByText('Free delivery on orders over 50 XLM')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See more' })).toHaveAttribute('href', '/s/gabc/about');
  });

  test('an outside address opens with rel="noopener noreferrer"', () => {
    renderBlock(banner({ link: { kind: 'url', href: 'https://shop.example.com/x' }, linkLabel: 'Go' }));
    const link = screen.getByRole('link', { name: 'Go' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test('no link without a label or without a resolvable target', () => {
    for (const props of [
      { link: { kind: 'page', pageId: 'p1' } as const, linkLabel: '' },
      { link: null, linkLabel: 'Go' },
      { link: { kind: 'url', href: 'javascript:alert(1)' } as const, linkLabel: 'Go' },
      { link: { kind: 'page', pageId: 'gone' } as const, linkLabel: 'Go' },
    ]) {
      const { unmount } = renderBlock(banner(props));
      expect(screen.getByText('Free delivery on orders over 50 XLM')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      unmount();
    }
  });

  test('uses the fixed colours of its tone', () => {
    renderBlock(banner({ tone: 'alert' }));
    const region = screen.getByText('Free delivery on orders over 50 XLM').closest('[data-notice]');
    expect(region).toHaveStyle({ backgroundColor: NOTICE_TONE_COLORS.alert.background, color: NOTICE_TONE_COLORS.alert.text });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('owner text is rendered as text, not HTML', () => {
    renderBlock(banner({ text: '<b>x</b>' }));
    expect(screen.getByText('<b>x</b>')).toBeInTheDocument();
  });

  test('without text renders nothing on the storefront', () => {
    for (const text of ['', '   ']) {
      const { container, unmount } = renderBlock(banner({ text }));
      expect(container.firstElementChild).toBeEmptyDOMElement();
      unmount();
    }
  });

  test('without text shows a placeholder on the canvas', () => {
    renderBlock(banner({ text: '' }), false);
    expect(screen.getByText(/add the notice text/i)).toBeInTheDocument();
  });

  test('a dismiss button named "Dismiss notice" appears only when dismissible, hides the banner and stores the key', () => {
    const { unmount } = renderBlock(banner({ dismissible: false }));
    expect(screen.queryByRole('button', { name: 'Dismiss notice' })).not.toBeInTheDocument();
    unmount();
    renderBlock(banner());
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
    expect(screen.queryByText('Free delivery on orders over 50 XLM')).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
  });

  test('a stored dismissal for the same store and block hides it on mount', () => {
    window.sessionStorage.setItem(KEY, '1');
    renderBlock(banner());
    expect(screen.queryByText('Free delivery on orders over 50 XLM')).not.toBeInTheDocument();
  });

  test('a dismissal for another block id or another store key does not hide it', () => {
    window.sessionStorage.setItem('sorocart-notice-dismissed:GABC:other', '1');
    window.sessionStorage.setItem('sorocart-notice-dismissed:GOTHER:n1', '1');
    renderBlock(banner());
    expect(screen.getByText('Free delivery on orders over 50 XLM')).toBeInTheDocument();
  });

  test('dismissing one of two banners leaves the other', () => {
    render(
      <>
        <ComponentRenderer component={banner({ text: 'First' }, 'n1')} theme={theme} store={{ handle: 'gabc', ownerWallet: 'GABC' }} products={[]} productsLoading={false} pages={pages} basePath="/s/gabc" />
        <ComponentRenderer component={banner({ text: 'Second' }, 'n2')} theme={theme} store={{ handle: 'gabc', ownerWallet: 'GABC' }} products={[]} productsLoading={false} pages={pages} basePath="/s/gabc" />
      </>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss notice' })[0]);
    expect(screen.queryByText('First')).not.toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  test('throwing sessionStorage still dismisses for the page and shows on mount', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderBlock(banner());
    expect(screen.getByText('Free delivery on orders over 50 XLM')).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
    });
    expect(screen.queryByText('Free delivery on orders over 50 XLM')).not.toBeInTheDocument();
  });

  test('a banner is not a landmark', () => {
    renderBlock(banner());
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.getByText('Free delivery on orders over 50 XLM').closest('[data-notice]')).not.toHaveAttribute('role');
  });

  test('data-dismissal-checked is set after the mount effect has read storage, also when the read fails', () => {
    const { unmount } = renderBlock(banner());
    expect(screen.getByText('Free delivery on orders over 50 XLM').closest('[data-notice]')).toHaveAttribute('data-dismissal-checked', 'true');
    unmount();
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderBlock(banner());
    expect(screen.getByText('Free delivery on orders over 50 XLM').closest('[data-notice]')).toHaveAttribute('data-dismissal-checked', 'true');
  });

  describe('focus after dismissing', () => {
    // jsdom has no layout, so every element reports no boxes; give the elements a box unless they opt out.
    beforeEach(() => {
      jest.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
        return (this.closest('[data-nolayout]') ? [] : [{}]) as unknown as DOMRectList;
      });
    });
    const page = (after: React.ReactNode, before: React.ReactNode = null) =>
      render(
        <>
          {before}
          <ComponentRenderer component={banner()} theme={theme} store={{ handle: 'gabc', ownerWallet: 'GABC' }} products={[]} productsLoading={false} pages={pages} basePath="/s/gabc" />
          {after}
        </>,
      );

    test('moves to the next focusable element after the banner', () => {
      page(<><span>plain</span><button>Next</button></>, <button>Before</button>);
      screen.getByRole('button', { name: 'Dismiss notice' }).focus();
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
    });

    test('skips tabindex -1 and disabled elements', () => {
      page(<><button tabIndex={-1}>Skip</button><button disabled>Off</button><a href="/x">Link</a></>);
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.getByRole('link', { name: 'Link' })).toHaveFocus();
    });

    test('with nothing after it, moves to the nearest preceding focusable element', () => {
      page(null, <><button>Far</button><button>Near</button></>);
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.getByRole('button', { name: 'Near' })).toHaveFocus();
    });

    test('never lands on a text-entry control, which would open a phone keyboard', () => {
      page(<><input aria-label="Search" /><textarea aria-label="Note" /><select aria-label="Pick"><option>a</option></select><button>Safe</button></>);
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.getByRole('button', { name: 'Safe' })).toHaveFocus();
    });

    test('skips elements that are not rendered or are inert, and includes summary', () => {
      page(
        <>
          <div data-nolayout><button>Hidden</button></div>
          <div ref={(el) => el?.setAttribute('inert', '')}><button>Inert</button></div>
          <details><summary>More</summary></details>
        </>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.getByText('More')).toHaveFocus();
    });

    test('focuses without scrolling', () => {
      const focus = jest.spyOn(HTMLElement.prototype, 'focus');
      page(<button>Next</button>);
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    test('moves on to the next candidate when focus did not land, then to preceding ones', () => {
      page(<><button data-stubborn>Stubborn</button><button>Ok</button></>, <button>Before</button>);
      const stubborn = screen.getByRole('button', { name: 'Stubborn' });
      stubborn.focus = () => undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.getByRole('button', { name: 'Ok' })).toHaveFocus();
    });

    test('falls back to preceding candidates when none after can take focus', () => {
      page(<button>Stubborn</button>, <button>Before</button>);
      screen.getByRole('button', { name: 'Stubborn' }).focus = () => undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();
    });

    test('with nothing focusable anywhere, does not throw', () => {
      page(null);
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
      expect(screen.queryByText('Free delivery on orders over 50 XLM')).not.toBeInTheDocument();
    });
  });

  test('on the canvas (interactive false) the dismiss button is not offered and the banner is always shown', () => {
    window.sessionStorage.setItem(KEY, '1');
    renderBlock(banner(), false);
    expect(screen.getByText('Free delivery on orders over 50 XLM')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dismiss notice' })).not.toBeInTheDocument();
  });

  test('on the canvas the link is not a link', () => {
    renderBlock(banner({ link: { kind: 'page', pageId: 'p1' }, linkLabel: 'See more' }), false);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('See more')).toBeInTheDocument();
  });
});

describe('NoticeBannerSettings', () => {
  test('typing the text changes only the text', () => {
    const onChange = jest.fn();
    const b = banner();
    render(<BlockSettings component={b} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Sale!' } });
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, text: 'Sale!' } });
  });

  test('typing the link label and choosing a link report them', async () => {
    const onChange = jest.fn();
    const b = banner();
    render(<BlockSettings component={b} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Link label'), { target: { value: 'More' } });
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, linkLabel: 'More' } });
    await chooseOption('Link', 'About');
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, link: { kind: 'page', pageId: 'p1' } } });
  });

  test('the tone is chosen from a labelled select', async () => {
    const onChange = jest.fn();
    const b = banner();
    render(<BlockSettings component={b} pages={pages} onChange={onChange} />);
    await chooseOption('Tone', 'Alert');
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, tone: 'alert' } });
  });

  test('the dismiss switch toggles dismissible', () => {
    const onChange = jest.fn();
    const b = banner();
    render(<BlockSettings component={b} pages={pages} onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Let shoppers dismiss it' }));
    expect(onChange).toHaveBeenCalledWith({ ...b, props: { ...b.props, dismissible: false } });
  });
});
