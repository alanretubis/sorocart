'use client';

import React from 'react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { StoreComponent } from '@/types/store';
import { ComponentRenderer } from './ComponentRenderer';
import { useStoreLayout } from '@/hooks/useStoreLayout';

interface SortableItemProps {
  id: string;
  component: StoreComponent;
  theme: any;
}

const SortableItem = ({ id, component, theme }: SortableItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing transition-transform duration-200 hover:scale-105">
      <div style={{ fontFamily: theme.fontFamily }}>
         <ComponentRenderer component={component} theme={theme} />
      </div>
    </div>
  );
};

export const Canvas = ({ publicKey }: { publicKey: string }) => {
  const { components, setComponents, theme, setTheme, saveStore, isLoading } = useStoreLayout(publicKey);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    if (active.id !== over.id) {
      const newComponents = [...components];
      const oldIndex = components.findIndex((i) => i.id === active.id);
      const newIndex = components.findIndex((i) => i.id === over.id);
      
      const updated = arrayMove(newComponents, oldIndex, newIndex);
      setComponents(updated);
      saveStore(updated, theme);
    }
  };

  if (isLoading) return <div className="text-center p-10 text-slate-500">Loading your store layout...</div>;

  return (
    <div 
      className="w-full max-w-4xl mx-auto p-8 shadow-xl rounded-xl border border-slate-200 transition-colors duration-300"
      style={{ backgroundColor: theme.backgroundColor, color: theme.textColor }}
    >
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold" style={{ color: theme.textColor }}>Store Preview</h2>
        <span className="text-xs text-green-600 font-medium bg-green-50 px-2 py-1 rounded border border-green-100">Auto-saving to Cloud</span>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={components} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-4">
            {components.map((comp) => (
              <SortableItem key={comp.id} id={comp.id} component={comp} theme={theme} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
};
