import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';
import { DEFAULT_THEME, THEME_PRESETS } from '@/lib/themePresets';
import { MAX_LABEL, MAX_SUBTITLE, MAX_TITLE, createComponent } from '@/lib/storeContent';
import { NewsletterProps, StoreComponent } from '@/types/store';

const mockLayout = jest.fn();
jest.mock('@/hooks/useStoreLayout', () => ({
  ...jest.requireActual('@/hooks/useStoreLayout'),
  useStoreLayout: (k: string) => mockLayout(k),
}));
jest.mock('@/hooks/useProducts', () => ({ useProducts: () => ({ products: [], isLoading: false }) }));
jest.mock('@/hooks/useStorePublish', () => ({ useStorePublish: () => ({ error: null, publish: jest.fn() }) }));

const theme = THEME_PRESETS[0].theme;
const RETRY = "We couldn't sign you up right now. Please try again.";
const PREVIEW_NOTE = 'Sign-ups are turned off in the preview.';

type Newsletter = Extract<StoreComponent, { type: 'NEWSLETTER' }>;
const newsletter = (props: Partial<NewsletterProps> = {}, id = 'n1'): Newsletter => {
  const base = createComponent('NEWSLETTER', id, 0);
  if (base.type !== 'NEWSLETTER') throw new Error('unreachable');
  return { ...base, props: { ...base.props, ...props } };
};

const renderBlock = (component: StoreComponent, opts: { interactive?: boolean; preview?: boolean } = {}) =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={[]}
      basePath="/s/gabc"
      interactive={opts.interactive}
      preview={opts.preview}
    />,
  );

const respond = (status: number) => ({ ok: status >= 200 && status < 300, status, json: async () => (status === 201 ? { success: true } : { error: 'Sign-ups are not available' }) }) as Response;

let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn(async () => respond(201));
  global.fetch = fetchMock;
  mockLayout.mockReset();
});

const emailField = () => screen.getByLabelText('Email address');
const subscribe = () => screen.getByRole('button', { name: 'Subscribe' });

