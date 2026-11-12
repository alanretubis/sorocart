import { BellRing, GalleryHorizontalEnd, CircleHelp, Image as ImageIcon, Images, LayoutGrid, Mail, MailPlus, Megaphone, Minus, MousePointerClick, PanelBottom, Quote, Rows3, ShoppingBag, Type, type LucideIcon } from 'lucide-react';
import type { ComponentType } from '@/types/store';

export type LibraryGroup = 'banners' | 'products' | 'content' | 'media' | 'forms' | 'page';

export const LIBRARY_GROUPS: readonly { id: LibraryGroup; name: string }[] = [
  { id: 'banners', name: 'Banners and promos' },
  { id: 'products', name: 'Products' },
  { id: 'content', name: 'Content' },
  { id: 'media', name: 'Media' },
  { id: 'forms', name: 'Forms' },
  { id: 'page', name: 'Page' },
];

export interface LibraryEntry {
  type: ComponentType;
  name: string;
  label: string;
  description: string;
  group: LibraryGroup;
  keywords: readonly string[];
  icon: LucideIcon;
}

export const LIBRARY: readonly LibraryEntry[] = [
  {
    type: 'HERO',
    name: 'Hero',
    label: 'Add Hero',
    description: 'A large banner with a title, subtitle and button.',
    group: 'banners',
    keywords: ['banner', 'header', 'headline', 'cover'],
    icon: Megaphone,
  },
  {
    type: 'BUTTON',
    name: 'Button',
    label: 'Add Button',
    description: 'A standalone button that links to a page or an outside address.',
    group: 'banners',
    keywords: ['cta', 'link', 'call to action'],
    icon: MousePointerClick,
  },
  {
    type: 'NOTICE_BANNER',
    name: 'Notice Banner',
    label: 'Add Notice Banner',
    description: 'A slim announcement bar that shoppers can dismiss.',
    group: 'banners',
    keywords: ['announcement', 'sale', 'promo', 'alert', 'notice'],
    icon: BellRing,
  },
  {
    type: 'PROMO_RAIL',
    name: 'Promo Rail',
    label: 'Add Promo Rail',
    description: 'A sideways-scrolling row of tall promo cards, each with a picture and a link.',
    group: 'banners',
    keywords: ['cards', 'carousel', 'promotions', 'slider', 'deals'],
    icon: GalleryHorizontalEnd,
  },
  {
    type: 'PRODUCT_GRID',
    name: 'Product Grid',
    label: 'Add Product Grid',
    description: 'Your products in a grid, with optional search.',
    group: 'products',
    keywords: ['shop', 'catalog', 'items', 'store'],
    icon: ShoppingBag,
  },
  {
    type: 'PRODUCT_ROW',
    name: 'Product Row',
    label: 'Add Product Row',
    description: 'A sideways-scrolling row of products, all of them or ones you pick.',
    group: 'products',
    keywords: ['featured', 'carousel', 'scroll', 'slider', 'deals'],
    icon: Rows3,
  },
  {
    type: 'TEXT_BLOCK',
    name: 'Text Block',
    label: 'Add Text Block',
    description: 'A heading with a paragraph of text.',
    group: 'content',
    keywords: ['paragraph', 'copy', 'about', 'heading'],
    icon: Type,
  },
  {
    type: 'FEATURE_STRIP',
    name: 'Feature Strip',
    label: 'Add Feature Strip',
    description: 'A row of short benefits, each with an icon, such as delivery or returns.',
    group: 'content',
    keywords: ['delivery', 'returns', 'benefits'],
    icon: LayoutGrid,
  },
  {
    type: 'FAQ',
    name: 'FAQ',
    label: 'Add FAQ',
    description: 'Questions with answers that open and close.',
    group: 'content',
    keywords: ['questions', 'help'],
    icon: CircleHelp,
  },
  {
    type: 'TESTIMONIALS',
    name: 'Testimonials',
    label: 'Add Testimonials',
    description: 'Quotes from happy customers, with their names.',
    group: 'content',
    keywords: ['reviews', 'quotes'],
    icon: Quote,
  },
  {
    type: 'IMAGE',
    name: 'Image',
    label: 'Add Image',
    description: 'A single picture with an optional caption.',
    group: 'media',
    keywords: ['photo', 'picture', 'banner image'],
    icon: ImageIcon,
  },
  {
    type: 'GALLERY',
    name: 'Image Gallery',
    label: 'Add Image Gallery',
    description: 'A grid of pictures, two to four across.',
    group: 'media',
    keywords: ['photos', 'pictures', 'grid'],
    icon: Images,
  },
  {
    type: 'DIVIDER',
    name: 'Divider',
    label: 'Add Divider',
    description: 'A thin line or an empty gap to separate parts of the page.',
    group: 'page',
    keywords: ['spacer', 'line', 'gap', 'separator'],
    icon: Minus,
  },
  {
    type: 'FOOTER',
    name: 'Footer',
    label: 'Add Footer',
    description: 'Columns of links with a copyright line and a way back to the top.',
    group: 'page',
    keywords: ['links', 'bottom', 'copyright'],
    icon: PanelBottom,
  },
  {
    type: 'CONTACT_FORM',
    name: 'Contact Form',
    label: 'Add Contact Form',
    description: 'A form for visitors to send you a message.',
    group: 'forms',
    keywords: ['email', 'message', 'enquiry', 'inquiry'],
    icon: Mail,
  },
  {
    type: 'NEWSLETTER',
    name: 'Newsletter',
    label: 'Add Newsletter',
    description: 'An email sign-up form so shoppers can join your mailing list.',
    group: 'forms',
    keywords: ['email', 'subscribe', 'mailing list', 'signup'],
    icon: MailPlus,
  },
];

export function filterLibrary(query: string): LibraryEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...LIBRARY];
  return LIBRARY.filter((e) => [e.name, e.description, ...e.keywords].join(' ').toLowerCase().includes(q));
}

export function libraryEntry(type: ComponentType): LibraryEntry {
  const entry = LIBRARY.find((e) => e.type === type);
  if (!entry) throw new Error(`No library entry for component type ${type}`);
  return entry;
}
