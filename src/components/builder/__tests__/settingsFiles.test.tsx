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
  ['NOTICE_BANNER', ['Text', 'Link', 'Link label', 'Tone', 'Let shoppers dismiss it']],
  ['FEATURE_STRIP', ['Icon', 'Title', 'Text']],
  ['FAQ', ['Heading', 'Question', 'Answer']],
  ['TESTIMONIALS', ['Heading', 'Quote', 'Name', 'Place']],
  ['GALLERY', ['Heading', 'Columns']],
  ['FOOTER', ['Copyright', 'Show a Back to top button', 'Column heading']],
  ['PROMO_RAIL', ['Heading', 'Card heading', 'Subline', 'Image address', 'Fine print', 'Card background colour']],
  ['NEWSLETTER', ['Heading', 'Intro', 'Button label', 'Success message']],
  ['PRODUCT_ROW', ['Heading', 'Source', 'Number of products', 'Show a See all link', 'See all label']],
];

test.each(LABELS)('%s settings expose the same field labels', (type, labels) => {
  const block = createComponent(type, 'b', 0);
  render(<BlockSettings component={block} pages={[]} onChange={jest.fn()} />);
  for (const label of labels) expect(screen.getAllByLabelText(label)[0]).toBeInTheDocument();
});

import { HeroSettings } from '@/components/builder/settings/HeroSettings';
import { TextBlockSettings } from '@/components/builder/settings/TextBlockSettings';
import { ProductGridSettings } from '@/components/builder/settings/ProductGridSettings';
import { ContactFormSettings } from '@/components/builder/settings/ContactFormSettings';
import { ImageSettings } from '@/components/builder/settings/ImageSettings';
import { ButtonSettings } from '@/components/builder/settings/ButtonSettings';
import { DividerSettings } from '@/components/builder/settings/DividerSettings';
import { FeatureStripSettings } from '@/components/builder/settings/FeatureStripSettings';
import { FaqSettings } from '@/components/builder/settings/FaqSettings';
import { TestimonialsSettings } from '@/components/builder/settings/TestimonialsSettings';
import { GallerySettings } from '@/components/builder/settings/GallerySettings';
import { FooterSettings } from '@/components/builder/settings/FooterSettings';
import { NoticeBannerSettings } from '@/components/builder/settings/NoticeBannerSettings';
import { PromoRailSettings } from '@/components/builder/settings/PromoRailSettings';
import { NewsletterSettings } from '@/components/builder/settings/NewsletterSettings';
import { ProductRowSettings } from '@/components/builder/settings/ProductRowSettings';
import { LayoutSettings } from '@/components/builder/settings/LayoutSettings';

test.each([
  ['HeroSettings', HeroSettings],
  ['TextBlockSettings', TextBlockSettings],
  ['ProductGridSettings', ProductGridSettings],
  ['ContactFormSettings', ContactFormSettings],
  ['ImageSettings', ImageSettings],
  ['ButtonSettings', ButtonSettings],
  ['DividerSettings', DividerSettings],
  ['FeatureStripSettings', FeatureStripSettings],
  ['FaqSettings', FaqSettings],
  ['TestimonialsSettings', TestimonialsSettings],
  ['NoticeBannerSettings', NoticeBannerSettings],
  ['GallerySettings', GallerySettings],
  ['FooterSettings', FooterSettings],
  ['ProductRowSettings', ProductRowSettings],
  ['PromoRailSettings', PromoRailSettings],
  ['NewsletterSettings', NewsletterSettings],
  ['LayoutSettings', LayoutSettings],
])('%s is exported as a function component', (_name, component) => {
  expect(typeof component).toBe('function');
});
