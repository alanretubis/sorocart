'use client';

import React, { useId } from 'react';
import { NavLink, StoreNavigation, StorePage } from '@/types/store';
import { HOME_PAGE_ID, LISTING_SLUG, MAX_LABEL, MAX_LINKS } from '@/lib/storeContent';
import { LinkPicker } from '@/components/builder/LinkPicker';
import { SortableList } from '@/components/builder/SortableList';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Props {
  navigation: StoreNavigation | null;
  pages: StorePage[];
  onChange: (navigation: StoreNavigation | null) => void;
}

const fieldClass = 'bg-slate-50 text-slate-800';
const labelClass = 'text-xs font-medium text-slate-500 block mb-1';

const STYLES: { value: 'none' | StoreNavigation['style']; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'navbar', label: 'Navbar' },
  { value: 'sidebar', label: 'Sidebar' },
  { value: 'header', label: 'Header with search' },
];

const targetName = (target: NavLink['target'], pages: StorePage[]): string => {
  if (target.kind === 'url') return target.href;
  if (target.pageId === HOME_PAGE_ID) return 'Home';
  const page = pages.find((p) => p.id === target.pageId);
  return page ? page.title || page.slug : 'Home';
};

export const NavigationEditor = ({ navigation, pages, onChange }: Props) => {
  const uid = useId();
  const current = navigation ? navigation.style : 'none';
  const atLimit = navigation !== null && navigation.links.length >= MAX_LINKS;
  // A page at the results address wins over the results page, so the header search would open it.
  const takenPage = current === 'header' ? pages.find((p) => p.slug === LISTING_SLUG) : undefined;

  const handleStyle = (value: 'none' | StoreNavigation['style']) => {
    if (value === 'none') onChange(null);
    else onChange(navigation ? { ...navigation, style: value } : { style: value, brand: '', links: [] });
  };

  const setLinks = (links: NavLink[]) => {
    if (navigation) onChange({ ...navigation, links });
  };
  const updateLink = (id: string, patch: Partial<NavLink>) => {
    if (navigation) setLinks(navigation.links.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };
  const move = (index: number, by: -1 | 1) => {
    if (!navigation) return;
    const links = [...navigation.links];
    [links[index], links[index + by]] = [links[index + by], links[index]];
    setLinks(links);
  };
  // Unlabelled links are named by their position, so every control has a name.
  const linkName = (l: NavLink) => l.label.trim() || `link ${(navigation?.links.indexOf(l) ?? 0) + 1}`;
  const addLink = () => {
    if (!navigation || atLimit) return;
    setLinks([...navigation.links, { id: crypto.randomUUID(), label: '', target: { kind: 'page', pageId: HOME_PAGE_ID } }]);
  };

  return (
    <Card className="p-6 h-fit">
      <h3 className="font-bold text-slate-800 mb-1">Navigation</h3>
      <p className="text-xs text-slate-500 mb-4">Navigation appears in Preview and on the live store.</p>
      <div role="radiogroup" aria-label="Navigation style" className="flex flex-wrap gap-2 mb-4">
        {STYLES.map((s) => (
          <label
            key={s.value}
            className={`flex-1 text-center px-2 py-1.5 text-sm rounded-lg border cursor-pointer transition focus-within:ring-2 focus-within:ring-blue-400 ${
              current === s.value ? 'bg-primary text-primary-foreground border-primary' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <input
              type="radio"
              name={`${uid}-style`}
              value={s.value}
              checked={current === s.value}
              onChange={() => handleStyle(s.value)}
              className="sr-only"
            />
            {s.label}
          </label>
        ))}
      </div>
      {takenPage && (
        <p role="note" className="mb-4 text-xs text-amber-700">
          Your page &quot;{takenPage.title || takenPage.slug}&quot; uses the address /{LISTING_SLUG}, so the header search opens that page instead of the search results. To show search results, delete it and add a page with another title.
        </p>
      )}
      {navigation && (
        <div className="flex flex-col gap-4">
          <div>
            <Label htmlFor={`${uid}-brand`} className={labelClass}>Brand</Label>
            <Input
              id={`${uid}-brand`}
              type="text"
              value={navigation.brand}
              maxLength={MAX_LABEL}
              onChange={(e) => onChange({ ...navigation, brand: e.target.value })}
              className={fieldClass}
            />
          </div>
          <SortableList
            items={navigation.links}
            onReorder={setLinks}
            label={linkName}
            className="flex flex-col gap-3"
            itemClassName="flex flex-col gap-2 p-3 border border-slate-200 rounded-lg bg-white"
            renderItem={(l, handle) => {
              const i = navigation.links.indexOf(l);
              const name = linkName(l);
              return (
                <>
                  <div className="flex items-start gap-1">
                    <div className="pt-5">{handle}</div>
                    <div className="flex-1 min-w-0">
                      <Label htmlFor={`${uid}-${l.id}-label`} className={labelClass}>{`Label for link ${i + 1}`}</Label>
                      <Input
                        id={`${uid}-${l.id}-label`}
                        type="text"
                        value={l.label}
                        maxLength={MAX_LABEL}
                        onChange={(e) => updateLink(l.id, { label: e.target.value })}
                        className={fieldClass}
                      />
                      {l.label.trim() === '' && (
                        <p className="mt-1 text-xs text-amber-700">Add a label or this link won&apos;t show.</p>
                      )}
                    </div>
                  </div>
                  <LinkPicker
                    value={l.target}
                    pages={pages}
                    allowNone={false}
                    fallbackName={targetName(l.target, pages)}
                    onChange={(target) => {
                      // A link must always point somewhere; clearing it keeps the previous target.
                      if (target) updateLink(l.id, { target });
                    }}
                  />
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" disabled={i === 0} aria-label={`Move ${name} up`} onClick={() => move(i, -1)}>
                      Move up
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={i === navigation.links.length - 1}
                      aria-label={`Move ${name} down`}
                      onClick={() => move(i, 1)}
                    >
                      Move down
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="ml-auto text-red-600"
                      aria-label={`Remove ${name}`}
                      onClick={() => setLinks(navigation.links.filter((x) => x.id !== l.id))}
                    >
                      Remove
                    </Button>
                  </div>
                </>
              );
            }}
          />
          <Button type="button" onClick={addLink} disabled={atLimit}>
            Add link
          </Button>
          {atLimit && <p className="text-xs text-slate-500">You can add up to {MAX_LINKS} links.</p>}
        </div>
      )}
    </Card>
  );
};
