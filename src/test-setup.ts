import '@testing-library/jest-dom/vitest';

// jsdom does not implement pointer capture APIs used by drag-based components.
// Guard for Node-environment test files that share this setup file.
if (typeof Element !== 'undefined') {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
