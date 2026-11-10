import { render, screen } from '@testing-library/react';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { createComponent } from '@/lib/storeContent';
import { ComponentType } from '@/types/store';

const LABELS: Array<[ComponentType, string[]]> = [
  ['HERO', ['Title', 'Subtitle', 'Button label', 'Background image address', 'Alignment']],
  ['TEXT_BLOCK', ['Heading', 'Text']],
  ['PRODUCT_GRID', ['Heading', 'Show search box', 'Columns']],
  ['CONTACT_FORM', ['Heading', 'Intro']],
  ['IMAGE', ['Image address', 'Alt text', 'Caption', 'Aspect ratio']],
  ['BUTTON', ['Button label', 'Link', 'Style', 'Size', 'Alignment']],
  ['DIVIDER', ['Kind', 'Height']],
];

test.each(LABELS)('%s settings expose the same field labels', (type, labels) => {
  const block = createComponent(type, 'b', 0);
  render(<BlockSettings component={block} pages={[]} onChange={jest.fn()} />);
  for (const label of labels) expect(screen.getByLabelText(label)).toBeInTheDocument();
});

import { HeroSettings } from '@/components/builder/settings/HeroSettings';
import { TextBlockSettings } from '@/components/builder/settings/TextBlockSettings';
import { ProductGridSettings } from '@/components/builder/settings/ProductGridSettings';
import { ContactFormSettings } from '@/components/builder/settings/ContactFormSettings';
import { ImageSettings } from '@/components/builder/settings/ImageSettings';
import { ButtonSettings } from '@/components/builder/settings/ButtonSettings';
import { DividerSettings } from '@/components/builder/settings/DividerSettings';
import { LayoutSettings } from '@/components/builder/settings/LayoutSettings';

test.each([
  ['HeroSettings', HeroSettings],
  ['TextBlockSettings', TextBlockSettings],
  ['ProductGridSettings', ProductGridSettings],
  ['ContactFormSettings', ContactFormSettings],
  ['ImageSettings', ImageSettings],
  ['ButtonSettings', ButtonSettings],
  ['DividerSettings', DividerSettings],
  ['LayoutSettings', LayoutSettings],
])('%s is exported as a function component', (_name, component) => {
  expect(typeof component).toBe('function');
});
