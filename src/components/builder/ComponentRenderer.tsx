import React from 'react';
import { StoreComponent, StoreTheme } from '@/types/store';

interface Props {
  component: StoreComponent;
  theme: StoreTheme;
  publicKey: string;
}

export const ComponentRenderer = ({ component, theme, publicKey }: Props) => {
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
      return (
        <div className="p-10 bg-slate-100 text-center rounded-lg my-4 border border-slate-200" style={{ color: theme.textColor }}>
          <p className="font-semibold">Product Grid Component</p>
          <p className="text-sm opacity-70">Configure your items in the product manager</p>
        </div>
      );
    case 'TEXT_BLOCK':
      return (
        <div className="p-10 bg-white border text-center rounded-lg my-4 italic shadow-sm" style={{ color: theme.textColor, borderColor: theme.primaryColor }}>
          {component.props.content || 'Custom Text Block'}
        </div>
      );
    case 'CONTACT_FORM':
      return (
        <div className="p-10 bg-slate-200 text-center rounded-lg my-4" style={{ color: theme.textColor }}>
          <p className="font-semibold">Contact Form Component</p>
        </div>
      );
    default:
      return <div className="p-4 bg-red-100 text-red-500 rounded-lg my-4">Unknown Component</div>;
  }
};
