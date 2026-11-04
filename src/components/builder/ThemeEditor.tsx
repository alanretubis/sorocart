'use client';

import React from 'react';
import { StoreTheme } from '@/types/store';
import { THEME_PRESETS } from '@/lib/themePresets';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const labelClass = 'text-xs font-medium text-slate-500 block mb-1';
const FONTS: StoreTheme['fontFamily'][] = ['Inter', 'Roboto', 'Open Sans', 'Montserrat'];

const COLORS: { key: 'primaryColor' | 'backgroundColor' | 'textColor'; label: string }[] = [
  { key: 'primaryColor', label: 'Primary Color' },
  { key: 'backgroundColor', label: 'Background' },
  { key: 'textColor', label: 'Text Color' },
];

interface Props {
  theme: StoreTheme;
  onChange: (theme: StoreTheme) => void;
}

export const ThemeEditor = ({ theme, onChange }: Props) => {
  const updateTheme = <K extends keyof StoreTheme>(key: K, value: StoreTheme[K]) => {
    onChange({ ...theme, [key]: value });
  };

  return (
    <div className="p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Store Theme</h3>
      
      <div className="flex flex-col gap-4">
        <div>
          <Label className={labelClass}>Presets</Label>
          <div className="grid grid-cols-2 gap-2">
            {THEME_PRESETS.map((preset) => (
              <Button
                key={preset.name}
                type="button"
                variant="outline"
                onClick={() => onChange(preset.theme)}
                className="justify-start text-slate-700 bg-slate-50"
              >
                <span
                  className="inline-block w-4 h-4 rounded-sm border border-slate-300"
                  style={{ backgroundColor: preset.theme.primaryColor }}
                />
                {preset.name}
              </Button>
            ))}
          </div>
        </div>

        {COLORS.map(({ key, label }) => (
          <div key={key}>
            <Label htmlFor={`theme-${key}`} className={labelClass}>{label}</Label>
            <Input
              id={`theme-${key}`}
              type="color"
              value={theme[key]}
              onChange={(e) => updateTheme(key, e.target.value)}
              className="h-10 p-1 cursor-pointer"
            />
          </div>
        ))}

        <div>
          <Label htmlFor="theme-fontFamily" className={labelClass}>Typography</Label>
          <Select value={theme.fontFamily} onValueChange={(value) => updateTheme('fontFamily', value as StoreTheme['fontFamily'])}>
            <SelectTrigger id="theme-fontFamily" className="bg-slate-50 text-slate-800">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FONTS.map((font) => (
                <SelectItem key={font} value={font}>{font}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" onClick={() => onChange(theme)} className="mt-4 w-full bg-blue-600 hover:bg-blue-700">
            Save Theme
          </Button>
        </div>
      </div>
    </div>
  );
};
