'use client';

import React from 'react';
import Link from 'next/link';
import { BlockLayout, ButtonAlign, ButtonProps, ButtonSize, ButtonStyle, StorePage, StoreTheme } from '@/types/store';
import { backgroundOf, paddingClass, readableTextOn } from '@/lib/blockLayout';
import { resolveLink } from '@/lib/storeContent';

interface ButtonBlockProps extends ButtonProps {
  layout: BlockLayout;
  theme: StoreTheme;
  pages: StorePage[];
  basePath: string;
  interactive: boolean;
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'px-4 py-1.5 text-sm',
  md: 'px-6 py-2 text-base',
  lg: 'px-8 py-3 text-lg',
};
const ALIGN_CLASSES: Record<ButtonAlign, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};
const STYLE_CLASSES: Record<ButtonStyle, string> = {
  solid: 'border-2 border-transparent hover:opacity-90',
  outline: 'border-2 bg-transparent hover:opacity-80',
};

export const ButtonBlock = ({ label, link, style, size, align, layout, theme, pages, basePath, interactive }: ButtonBlockProps) => {
  const text = label.trim();
  const resolved = text && link ? resolveLink(link, pages, basePath) : null;
  // On the storefront an unusable button renders nothing; on the canvas a placeholder keeps it selectable.
  if (!resolved && interactive) return null;

  const background = backgroundOf(layout);
  // The button follows the theme's primary colour, or the text colour of a coloured block.
  const accent = background ? readableTextOn(background) : theme.primaryColor;
  const onAccent = readableTextOn(accent);
  // The outline label uses the page's text colour (the primary colour is too faint on some themes); the border keeps the accent.
  const outlineLabel = background ? accent : theme.textColor;
  const buttonStyle = style === 'solid' ? { backgroundColor: accent, color: onAccent } : { borderColor: accent, color: outlineLabel };
  const buttonClass = `inline-block rounded-full font-semibold transition break-words max-w-full ${SIZE_CLASSES[size]} ${STYLE_CLASSES[style]}`;

  return (
    <div
      className={`${paddingClass(layout, 'py-2')} my-2 ${ALIGN_CLASSES[align]}`}
      style={background ? { backgroundColor: background } : undefined}
    >
      {!resolved ? (
        <span className={`${buttonClass} border-dashed opacity-60`} style={buttonStyle}>
          {text || 'Button: add a label and a link'}
        </span>
      ) : !interactive ? (
        <span className={buttonClass} style={buttonStyle}>{text}</span>
      ) : resolved.external ? (
        <a href={resolved.href} target="_blank" rel="noopener noreferrer" className={buttonClass} style={buttonStyle}>
          {text}
        </a>
      ) : (
        <Link href={resolved.href} className={buttonClass} style={buttonStyle}>
          {text}
        </Link>
      )}
    </div>
  );
};
