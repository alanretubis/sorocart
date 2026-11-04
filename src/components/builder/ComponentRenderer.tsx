import React from 'react';
import Link from 'next/link';
import { StoreComponent, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { resolveLink } from '@/lib/storeContent';
import { ProductGridBlock } from '@/components/builder/ProductGridBlock';
import { ContactFormBlock } from '@/components/builder/ContactFormBlock';

interface Props {
  component: StoreComponent;
  theme: StoreTheme;
  publicKey: string;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
  // False on the builder canvas, where a button must never navigate away.
  interactive?: boolean;
}

// Owner text is only ever rendered as React text children, never as HTML.
export const ComponentRenderer = ({ component, theme, publicKey, products, productsLoading, pages, basePath, interactive = true }: Props) => {
  switch (component.type) {
    case 'HERO': {
      const { title, subtitle, buttonLabel, buttonLink, align } = component.props;
      const resolved = buttonLabel.trim() && buttonLink ? resolveLink(buttonLink, pages, basePath) : null;
      const buttonClass = 'inline-block mt-6 px-6 py-2 rounded-lg font-semibold bg-white text-slate-900 hover:bg-slate-100 transition';
      return (
        <div
          className={`p-10 text-white rounded-lg my-4 shadow-md transition-colors ${align === 'left' ? 'text-left' : 'text-center'}`}
          style={{ backgroundColor: theme.primaryColor }}
        >
          {title && <h1 className="text-3xl font-bold break-words">{title}</h1>}
          {subtitle && <p className="mt-2 text-lg break-words">{subtitle}</p>}
          {resolved &&
            (!interactive ? (
              <span className={buttonClass}>{buttonLabel}</span>
            ) : resolved.external ? (
              <a href={resolved.href} target="_blank" rel="noopener noreferrer" className={buttonClass}>
                {buttonLabel}
              </a>
            ) : (
              <Link href={resolved.href} className={buttonClass}>
                {buttonLabel}
              </Link>
            ))}
        </div>
      );
    }
    case 'PRODUCT_GRID':
      return (
        <ProductGridBlock
          products={products}
          isLoading={productsLoading}
          heading={component.props.heading}
          showSearch={component.props.showSearch}
        />
      );
    case 'TEXT_BLOCK':
      return (
        <div className="p-10 border text-center rounded-lg my-4 shadow-sm" style={{ backgroundColor: theme.backgroundColor, color: theme.textColor, borderColor: theme.primaryColor }}>
          {component.props.heading && <h2 className="text-2xl font-bold mb-2 break-words">{component.props.heading}</h2>}
          <p className="whitespace-pre-wrap break-words italic">{component.props.content}</p>
        </div>
      );
    case 'CONTACT_FORM':
      return <ContactFormBlock publicKey={publicKey} heading={component.props.heading} intro={component.props.intro} />;
    default:
      return <div className="p-4 bg-red-100 text-red-500 rounded-lg my-4">Unknown Component</div>;
  }
};
