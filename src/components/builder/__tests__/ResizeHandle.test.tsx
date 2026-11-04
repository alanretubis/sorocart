import { render, screen, fireEvent } from '@testing-library/react';
import { ResizeHandle } from '@/components/builder/ResizeHandle';
import { BlockSpan } from '@/types/store';

// jsdom has no PointerEvent, so fireEvent.pointer* would drop clientX.
beforeAll(() => {
  class PointerEventStub extends MouseEvent {
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
      this.isPrimary = init.isPrimary ?? true;
    }
  }
  Object.defineProperty(window, 'PointerEvent', { value: PointerEventStub, configurable: true });
});

const GRID_WIDTH = 1200;
const GAP = 16;
// One column plus its gap, the distance the pointer travels per column.
const STEP = (GRID_WIDTH + GAP) / 12;

const renderHandle = (span: BlockSpan, onResize = jest.fn()) => {
  const utils = render(
    <div data-block-grid="" style={{ columnGap: `${GAP}px` }}>
      <ResizeHandle span={span} label="hero block" onResize={onResize} />
    </div>,
  );
  const grid = utils.container.querySelector('[data-block-grid]') as HTMLElement;
  grid.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: GRID_WIDTH, bottom: 400, width: GRID_WIDTH, height: 400, toJSON: () => ({}) });
  return { ...utils, onResize, handle: screen.getByRole('slider', { name: 'Resize hero block' }) };
};

describe('ARIA', () => {
  test('is a focusable slider with range, value and a readable value text', () => {
    const { handle } = renderHandle(6);
    expect(handle).toHaveAttribute('tabindex', '0');
    expect(handle).toHaveAttribute('aria-valuemin', '3');
    expect(handle).toHaveAttribute('aria-valuemax', '12');
    expect(handle).toHaveAttribute('aria-valuenow', '6');
    expect(handle).toHaveAttribute('aria-valuetext', '6 of 12 columns');
    expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
  });

  test('is hidden below md, where blocks are always full width, and is touch-resizable', () => {
    const { handle } = renderHandle(6);
    expect(handle).toHaveClass('hidden', 'md:flex', 'touch-none');
  });
});

describe('keyboard', () => {
  test.each<[BlockSpan, string, BlockSpan]>([
    [6, 'ArrowRight', 8],
    [8, 'ArrowRight', 9],
    [9, 'ArrowRight', 12],
    [6, 'ArrowLeft', 4],
    [4, 'ArrowLeft', 3],
    [12, 'ArrowLeft', 9],
    [6, 'ArrowUp', 8],
    [6, 'ArrowDown', 4],
    [6, 'Home', 3],
    [6, 'End', 12],
  ])('from %i, %s gives %i', (span, key, expected) => {
    const { handle, onResize } = renderHandle(span);
    fireEvent.keyDown(handle, { key });
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenCalledWith(expected);
  });

  test.each<[BlockSpan, string]>([
    [12, 'ArrowRight'],
    [12, 'End'],
    [3, 'ArrowLeft'],
    [3, 'Home'],
  ])('at %i, %s does nothing', (span, key) => {
    const { handle, onResize } = renderHandle(span);
    fireEvent.keyDown(handle, { key });
    expect(onResize).not.toHaveBeenCalled();
  });

  test('other keys are ignored and handled keys do not bubble', () => {
    const outer = jest.fn();
    const onResize = jest.fn();
    render(
      <div onKeyDown={outer}>
        <ResizeHandle span={6} label="text block" onResize={onResize} />
      </div>,
    );
    const handle = screen.getByRole('slider', { name: 'Resize text block' });
    fireEvent.keyDown(handle, { key: 'a' });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onResize).toHaveBeenCalledWith(8);
    expect(outer).toHaveBeenCalledTimes(1);
  });
});

