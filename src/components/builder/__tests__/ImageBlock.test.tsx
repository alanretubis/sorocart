import { fireEvent, render, screen } from '@testing-library/react';
import { ImageBlock } from '@/components/builder/ImageBlock';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { createComponent } from '@/lib/storeContent';
import { ImageAspect, StoreComponent } from '@/types/store';

const SRC = 'https://example.com/a.png';
const theme = THEME_PRESETS[0].theme;

const renderImage = (over: Partial<{ src: string; alt: string; caption: string; aspect: ImageAspect; placeholder: boolean }> = {}) =>
  render(<ImageBlock src={SRC} alt="A cat" caption="" aspect="auto" placeholder={false} {...over} />);

test('an image block renders an img with its alt text, a caption in a figcaption, and the aspect class', () => {
  const { container } = renderImage({ caption: 'My cat' });
  const img = screen.getByRole('img', { name: 'A cat' });
  expect(img).toHaveAttribute('src', SRC);
  expect(container.querySelector('figcaption')).toHaveTextContent('My cat');
  expect(img.className).not.toMatch(/aspect-/);
});

test.each([
  ['1:1', 'aspect-square'],
  ['4:3', 'aspect-[4/3]'],
  ['16:9', 'aspect-video'],
] as const)('aspect %s uses %s', (aspect, cls) => {
  renderImage({ aspect });
  expect(screen.getByRole('img')).toHaveClass(cls);
});

test('an image block with an empty or unsafe address renders nothing on the storefront and a placeholder on the canvas', () => {
  for (const src of ['', 'javascript:alert(1)', 'data:image/png;base64,AAAA']) {
    const store = renderImage({ src, placeholder: false });
    expect(store.container).toBeEmptyDOMElement();
    store.unmount();
    const canvas = renderImage({ src, placeholder: true });
    expect(canvas.container).toHaveTextContent('Add an image address');
    expect(canvas.container.querySelector('img')).toBeNull();
    canvas.unmount();
  }
});

test('an image block whose image fails to load shows its alt text in a box and no img', () => {
  const { container, unmount } = renderImage();
  fireEvent.error(screen.getByRole('img'));
  expect(container.querySelector('img')).toBeNull();
  expect(container).toHaveTextContent('A cat');
  unmount();
  const empty = renderImage({ alt: '' });
  fireEvent.error(empty.container.querySelector('img') as HTMLImageElement);
  expect(empty.container.querySelector('img')).toBeNull();
  expect(empty.container).toHaveTextContent('Image unavailable');
});

test('an image block uses the block layout', () => {
  const base = createComponent('IMAGE', 'i1', 0);
  if (base.type !== 'IMAGE') throw new Error('unreachable');
  const component: StoreComponent = {
    ...base,
    props: { ...base.props, imageUrl: SRC, alt: 'A cat' },
    layout: { span: 12, minHeight: 'auto', padding: 'none', background: '#000000', corners: 'default' },
  };
  const { container } = render(
    <ComponentRenderer component={component} theme={theme} store={{ handle: 'g', ownerWallet: 'G' }} products={[]} productsLoading={false} pages={[]} basePath="/s" />,
  );
  const box = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
  expect(box).toHaveStyle({ backgroundColor: '#000000' });
  expect(box).toHaveClass('p-0');
});
