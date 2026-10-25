'use client';

import React, { useState } from 'react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { StoreComponent } from '@/types/store';
import { ComponentRenderer } from './ComponentRenderer';

interface SortableItemProps {
  id: string;
  component: StoreComponent;
}

const SortableItem = ({ id, component }: SortableItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing">
      <ComponentRenderer component={component} />
    </div>
  );
};

export const Canvas = () => {
  const [components, setComponents] = useState<StoreComponent[]>([
    { id: '1', type: 'HERO', props: { title: 'Hello SoroCart!' }, position: 0 },
    { id: '2', type: 'PRODUCT_GRID', props: {}, position: 1 },
    { id: '3', type: 'TEXT_BLOCK', props: { content: 'Quality goods, Stellar payments.' }, position: 2 },
  ]);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    if (active.id !== over.id) {
      setComponents((items) => {
        const oldIndex = items.findIndex((i) => i.id === active.id);
        const newIndex = items.findIndex((i) => i.id === over.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto p-8 bg-white shadow-xl rounded-xl border border-slate-200">
      <h2 className="text-2xl font-bold mb-6 text-slate-800">Store Preview</h2>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={components} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-4">
            {components.map((comp) => (
              <SortableItem key={comp.id} id={comp.id} component={comp} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
};
