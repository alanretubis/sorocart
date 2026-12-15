'use client';

import { useId } from 'react';
import type { StoreTheme } from '@/types/store';
import { MAX_LABEL } from '@/lib/storeContent';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ThemeEditor } from './ThemeEditor';
import { StoreAddressField } from './StoreAddressField';
import type { StoreSummary } from '@/hooks/useSelectedStore';

interface Props {
  // The account the store belongs to.
  accountId: string;
  theme: StoreTheme;
  legacyBrand?: string;
  onChange: (theme: StoreTheme) => void;
  // The store's address field: shown when `store` is given (null: a store not saved yet).
  store?: StoreSummary | null;
  onHandleRenamed?: (handle: string) => void;
}

export function IdentityEditor({ accountId, theme, legacyBrand, onChange, store, onHandleRenamed }: Props) {
  const nameId = useId();

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <Label htmlFor={nameId}>Store name</Label>
        <Input
          id={nameId}
          value={theme.brandName ?? legacyBrand ?? ''}
          maxLength={MAX_LABEL}
          onChange={(event) => onChange({ ...theme, brandName: event.target.value })}
          className="mt-2"
        />
      </Card>
      {store !== undefined && <StoreAddressField accountId={accountId} store={store} onRenamed={(handle) => onHandleRenamed?.(handle)} />}
      <ThemeEditor theme={theme} onChange={onChange} />
    </div>
  );
}
