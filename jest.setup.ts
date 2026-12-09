import '@testing-library/jest-dom';

// Radix primitives rely on browser APIs that jsdom does not implement.
// Node-environment API tests have no DOM, so only patch when one exists.
if (typeof window !== 'undefined') {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  window.ResizeObserver = window.ResizeObserver ?? ResizeObserverStub

  Element.prototype.hasPointerCapture = function hasPointerCapture(): boolean {
    return false
  }
  Element.prototype.setPointerCapture = function setPointerCapture(): void {}
  Element.prototype.releasePointerCapture = function releasePointerCapture(): void {}
  Element.prototype.scrollIntoView = function scrollIntoView(): void {}
}