describe('pointer', () => {
  test('a drag calls onResize with the nearest span once per distinct span, not on every move', () => {
    const { handle, onResize } = renderHandle(12);
    const start = GRID_WIDTH;
    fireEvent.pointerDown(handle, { clientX: start, pointerId: 1, button: 0 });
    // Each x is the pointer position; the expected span is nearestSpan(12 + dx / STEP).
    for (const x of [1190, 1150, 1100, 900, 880, 860, 700, 600, 590]) fireEvent.pointerMove(handle, { clientX: x, pointerId: 1, buttons: 1 });
    expect(onResize.mock.calls.map((c) => c[0])).toEqual([9, 8, 6]);
    fireEvent.pointerMove(handle, { clientX: start - 8 * STEP, pointerId: 1, buttons: 1 });
    expect(onResize).toHaveBeenLastCalledWith(4);
    fireEvent.pointerMove(handle, { clientX: start + 50, pointerId: 1, buttons: 1 });
    expect(onResize).toHaveBeenLastCalledWith(12);
    expect(onResize).toHaveBeenCalledTimes(5);
    fireEvent.pointerUp(handle, { clientX: start + 50, pointerId: 1 });
    // After release, movement no longer resizes.
    fireEvent.pointerMove(handle, { clientX: 300, pointerId: 1, buttons: 1 });
    expect(onResize).toHaveBeenCalledTimes(5);
  });

  test('shows the current span in a badge only while dragging', () => {
    const { handle } = renderHandle(12);
    expect(screen.queryByText('12/12')).not.toBeInTheDocument();
    fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0 });
    expect(screen.getByText('12/12')).toBeInTheDocument();
    fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1, buttons: 1 });
    expect(screen.getByText('6/12')).toBeInTheDocument();
    fireEvent.pointerUp(handle, { clientX: 600, pointerId: 1 });
    expect(screen.queryByText(/\/12$/)).not.toBeInTheDocument();
  });

  test('captures the pointer and stops pointerdown from reaching a reorder listener', () => {
    const outer = jest.fn();
    const onResize = jest.fn();
    render(
      <div onPointerDown={outer} data-block-grid="">
        <ResizeHandle span={6} label="hero block" onResize={onResize} />
      </div>,
    );
    const handle = screen.getByRole('slider', { name: 'Resize hero block' });
    (handle.parentElement as HTMLElement).getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: GRID_WIDTH, bottom: 400, width: GRID_WIDTH, height: 400, toJSON: () => ({}) });
    const capture = jest.spyOn(handle, 'setPointerCapture');
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 7, button: 0 });
    expect(outer).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledWith(7);
  });

  test('a cancelled pointer ends the drag', () => {
    const { handle, onResize } = renderHandle(12);
    fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0 });
    fireEvent.pointerCancel(handle, { pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1, buttons: 1 });
    expect(onResize).not.toHaveBeenCalled();
  });
});

describe('stuck drags', () => {
  test('losing pointer capture ends the drag and hides the badge', () => {
    const { handle, onResize } = renderHandle(12);
    fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0 });
    expect(screen.getByText('12/12')).toBeInTheDocument();
    fireEvent(handle, new window.PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true }));
    expect(screen.queryByText(/\/12$/)).not.toBeInTheDocument();
    fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1, buttons: 1 });
    expect(onResize).not.toHaveBeenCalled();
  });

  test('a mouse move with no button pressed ends the drag without resizing', () => {
    const { handle, onResize } = renderHandle(12);
    fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0 });
    fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1, buttons: 0, pointerType: 'mouse' });
    expect(onResize).not.toHaveBeenCalled();
    expect(screen.queryByText(/\/12$/)).not.toBeInTheDocument();
    fireEvent.pointerMove(handle, { clientX: 500, pointerId: 1, buttons: 1, pointerType: 'mouse' });
    expect(onResize).not.toHaveBeenCalled();
  });

  test('a second, non-primary pointer does not restart the drag', () => {
    const { handle, onResize } = renderHandle(12);
    fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0, pointerType: 'touch' });
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 2, button: 0, pointerType: 'touch', isPrimary: false });
    // The second touch is ignored, so its moves do nothing and the first drag continues from x=1200.
    fireEvent.pointerMove(handle, { clientX: 0, pointerId: 2, buttons: 1, pointerType: 'touch' });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1, buttons: 1, pointerType: 'touch' });
    expect(onResize.mock.calls.map((c) => c[0])).toEqual([6]);
  });

  test('a second pointerdown during a drag is ignored', () => {
    const { handle, onResize } = renderHandle(12);
    fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0 });
    fireEvent.pointerDown(handle, { clientX: 300, pointerId: 3, button: 0 });
    fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1, buttons: 1 });
    expect(onResize.mock.calls.map((c) => c[0])).toEqual([6]);
  });
});
