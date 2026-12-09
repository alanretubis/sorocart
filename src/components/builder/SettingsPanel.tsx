'use client';

import React from 'react';
import { Button } from '@/components/ui/button';

interface SettingsPanelProps {
  // The block's unique name, e.g. "hero block".
  name: string;
  onClose: () => void;
  children: React.ReactNode;
}

// The frame around a block's settings when they render in the builder's
// settings pane: a header with the block's name and a Close button. The header
// can take focus (tabIndex -1) so the owner can move it here on selection.
export const SettingsPanel = ({ name, onClose, children }: SettingsPanelProps) => (
  // Capture phase: the settings editor stops key events from bubbling, which
  // must not swallow Escape. An Escape already handled (it closed an open
  // dropdown, which marks the event default-prevented) leaves the panel open.
  <div
    data-settings-panel=""
    className="flex flex-col gap-3"
    onKeyDownCapture={(e) => {
      const insideOpenImagePicker = e.target instanceof Element && e.target.closest('[data-starter-image-picker-open]') !== null;
      if (e.key === 'Escape' && !insideOpenImagePicker && !e.defaultPrevented && !e.nativeEvent.isComposing) {
        e.stopPropagation();
        onClose();
      }
    }}
  >
    <div className="flex items-center justify-between gap-2">
      <h3 data-settings-header="" tabIndex={-1} className="text-sm font-semibold text-slate-800 dark:text-slate-800 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
        {name.charAt(0).toUpperCase() + name.slice(1)} settings
      </h3>
      <Button type="button" variant="outline" size="sm" onClick={onClose}>
        Close
      </Button>
    </div>
    {children}
  </div>
);
