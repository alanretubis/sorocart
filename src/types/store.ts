export type ComponentType = 'HERO' | 'PRODUCT_GRID' | 'TEXT_BLOCK' | 'CONTACT_FORM';

export interface StoreComponent {
  id: string;
  type: ComponentType;
  props: any;
  position: number;
}

export interface StoreLayout {
  id: string;
  owner: string;
  components: StoreComponent[];
  theme: {
    primaryColor: string;
    fontFamily: string;
  };
}
