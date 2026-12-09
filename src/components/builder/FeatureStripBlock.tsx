import React from 'react';
import { Gift, Headset, Leaf, RotateCcw, ShieldCheck, Star, Tag, Truck, type LucideIcon } from 'lucide-react';
import { BlockLayout, FeatureIcon, FeatureStripProps, StoreTheme } from '@/types/store';
import { backgroundOf, readableTextOn } from '@/lib/blockLayout';
import { BlockShell, EmptyHint } from './BlockShell';

interface FeatureStripBlockProps extends FeatureStripProps {
  layout: BlockLayout;
  theme: StoreTheme;
  interactive: boolean;
}

export const FEATURE_ICON_COMPONENTS: Record<FeatureIcon, LucideIcon> = {
  truck: Truck,
  'rotate-ccw': RotateCcw,
  'shield-check': ShieldCheck,
  headset: Headset,
  gift: Gift,
  leaf: Leaf,
  star: Star,
  tag: Tag,
};

export const FeatureStripBlock = ({ items, layout, theme, interactive }: FeatureStripBlockProps) => {
  const usable = items.filter((i) => i.title.trim() !== '' || i.text.trim() !== '');
  if (usable.length === 0) return interactive ? null : <EmptyHint layout={layout} theme={theme}>Feature strip: add features in the settings</EmptyHint>;
  const background = backgroundOf(layout);
  const iconColor = background ? readableTextOn(background) : theme.primaryColor;
  return (
    <BlockShell layout={layout} theme={theme}>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 list-none m-0 p-0">
        {usable.map((item) => {
          const Icon = FEATURE_ICON_COMPONENTS[item.icon];
          return (
            <li key={item.id} className="flex items-start gap-3 min-w-0">
              <Icon aria-hidden="true" className="h-6 w-6 shrink-0" style={{ color: iconColor }} />
              <div className="min-w-0">
                {item.title.trim() !== '' && <h3 className="font-semibold break-words">{item.title}</h3>}
                {item.text.trim() !== '' && <p className="text-sm whitespace-pre-wrap break-words">{item.text}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </BlockShell>
  );
};
