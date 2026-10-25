import React from 'react';
import { StoreComponent } from '@/types/store';

interface Props {
  component: StoreComponent;
}

export const ComponentRenderer = ({ component }: Props) => {
  switch (component.type) {
    case 'HERO':
      return <div className="p-10 bg-blue-500 text-white text-center rounded-lg my-4">Hero Banner: {component.props.title || 'Welcome to my Store'}</div>;
    case 'PRODUCT_GRID':
      return <div className="p-10 bg-gray-100 text-gray-800 text-center rounded-lg my-4">Product Grid Component</div>;
    case 'TEXT_BLOCK':
      return <div className="p-10 bg-white border text-center rounded-lg my-4 italic">{component.props.content || 'Custom Text Block'}</div>;
    case 'CONTACT_FORM':
      return <div className="p-10 bg-slate-200 text-center rounded-lg my-4">Contact Form Component</div>;
    default:
      return <div className="p-4 bg-red-100 text-red-500 rounded-lg my-4">Unknown Component</div>;
  }
};
