'use client';

import { useId } from 'react';
import type { StoreTheme } from '@/types/store';
import { MAX_LABEL } from '@/lib/storeContent';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ThemeEditor } from './ThemeEditor';

interface Props {
  theme: StoreTheme;
  legacyBrand?: string;
  onChange: (theme: StoreTheme) => void;
}

export function IdentityEditor({ theme, legacyBrand, onChange }: Props) {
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
      <ThemeEditor theme={theme} onChange={onChange} />
    </div>
  );
}
