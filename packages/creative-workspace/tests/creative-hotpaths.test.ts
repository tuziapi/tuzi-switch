import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useEcommerceSidebar } from '../src/useEcommerceSidebar';
import { drawPhoto } from '../src/id-photo/image';
import { DEFAULT_RECIPE, DEFAULT_CROP } from '../src/id-photo/catalog';
import { workspaceStorageService as storage } from '../upstream/packages/drawnix/src/services/workspace-storage-service';
import type { Board } from '../upstream/packages/drawnix/src/types/workspace.types';

const baseline = process.env.CREATIVE_PERF_BASELINE === '1';
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it('coalesces a burst of 120 sidebar events, retaining the final width', () => {
  let renders = 0;
  const callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { callbacks.set(++serial, cb); return serial; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { callbacks.delete(id); });
  function Workbench() { renders++; const sidebar = useEcommerceSidebar(); return React.createElement('section', { ref: sidebar.rootRef }, React.createElement('div', sidebar.separatorProps)); }
  render(React.createElement(Workbench));
  const handle = screen.getByRole('separator');
  Object.assign(handle, { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn() });
  const pointer = (type: string, x: number) => { const event = new MouseEvent(type, { bubbles: true, clientX: x, button: 0 }); Object.defineProperty(event, 'pointerId', { value: 1 }); fireEvent(handle, event); };
  pointer('pointerdown', 352);
  const before = renders;
  for (let i = 1; i <= 120; i++) pointer('pointermove', 352 + i);
  act(() => { for (const cb of callbacks.values()) cb(16); callbacks.clear(); });
  expect(handle.getAttribute('aria-valuenow')).toBe('472');
  console.log('PERF sidebar workbench renders / 120 events:', renders - before);
  if (!baseline) expect(renders - before).toBe(1);
  pointer('pointermove', 500);
  pointer('pointerup', 500); // Final update must not wait for another animation frame.
  expect(handle.getAttribute('aria-valuenow')).toBe('500');
  pointer('pointerdown', 500); pointer('pointermove', 550);
  fireEvent.keyDown(handle, { key: 'Escape' });
  act(() => { for (const cb of callbacks.values()) cb(32); });
  expect(handle.getAttribute('aria-valuenow')).toBe('500');
});

it('reuses photo backing buffers through 120 crop frames and resizes for export', () => {
  const context = { fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), drawImage: vi.fn() };
  const canvas = document.createElement('canvas');
  vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const widths = vi.spyOn(canvas, 'width', 'set');
  const heights = vi.spyOn(canvas, 'height', 'set');
  const bitmap = { width: 4000, height: 6000 } as ImageBitmap;
  const recipe = { ...DEFAULT_RECIPE, unit: 'px' as const, width: 2400, height: 3200 };
  for (let i = 0; i < 120; i++) drawPhoto(canvas, bitmap, recipe, { ...DEFAULT_CROP, zoom: 1 + i / 120 }, 1000);
  console.log('PERF photo backing-buffer resets / 120 frames:', widths.mock.calls.length + heights.mock.calls.length);
  if (!baseline) expect(widths.mock.calls.length + heights.mock.calls.length).toBe(2);
  expect(context.drawImage).toHaveBeenCalledTimes(120);
  expect(context.fillRect).toHaveBeenLastCalledWith(0, 0, 750, 1000);
  drawPhoto(canvas, bitmap, recipe);
  expect([canvas.width, canvas.height]).toEqual([2400, 3200]);
  expect(context.save.mock.calls.length).toBe(context.restore.mock.calls.length);
});

const board = (version: number, id = 'synthetic') => ({ id, name: id, elements: [{ id: `element-${version}` }], viewport: { zoom: 1 }, updatedAt: version } as unknown as Board);
function setupStorage() {
  const backing = new Map<string, Board>();
  const store = { setItem: vi.fn(async (id: string, value: Board) => { backing.set(id, structuredClone(value)); }), removeItem: vi.fn(async (id: string) => { backing.delete(id); }) };
  Object.assign(storage, { initialized: true, boardsStore: store, writesSuspended: false });
  return { store, backing };
}
it('persists the latest of 120 board changes and waits for durable completion', async () => {
  const { store, backing } = setupStorage();
  let release!: () => void;
  store.setItem.mockImplementationOnce(async (id, value) => { await new Promise<void>(r => { release = r; }); backing.set(id, structuredClone(value)); });
  const first = storage.saveBoard(board(0));
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  let settled = 0;
  const writes = Array.from({ length: 120 }, (_, i) => storage.saveBoard(board(i + 1)).then(() => { settled++; }));
  await Promise.resolve(); await Promise.resolve();
  if (!baseline) expect(settled).toBe(0);
  release(); await first; await Promise.all(writes);
  console.log('PERF canvas storage writes / 121 changes:', store.setItem.mock.calls.length);
  if (!baseline) {
    expect(store.setItem).toHaveBeenCalledTimes(2);
    expect(backing.get('synthetic')?.updatedAt).toBe(120);
  }
});
it('rejects affected callers on quota failure, then permits retry', async () => {
  const { store, backing } = setupStorage();
  store.setItem.mockRejectedValueOnce(new Error('quota'));
  const writes = [storage.saveBoard(board(1)), storage.saveBoard(board(2))];
  const results = await Promise.allSettled(writes);
  if (!baseline) expect(results.every(r => r.status === 'rejected')).toBe(true);
  await storage.saveBoard(board(3));
  expect(backing.get('synthetic')?.updatedAt).toBe(3);
});
it('drains board writes before deletion and keeps different boards independent', async () => {
  const { store, backing } = setupStorage();
  let release!: () => void;
  store.setItem.mockImplementationOnce(async (id, value) => { await new Promise<void>(r => { release = r; }); backing.set(id, structuredClone(value)); });
  const saving = storage.saveBoard(board(0));
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  const last = storage.saveBoard(board(1));
  const deletion = storage.deleteBoard('synthetic');
  await storage.saveBoard(board(2, 'other'));
  expect(backing.get('other')?.updatedAt).toBe(2);
  release(); await Promise.all([saving, last, deletion]);
  if (!baseline) expect(backing.has('synthetic')).toBe(false);
});
