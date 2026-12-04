import { ArrowDown, ArrowUp } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function ReorderActions({ name, canMoveUp, canMoveDown, onMove }: {
  name: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: -1 | 1) => void;
}) {
  const className = 'size-12 aria-disabled:opacity-50 md:size-8';
  return (
    <>
      <Button type="button" variant="outline" size="icon" className={className} aria-label={`Move up ${name}`} aria-disabled={!canMoveUp}
        onClick={() => { if (canMoveUp) onMove(-1); }}><ArrowUp aria-hidden="true" /></Button>
      <Button type="button" variant="outline" size="icon" className={className} aria-label={`Move down ${name}`} aria-disabled={!canMoveDown}
        onClick={() => { if (canMoveDown) onMove(1); }}><ArrowDown aria-hidden="true" /></Button>
    </>
  );
}
