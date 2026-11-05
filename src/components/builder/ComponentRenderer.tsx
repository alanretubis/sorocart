import React from 'react';
import Link from 'next/link';
import { BlockLayout, StoreComponent, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { HEX_COLOR, backgroundOf, blockClasses, contrastRatio, cornersClass, layoutOf, paddingClass, readableTextOn } from '@/lib/blockLayout';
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
  // False when the caller supplies the grid cell itself (the canvas does, so the
  // sortable item is the cell).
  wrap?: boolean;
}

// Owner text is only ever rendered as React text children, never as HTML.
export const ComponentRenderer = ({ wrap = true, ...props }: Props) => {
  const block = <Block {...props} />;
  return wrap ? <div className={blockClasses(layoutOf(props.component))}>{block}</div> : block;
};

const DARK_BUTTON = '#0f172a';

const Block = ({ component, theme, publicKey, products, productsLoading, pages, basePath, interactive = true }: Props) => {
  const layout: BlockLayout = layoutOf(component);
  const background = backgroundOf(layout);
  switch (component.type) {
    case 'HERO': {
      const { title, subtitle, buttonLabel, buttonLink, align } = component.props;
      const resolved = buttonLabel.trim() && buttonLink ? resolveLink(buttonLink, pages, basePath) : null;
      const heroBackground = background ?? theme.primaryColor;
      // The yellow button stays as it is unless it would not stand out from the hero.
      const whiteButtonFails = HEX_COLOR.test(heroBackground) && contrastRatio('#ffd814', heroBackground) < 3;
      const buttonClass = `inline-block mt-6 px-6 py-2 rounded-full font-semibold transition ${whiteButtonFails ? 'hover:opacity-90' : 'bg-[#ffd814] text-slate-900 hover:bg-[#f7ca00]'}`;
      const buttonStyle = whiteButtonFails ? { backgroundColor: DARK_BUTTON, color: readableTextOn(DARK_BUTTON) } : undefined;
      return (
        <div
          className={`${paddingClass(layout, 'px-6 py-12 md:px-12 md:py-16')} ${cornersClass(layout, 'rounded-md')} my-2 shadow-sm transition-colors ${align === 'left' ? 'text-left' : 'text-center'}`}
          style={{ backgroundColor: heroBackground, color: readableTextOn(heroBackground), backgroundImage: `linear-gradient(135deg, rgba(255,255,255,0.08), rgba(0,0,0,0.18))` }}
        >
          {title && <h1 className="text-3xl font-bold break-words md:text-4xl">{title}</h1>}
          {subtitle && <p className="mt-2 text-lg break-words">{subtitle}</p>}
          {resolved &&
            (!interactive ? (
              <span className={buttonClass} style={buttonStyle}>{buttonLabel}</span>
            ) : resolved.external ? (
              <a href={resolved.href} target="_blank" rel="noopener noreferrer" className={buttonClass} style={buttonStyle}>
                {buttonLabel}
              </a>
            ) : (
              <Link href={resolved.href} className={buttonClass} style={buttonStyle}>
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
          columns={component.props.columns}
          layout={layout}
        />
      );
    case 'TEXT_BLOCK':
      return (
        <div
          className={`${paddingClass(layout, 'p-6')} border text-left ${cornersClass(layout, 'rounded-md')} my-2 shadow-sm`}
          style={{
            backgroundColor: background ?? theme.backgroundColor,
            color: background ? readableTextOn(background) : theme.textColor,
            borderColor: theme.primaryColor,
          }}
        >
          {component.props.heading && <h2 className="text-xl font-bold mb-2 break-words">{component.props.heading}</h2>}
          <p className={`whitespace-pre-wrap break-words ${component.props.heading ? '' : 'italic'}`}>{component.props.content}</p>
        </div>
      );
    case 'CONTACT_FORM':
      return <ContactFormBlock publicKey={publicKey} heading={component.props.heading} intro={component.props.intro} layout={layout} />;
    default:
      return <div className="p-4 bg-red-100 text-red-500 rounded-lg my-4">Unknown Component</div>;
  }
};
