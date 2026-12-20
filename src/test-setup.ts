import '@testing-library/jest-dom/vitest';

// jsdom does not implement pointer capture APIs used by drag-based components.
// Guard for Node-environment test files that share this setup file.
if (typeof Element !== 'undefined') {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
}

// jsdom does not implement AnimationEvent. Without it, React listens for the
// prefixed event name and `fireEvent.animationEnd` does not reach React handlers.
if (typeof window !== 'undefined' && !('AnimationEvent' in window)) {
  Object.defineProperty(window, 'AnimationEvent', {
    configurable: true,
    value: class AnimationEvent extends Event {},
  });
}
