import React from 'react';
import { StoreComponent, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { ProductGridBlock } from '@/components/builder/ProductGridBlock';
import { ContactFormBlock } from '@/components/builder/ContactFormBlock';

interface Props {
  component: StoreComponent;
  theme: StoreTheme;
  publicKey: string;
  products: ProductDTO[];
  productsLoading: boolean;
}

export const ComponentRenderer = ({ component, theme, publicKey, products, productsLoading }: Props) => {
  switch (component.type) {
    case 'HERO':
      return (
        <div
          className="p-10 text-white text-center rounded-lg my-4 shadow-md transition-colors"
          style={{ backgroundColor: theme.primaryColor }}
        >
          <h1 className="text-3xl font-bold">{component.props.title || 'Welcome to my Store'}</h1>
        </div>
      );
    case 'PRODUCT_GRID':
      return <ProductGridBlock products={products} isLoading={productsLoading} />;
    case 'TEXT_BLOCK':
      return (
        <div className="p-10 border text-center rounded-lg my-4 italic shadow-sm" style={{ backgroundColor: theme.backgroundColor, color: theme.textColor, borderColor: theme.primaryColor }}>
          {component.props.content || 'Custom Text Block'}
        </div>
      );
    case 'CONTACT_FORM':
      return <ContactFormBlock publicKey={publicKey} />;
    default:
      return <div className="p-4 bg-red-100 text-red-500 rounded-lg my-4">Unknown Component</div>;
  }
};
