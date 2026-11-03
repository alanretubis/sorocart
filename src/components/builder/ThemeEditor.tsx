'use client';

import React from 'react';
import { StoreTheme } from '@/types/store';
import { THEME_PRESETS } from '@/lib/themePresets';

interface Props {
  theme: StoreTheme;
  setTheme: (theme: StoreTheme) => void;
  saveTheme: (theme: StoreTheme) => void;
}

export const ThemeEditor = ({ theme, setTheme, saveTheme }: Props) => {
  const updateTheme = (key: keyof StoreTheme, value: any) => {
    const newTheme = { ...theme, [key]: value };
    setTheme(newTheme);
    saveTheme(newTheme);
  };

  return (
    <div className="p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Store Theme</h3>
      
      <div className="flex flex-col gap-4">
        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Presets</label>
          <div className="grid grid-cols-2 gap-2">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  setTheme(preset.theme);
                  saveTheme(preset.theme);
                }}
                className="flex items-center gap-2 p-2 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition"
              >
                <span
                  className="inline-block w-4 h-4 rounded-sm border border-slate-300"
                  style={{ backgroundColor: preset.theme.primaryColor }}
                />
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Primary Color</label>
          <input 
            type="color" 
            value={theme.primaryColor} 
            onChange={(e) => updateTheme('primaryColor', e.target.value)}
            className="w-full h-10 p-1 rounded border border-slate-200 cursor-pointer"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Background</label>
          <input 
            type="color" 
            value={theme.backgroundColor} 
            onChange={(e) => updateTheme('backgroundColor', e.target.value)}
            className="w-full h-10 p-1 rounded border border-slate-200 cursor-pointer"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Text Color</label>
          <input 
            type="color" 
            value={theme.textColor} 
            onChange={(e) => updateTheme('textColor', e.target.value)}
            className="w-full h-10 p-1 rounded border border-slate-200 cursor-pointer"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Typography</label>
          <select 
            value={theme.fontFamily} 
            onChange={(e) => updateTheme('fontFamily', e.target.value)}
            className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          >
            <option value="Inter">Inter</option>
            <option value="Roboto">Roboto</option>
            <option value="Open Sans">Open Sans</option>
            <option value="Montserrat">Montserrat</option>
          </select>
          <button
            onClick={() => saveTheme(theme)}
            className="mt-4 w-full py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
          >Save Theme</button>
        </div>
      </div>
    </div>
  );
};
