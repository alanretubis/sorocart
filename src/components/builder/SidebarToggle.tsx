'use client';

import React from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  // The id of the sidebar this button shows and hides.
  controls: string;
}

export const SidebarToggle = ({ collapsed, onToggle, controls }: Props) => {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'}
      aria-expanded={!collapsed}
      aria-controls={controls}
      onClick={onToggle}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
};
