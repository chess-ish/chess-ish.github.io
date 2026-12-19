import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Not part of jsdom. The tests behave like a browser without any preference.
window.matchMedia ??= ((query: string) => ({ matches: false, media: query })) as typeof window.matchMedia;

afterEach(() => {
  cleanup();
  localStorage.clear();
});
