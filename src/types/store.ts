export type ComponentType = 'HERO' | 'PRODUCT_GRID' | 'TEXT_BLOCK' | 'CONTACT_FORM' | 'IMAGE' | 'BUTTON' | 'DIVIDER' | 'FEATURE_STRIP' | 'FAQ' | 'TESTIMONIALS' | 'NOTICE_BANNER' | 'GALLERY' | 'FOOTER' | 'PRODUCT_ROW' | 'PROMO_RAIL' | 'NEWSLETTER';

export type LinkTarget = { kind: 'page'; pageId: string } | { kind: 'url'; href: string };

export interface HeroContent {
  title: string;
  subtitle: string;
  buttonLabel: string;
  buttonLink: LinkTarget | null;
  imageUrl?: string;
}
export interface HeroSlide extends HeroContent {
  id: string;
}
export interface HeroProps extends HeroContent {
  align: 'left' | 'center';
  slides?: HeroSlide[];
}
export interface TextBlockProps {
  heading: string;
  content: string;
}
// How many product cards a row holds on wide screens. Absent means the
// original grid (two columns, three from md up).
export type GridColumns = 2 | 3 | 4 | 5;
export interface ProductGridProps {
  heading: string;
  showSearch: boolean;
  columns?: GridColumns;
  // Optional collection settings; absent means all products in their existing order.
  source?: 'all' | 'featured' | 'category';
  category?: string;
  sort?: 'default' | 'price-asc' | 'price-desc' | 'name' | 'newest';
  limit?: number;
}
export type ImageAspect = 'auto' | '1:1' | '4:3' | '16:9';
export interface ImageProps {
  imageUrl: string;
  alt: string;
  caption: string;
  aspect: ImageAspect;
}
export type ButtonStyle = 'solid' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';
export type ButtonAlign = 'left' | 'center' | 'right';
export interface ButtonProps {
  label: string;
  link: LinkTarget | null;
  style: ButtonStyle;
  size: ButtonSize;
  align: ButtonAlign;
}
export type DividerKind = 'line' | 'space';
export type DividerHeight = 'sm' | 'md' | 'lg';
export interface DividerProps {
  kind: DividerKind;
  height: DividerHeight;
}
export type FeatureIcon = 'truck' | 'rotate-ccw' | 'shield-check' | 'headset' | 'gift' | 'leaf' | 'star' | 'tag';
export interface FeatureItem {
  id: string;
  icon: FeatureIcon;
  title: string;
  text: string;
}
export interface FeatureStripProps {
  items: FeatureItem[];
}
export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}
export interface FaqProps {
  heading: string;
  items: FaqItem[];
}
export interface TestimonialItem {
  id: string;
  quote: string;
  name: string;
  place: string;
}
export type GalleryColumns = 2 | 3 | 4;
export interface GalleryImage {
  id: string;
  imageUrl: string;
  alt: string;
}
export interface GalleryProps {
  heading: string;
  images: GalleryImage[];
  columns: GalleryColumns;
}
export interface FooterLink {
  id: string;
  label: string;
  target: LinkTarget;
}
export interface FooterColumn {
  id: string;
  heading: string;
  links: FooterLink[];
}
export interface FooterProps {
  columns: FooterColumn[];
  copyright: string;
  backToTop: boolean;
}
export interface TestimonialsProps {
  heading: string;
  items: TestimonialItem[];
}
export type NoticeTone = 'info' | 'promo' | 'alert';
export interface NoticeBannerProps {
  text: string;
  link: LinkTarget | null;
  linkLabel: string;
  tone: NoticeTone;
  dismissible: boolean;
}
export interface PromoCard {
  id: string;
  heading: string;
  subline: string;
  imageUrl: string;
  finePrint: string;
  // #rrggbb, or null for the default card colour.
  background: string | null;
  link: LinkTarget | null;
}
export interface PromoRailProps {
  heading: string;
  cards: PromoCard[];
}
export interface NewsletterProps {
  heading: string;
  intro: string;
  buttonLabel: string;
  successMessage: string;
}
export type RowSource = 'all' | 'picked';
export interface ProductRowProps {
  heading: string;
  source: RowSource;
  // Products picked by id, in the owner's order; used when source is 'picked'.
  productIds: string[];
  limit: number;
  showSeeAll: boolean;
  seeAllLabel: string;
}
export interface ContactFormProps {
  heading: string;
  intro: string;
}

export type BlockSpan = 3 | 4 | 6 | 8 | 9 | 12;
export interface BlockLayout {
  span: BlockSpan;
  minHeight: 'auto' | 'sm' | 'md' | 'lg';
  padding: 'default' | 'none' | 'compact' | 'spacious';
  background: string | null;
  corners: 'default' | 'square' | 'rounded';
}

export type StoreComponent =
  | { id: string; position: number; type: 'HERO'; props: HeroProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'TEXT_BLOCK'; props: TextBlockProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'PRODUCT_GRID'; props: ProductGridProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'CONTACT_FORM'; props: ContactFormProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'IMAGE'; props: ImageProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'BUTTON'; props: ButtonProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'DIVIDER'; props: DividerProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'FEATURE_STRIP'; props: FeatureStripProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'FAQ'; props: FaqProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'TESTIMONIALS'; props: TestimonialsProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'NOTICE_BANNER'; props: NoticeBannerProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'GALLERY'; props: GalleryProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'FOOTER'; props: FooterProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'PRODUCT_ROW'; props: ProductRowProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'PROMO_RAIL'; props: PromoRailProps; layout?: BlockLayout }
  | { id: string; position: number; type: 'NEWSLETTER'; props: NewsletterProps; layout?: BlockLayout };

export interface StoreTheme {
  brandName?: string;
  sharedFooter?: FooterProps | null;
  showCategoryLinks?: boolean;
  primaryColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: 'Inter' | 'Roboto' | 'Open Sans' | 'Montserrat';
}

export interface StorePage {
  id: string;
  title: string;
  slug: string;
  components: StoreComponent[];
}

export interface NavLink {
  id: string;
  label: string;
  target: LinkTarget;
}

export interface StoreNavigation {
  style: 'navbar' | 'sidebar' | 'header';
  brand: string;
  links: NavLink[];
}

export interface StoreDraft {
  components: StoreComponent[];
  theme: StoreTheme;
  pages: StorePage[];
  navigation: StoreNavigation | null;
}
