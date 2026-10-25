export type ComponentType = 'HERO' | 'PRODUCT_GRID' | 'TEXT_BLOCK' | 'CONTACT_FORM';

export interface StoreComponent {
  id: string;
  type: ComponentType;
  props: any;
  position: number;
}

export interface StoreTheme {
  primaryColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: 'Inter' | 'Roboto' | 'Open Sans' | 'Montserrat';
}

export interface StoreLayout {
  id: string;
  owner: string;
  components: StoreComponent[];
  theme: StoreTheme;
}
