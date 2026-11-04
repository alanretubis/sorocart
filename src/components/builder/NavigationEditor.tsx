'use client';

import React, { useId } from 'react';
import { NavLink, StoreNavigation, StorePage } from '@/types/store';
import { HOME_PAGE_ID, MAX_LABEL, MAX_LINKS } from '@/lib/storeContent';
import { LinkPicker } from '@/components/builder/LinkPicker';

interface Props {
  navigation: StoreNavigation | null;
  pages: StorePage[];
  onChange: (navigation: StoreNavigation | null) => void;
}

const fieldClass = 'w-full p-2 text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg';
const labelClass = 'text-xs font-medium text-slate-500 block mb-1';
const smallButton =
  'px-2 py-1 text-xs rounded border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent';

const STYLES: { value: 'none' | StoreNavigation['style']; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'navbar', label: 'Navbar' },
  { value: 'sidebar', label: 'Sidebar' },
];

const targetName = (target: NavLink['target'], pages: StorePage[]): string => {
  if (target.kind !== 'page' || target.pageId === HOME_PAGE_ID) return 'Home';
  const page = pages.find((p) => p.id === target.pageId);
  return page ? page.title || page.slug : 'Home';
};

export const NavigationEditor = ({ navigation, pages, onChange }: Props) => {
  const uid = useId();
  const current = navigation ? navigation.style : 'none';
  const atLimit = navigation !== null && navigation.links.length >= MAX_LINKS;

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
  const addLink = () => {
    if (!navigation || atLimit) return;
    setLinks([...navigation.links, { id: crypto.randomUUID(), label: '', target: { kind: 'page', pageId: HOME_PAGE_ID } }]);
  };

  return (
    <div className="p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit">
      <h3 className="font-bold text-slate-800 mb-1">Navigation</h3>
      <p className="text-xs text-slate-500 mb-4">Navigation appears in Preview and on the live store.</p>
      <div role="radiogroup" aria-label="Navigation style" className="flex gap-2 mb-4">
        {STYLES.map((s) => (
          <label
            key={s.value}
            className={`flex-1 text-center px-2 py-1.5 text-sm rounded-lg border cursor-pointer transition focus-within:ring-2 focus-within:ring-blue-400 ${
              current === s.value ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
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
      {navigation && (
        <div className="flex flex-col gap-4">
          <div>
            <label htmlFor={`${uid}-brand`} className={labelClass}>Brand</label>
            <input
              id={`${uid}-brand`}
              type="text"
              value={navigation.brand}
              maxLength={MAX_LABEL}
              onChange={(e) => onChange({ ...navigation, brand: e.target.value })}
              className={fieldClass}
            />
          </div>
          <ul className="flex flex-col gap-3">
            {navigation.links.map((l, i) => {
              const name = l.label.trim() || `link ${i + 1}`;
              return (
                <li key={l.id} className="flex flex-col gap-2 p-3 border border-slate-200 rounded-lg">
                  <div>
                    <label htmlFor={`${uid}-${l.id}-label`} className={labelClass}>{`Label for link ${i + 1}`}</label>
                    <input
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
                    <button type="button" className={smallButton} disabled={i === 0} aria-label={`Move ${name} up`} onClick={() => move(i, -1)}>
                      Move up
                    </button>
                    <button
                      type="button"
                      className={smallButton}
                      disabled={i === navigation.links.length - 1}
                      aria-label={`Move ${name} down`}
                      onClick={() => move(i, 1)}
                    >
                      Move down
                    </button>
                    <button
                      type="button"
                      className={`${smallButton} ml-auto text-red-600`}
                      aria-label={`Remove ${name}`}
                      onClick={() => setLinks(navigation.links.filter((x) => x.id !== l.id))}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={addLink}
            disabled={atLimit}
            className="px-3 py-1.5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition disabled:opacity-60"
          >
            Add link
          </button>
          {atLimit && <p className="text-xs text-slate-500">You can add up to {MAX_LINKS} links.</p>}
        </div>
      )}
    </div>
  );
};