describe('NewsletterBlock', () => {
  test('shows heading, intro, a labelled email field and the button', () => {
    renderBlock(newsletter());
    expect(screen.getByRole('heading', { name: 'Stay in the loop' })).toBeInTheDocument();
    expect(screen.getByText('Get news about new products and offers.')).toBeInTheDocument();
    const field = emailField();
    expect(field).toHaveAttribute('type', 'email');
    expect(field).toHaveAttribute('maxLength', '254');
    expect(field).toHaveAttribute('autocomplete', 'email');
    expect(field).toBeEnabled();
    expect(subscribe()).toHaveAttribute('type', 'submit');
    expect(subscribe()).toBeEnabled();
    expect(screen.queryByText(PREVIEW_NOTE)).not.toBeInTheDocument();
  });

  test('an empty heading and intro are left out, and empty button and success texts fall back to the defaults', async () => {
    renderBlock(newsletter({ heading: ' ', intro: '', buttonLabel: '  ', successMessage: '' }));
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    await userEvent.type(emailField(), 'ada@example.com');
    await userEvent.click(subscribe());
    expect(await screen.findByRole('status')).toHaveTextContent('Thanks for subscribing!');
  });

  test('an invalid email shows the alert and sends nothing', async () => {
    renderBlock(newsletter());
    await userEvent.type(emailField(), 'not-an-email');
    await userEvent.click(subscribe());
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Enter a valid email address.');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(emailField()).toHaveValue('not-an-email');
    expect(emailField()).toHaveAttribute('aria-invalid', 'true');
    expect(emailField().getAttribute('aria-describedby')).toBe(alert.id);
    expect(emailField()).toHaveFocus();
    // An empty field is refused too.
    await userEvent.clear(emailField());
    await userEvent.click(subscribe());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('a valid email posts the normalized body and shows the success message', async () => {
    renderBlock(newsletter({ successMessage: 'You are in!' }));
    await userEvent.type(emailField(), '  Ada@Example.com ');
    await userEvent.click(subscribe());
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('You are in!');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/store/newsletter');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    // Sent trimmed; the server lower-cases it.
    expect(JSON.parse(String(init.body))).toEqual({ store: 'gabc', email: 'Ada@Example.com' });
    // The form is replaced, and focus moves to the message instead of a removed button.
    expect(screen.queryByLabelText('Email address')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(status).toHaveAttribute('tabindex', '-1');
    expect(status).toHaveFocus();
  });

  test('a failed request shows the retry message and keeps the email', async () => {
    fetchMock.mockImplementationOnce(async () => respond(404)).mockImplementationOnce(async () => respond(500)).mockImplementationOnce(async () => {
      throw new TypeError('offline');
    });
    renderBlock(newsletter());
    await userEvent.type(emailField(), 'ada@example.com');
    for (let i = 0; i < 3; i++) {
      await userEvent.click(subscribe());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(i + 1));
      expect(await screen.findByRole('alert')).toHaveTextContent(RETRY);
      expect(emailField()).toHaveValue('ada@example.com');
      expect(emailField()).toHaveFocus();
      expect(subscribe()).toBeEnabled();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    }
    // A later success clears the error.
    await userEvent.click(subscribe());
    expect(await screen.findByRole('status')).toHaveTextContent('Thanks for subscribing!');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('the button is disabled while pending', async () => {
    let resolve: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { resolve = r; }));
    renderBlock(newsletter());
    await userEvent.type(emailField(), 'ada@example.com');
    await userEvent.click(subscribe());
    const pending = await screen.findByRole('button', { name: 'Subscribing...' });
    expect(pending).toBeDisabled();
    // A second submit while pending sends nothing more.
    fireEvent.submit(emailField().closest('form') as HTMLFormElement);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolve(respond(201));
    expect(await screen.findByRole('status')).toHaveTextContent('Thanks for subscribing!');
  });

  test('on the canvas nothing is sent and the form is disabled', () => {
    renderBlock(newsletter(), { interactive: false });
    expect(emailField()).toBeDisabled();
    expect(subscribe()).toBeDisabled();
    fireEvent.submit(emailField().closest('form') as HTMLFormElement);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(PREVIEW_NOTE)).not.toBeInTheDocument();
  });

  test('in the preview nothing is sent and the note shows', () => {
    renderBlock(newsletter(), { preview: true });
    expect(screen.getByText(PREVIEW_NOTE)).toBeInTheDocument();
    expect(emailField()).toBeDisabled();
    expect(subscribe()).toBeDisabled();
    fireEvent.change(emailField(), { target: { value: 'ada@example.com' } });
    fireEvent.submit(emailField().closest('form') as HTMLFormElement);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  test("the visitor's text is rendered as text", async () => {
    const markup = '<img src=x onerror="alert(1)"><b>bold</b>';
    const { container } = renderBlock(newsletter({ heading: markup, intro: markup, buttonLabel: '<i>Go</i>', successMessage: markup }));
    expect(screen.getByRole('heading', { name: markup })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '<i>Go</i>' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email address'), '<b>a</b>@x.co');
    await userEvent.click(screen.getByRole('button', { name: '<i>Go</i>' }));
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).email).toBe('<b>a</b>@x.co');
    expect(await screen.findByRole('status')).toHaveTextContent(markup);
    expect(container.querySelector('img, b, i')).toBeNull();
  });

  test('two blocks on one page use distinct ids for their fields and messages', async () => {
    render(
      <>
        <ComponentRenderer component={newsletter({ heading: 'First' }, 'a')} theme={theme} store={{ handle: 'gabc', ownerWallet: 'GABC' }} products={[]} productsLoading={false} pages={[]} basePath="/s/gabc" />
        <ComponentRenderer component={newsletter({ heading: 'Second' }, 'b')} theme={theme} store={{ handle: 'gabc', ownerWallet: 'GABC' }} products={[]} productsLoading={false} pages={[]} basePath="/s/gabc" />
      </>,
    );
    const fields = screen.getAllByLabelText('Email address');
    expect(fields).toHaveLength(2);
    expect(fields[0].id).not.toBe(fields[1].id);
    await userEvent.click(screen.getAllByRole('button', { name: 'Subscribe' })[1]);
    const alert = screen.getByRole('alert');
    expect(fields[1].getAttribute('aria-describedby')).toBe(alert.id);
    expect(fields[0]).not.toHaveAttribute('aria-describedby');
    expect(document.querySelectorAll(`[id="${alert.id}"]`)).toHaveLength(1);
  });
});

describe('the preview flag', () => {
  test('ComponentRenderer and StorefrontView pass preview through, and PreviewStorefront sets it', () => {
    const view = (preview?: boolean) =>
      render(
        <StorefrontView
          components={[newsletter()]}
          theme={DEFAULT_THEME}
          store={{ handle: 'gabc', ownerWallet: 'GABC' }}
          products={[]}
          productsLoading={false}
          pages={[]}
          basePath="/s/gabc"
          pageNotFound={false}
          activeSlug={null}
          navigation={null}
          preview={preview}
        />,
      );
    const live = view();
    expect(emailField()).toBeEnabled();
    expect(screen.queryByText(PREVIEW_NOTE)).not.toBeInTheDocument();
    live.unmount();
    // The live page reads the shopper session; the preview must make no request at all.
    fetchMock.mockClear();
    const previewed = view(true);
    expect(emailField()).toBeDisabled();
    expect(screen.getByText(PREVIEW_NOTE)).toBeInTheDocument();
    previewed.unmount();

    mockLayout.mockReturnValue({
      components: [newsletter()], theme: DEFAULT_THEME, pages: [], navigation: null, isLoading: false, loadError: false, retryLoad: jest.fn(), refreshDraft: jest.fn(),
    });
    render(<PreviewStorefront accountId="acct-1" store={{ handle: 'gabc', ownerWallet: 'GABC' }} storeId="s1" />);
    expect(screen.getByText(PREVIEW_NOTE)).toBeInTheDocument();
    expect(emailField()).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('newsletter settings', () => {
  test('edits each of the four fields, each capped at its limit', () => {
    const c = newsletter();
    const onChange = jest.fn();
    render(<BlockSettings component={c} pages={[]} onChange={onChange} />);
    const cases: Array<[string, keyof NewsletterProps, number]> = [
      ['Heading', 'heading', MAX_TITLE],
      ['Intro', 'intro', MAX_SUBTITLE],
      ['Button label', 'buttonLabel', MAX_LABEL],
      ['Success message', 'successMessage', MAX_SUBTITLE],
    ];
    for (const [label, key, max] of cases) {
      const field = screen.getByLabelText(label);
      expect(field).toHaveValue(c.props[key]);
      expect(field).toHaveAttribute('maxLength', String(max));
      fireEvent.change(field, { target: { value: `New ${label}` } });
      expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, [key]: `New ${label}` } });
    }
  });
});
