'use client';

import React from 'react';
import { FooterColumn, FooterLink, StoreComponent, StorePage } from '@/types/store';
import { HOME_PAGE_ID, MAX_FOOTER_COLUMNS, MAX_FOOTER_LINKS, MAX_LABEL, MAX_SUBTITLE, linkTargetName } from '@/lib/storeContent';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { LinkPicker } from '../LinkPicker';
import { TextField } from './fields';
import { ItemListEditor } from './ItemListEditor';

interface Props {
  component: Extract<StoreComponent, { type: 'FOOTER' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const FooterSettings = ({ component, pages, onChange }: Props) => {
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  return (
    <>
      <TextField id={`${component.id}-copyright`} label="Copyright" value={props.copyright} max={MAX_SUBTITLE} onChange={(copyright) => set({ copyright })} />
      <div className="flex items-center gap-2">
        <Switch id={`${component.id}-backToTop`} checked={props.backToTop} onCheckedChange={(backToTop) => set({ backToTop })} />
        <Label htmlFor={`${component.id}-backToTop`} className="text-sm text-slate-700">Show a Back to top button</Label>
      </div>
      <ItemListEditor<FooterColumn>
        label="Columns"
        items={props.columns}
        max={MAX_FOOTER_COLUMNS}
        addLabel="Add column"
        createItem={() => ({ id: crypto.randomUUID(), heading: '', links: [] })}
        itemName={(_column, index) => `column ${index + 1}`}
        onChange={(columns) => set({ columns })}
        renderItem={(column, updateColumn, columnIndex) => (
          <>
            <TextField id={`${column.id}-heading`} label="Column heading" value={column.heading} max={MAX_LABEL} onChange={(heading) => updateColumn({ heading })} />
            <ItemListEditor<FooterLink>
              label="Links"
              items={column.links}
              max={MAX_FOOTER_LINKS}
              addLabel={`Add link to column ${columnIndex + 1}`}
              createItem={() => ({ id: crypto.randomUUID(), label: '', target: { kind: 'page', pageId: HOME_PAGE_ID } })}
              itemName={(_link, index) => `column ${columnIndex + 1} link ${index + 1}`}
              onChange={(links) => updateColumn({ links })}
              renderItem={(link, updateLink) => (
                <>
                  <TextField id={`${link.id}-label`} label="Link label" value={link.label} max={MAX_LABEL} onChange={(label) => updateLink({ label })} />
                  <LinkPicker
                    value={link.target}
                    pages={pages}
                    allowNone={false}
                    fallbackName={linkTargetName(link.target, pages)}
                    onChange={(target) => target && updateLink({ target })}
                  />
                </>
              )}
            />
          </>
        )}
      />
    </>
  );
};
