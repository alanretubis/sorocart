'use client';

import React from 'react';
import { PaneToggle } from '@/components/builder/PaneToggle';

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  // The id of the sidebar this button shows and hides.
  controls: string;
}

// The left pane's toggle: "Hide sidebar" / "Show sidebar" at every width.
export const SidebarToggle = ({ collapsed, onToggle, controls }: Props) => (
  <PaneToggle collapsed={collapsed} onToggle={onToggle} controls={controls} label="sidebar" side="left" />
);
