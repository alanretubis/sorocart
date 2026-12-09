'use client';

import React from 'react';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  // The id of the pane this button shows and hides.
  controls: string;
  // The pane's name as read aloud: "Hide <label>" / "Show <label>".
  label: string;
  // Which edge the pane sits on, for the icon only.
  side?: 'left' | 'right';
}

export const PaneToggle = React.forwardRef<HTMLButtonElement, Props>(({ collapsed, onToggle, controls, label, side = 'left' }, ref) => {
  const Icon = side === 'left'
    ? (collapsed ? PanelLeftOpen : PanelLeftClose)
    : (collapsed ? PanelRightOpen : PanelRightClose);
  return (
    <Button
      ref={ref}
      type="button"
      variant="outline"
      size="icon"
      aria-label={collapsed ? `Show ${label}` : `Hide ${label}`}
      aria-expanded={!collapsed}
      aria-controls={controls}
      onClick={onToggle}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
});
PaneToggle.displayName = 'PaneToggle';
