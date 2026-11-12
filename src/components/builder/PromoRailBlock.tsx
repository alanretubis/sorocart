'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BlockLayout, PromoCard, PromoRailProps, StorePage, StoreTheme } from '@/types/store';
import { readableTextOn } from '@/lib/blockLayout';
import { resolveLink, safeImageSrc } from '@/lib/storeContent';
import { BlockShell, EmptyHint } from './BlockShell';
import { ScrollRow } from './ScrollRow';

interface PromoRailBlockProps extends PromoRailProps {
  layout: BlockLayout;
  theme: StoreTheme;
  pages: StorePage[];
  basePath: string;
  interactive: boolean;
}

// What a card with no colour of its own gets: light enough for dark text.
const DEFAULT_CARD_BACKGROUND = '#f1f5f9';

// Card headings sit under the rail heading (h3), or are the block's top headings (h2) when it has none.
const CARD_CLASS = 'flex aspect-[2/3] w-64 shrink-0 snap-start flex-col gap-2 overflow-hidden rounded-lg p-4 text-left';
// The ring is inset and explicitly currentColor (the base styles would otherwise tint it): that is the card's text colour, readable on the card's own background, and an outward ring would sit on the page (and be clipped by the scrolling track).
const LINK_CLASS = 'no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-current focus-visible:outline-offset-[-4px]';

interface UsableCard {
  card: PromoCard;
  src: string | null;
  link: { href: string; external: boolean } | null;
}

// The whole card is one link, named by its own text (the heading comes first); a shorter name would not
// contain the visible words, which assistive technology users who speak the link's text need.
// The picture is decorative, so a failure leaves nothing behind but the card's own colour.
const CardImage = ({ src }: { src: string }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (failed) return <div className="min-h-0 flex-1" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="min-h-0 w-full flex-1 rounded-md object-cover" />;
};

const CardBody = ({ card, src, level }: { card: PromoCard; src: string | null; level: 2 | 3 }) => {
  const Heading = level === 2 ? 'h2' : 'h3';
  const heading = card.heading.trim();
  const subline = card.subline.trim();
  const finePrint = card.finePrint.trim();
  return (
    <>
      {heading && <Heading className="text-xl font-bold leading-tight break-words">{heading}</Heading>}
      {subline && <p className="text-sm break-words">{subline}</p>}
      {src ? <CardImage src={src} /> : <div className="min-h-0 flex-1" />}
      {finePrint && <p className="text-xs break-words">{finePrint}</p>}
    </>
  );
};

const PromoCardView = ({ item, interactive, level }: { item: UsableCard; interactive: boolean; level: 2 | 3 }) => {
  const { card, src, link } = item;
  const background = card.background ?? DEFAULT_CARD_BACKGROUND;
  const style = { backgroundColor: background, color: readableTextOn(background) };
  const body = <CardBody card={card} src={src} level={level} />;
  if (interactive && link) {
    return link.external ? (
      <a data-row-card="" href={link.href} target="_blank" rel="noopener noreferrer" className={`${CARD_CLASS} ${LINK_CLASS}`} style={style}>
        {body}
      </a>
    ) : (
      <Link data-row-card="" href={link.href} className={`${CARD_CLASS} ${LINK_CLASS}`} style={style}>
        {body}
      </Link>
    );
  }
  return (
    <div data-row-card="" className={CARD_CLASS} style={style}>
      {body}
    </div>
  );
};

export const PromoRailBlock = ({ heading, cards, layout, theme, pages, basePath, interactive }: PromoRailBlockProps) => {
  // A card with no heading, no usable image and no subline has nothing to show and is skipped.
  const usable = cards.flatMap((card): UsableCard[] => {
    const src = safeImageSrc(card.imageUrl);
    if (!card.heading.trim() && !card.subline.trim() && !src) return [];
    return [{ card, src, link: card.link ? resolveLink(card.link, pages, basePath) : null }];
  });
  if (usable.length === 0) return interactive ? null : <EmptyHint layout={layout} theme={theme}>Promo rail: add cards in the settings</EmptyHint>;
  const title = heading.trim();
  return (
    <BlockShell layout={layout} theme={theme} heading={title || undefined}>
      <ScrollRow label={title || 'Promotions'}>
        {usable.map((item) => (
          <PromoCardView key={item.card.id} item={item} interactive={interactive} level={title ? 3 : 2} />
        ))}
      </ScrollRow>
    </BlockShell>
  );
};
