export type ComponentType = 'HERO' | 'PRODUCT_GRID' | 'TEXT_BLOCK' | 'CONTACT_FORM';

export type LinkTarget = { kind: 'page'; pageId: string } | { kind: 'url'; href: string };

export interface HeroProps {
  title: string;
  subtitle: string;
  buttonLabel: string;
  buttonLink: LinkTarget | null;
  align: 'left' | 'center';
}
export interface TextBlockProps {
  heading: string;
  content: string;
}
export interface ProductGridProps {
  heading: string;
  showSearch: boolean;
}
export interface ContactFormProps {
  heading: string;
  intro: string;
}

export type StoreComponent =
  | { id: string; position: number; type: 'HERO'; props: HeroProps }
  | { id: string; position: number; type: 'TEXT_BLOCK'; props: TextBlockProps }
  | { id: string; position: number; type: 'PRODUCT_GRID'; props: ProductGridProps }
  | { id: string; position: number; type: 'CONTACT_FORM'; props: ContactFormProps };

export interface StoreTheme {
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
  style: 'navbar' | 'sidebar';
  brand: string;
  links: NavLink[];
}

export interface StoreDraft {
  components: StoreComponent[];
  theme: StoreTheme;
  pages: StorePage[];
  navigation: StoreNavigation | null;
}
