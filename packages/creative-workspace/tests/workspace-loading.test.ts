import 'fake-indexeddb/auto';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  appLoaded: vi.fn(), rendererLoaded: vi.fn(), switchBoard: vi.fn(), createBoard: vi.fn(),
  runtimeStart: vi.fn(), runtimeStop: vi.fn(),
}));
vi.mock('../upstream/apps/web/src/app/app', () => {
  mocks.appLoaded(); return { default: () => null };
});
vi.mock('@drawnix/drawnix/canvas', () => {
  mocks.rendererLoaded(); return { Drawnix: () => null };
});
vi.mock('../upstream/packages/drawnix/src/services/workspace-service', () => ({
  workspaceService: {
    initialize: async () => {}, setSidebarCollapsed: vi.fn(),
    getAllBoardMetadata: () => [{ id: 'synthetic-board', name: '合成历史项目', updatedAt: 1 }],
    observeEvents: () => ({ subscribe: () => ({ unsubscribe() {} }) }),
    switchBoard: mocks.switchBoard, createBoard: mocks.createBoard,
  },
}));
vi.mock('../upstream/packages/drawnix/src/hooks/useTaskStorage', () => ({ useTaskStorage: () => true }));
vi.mock('../upstream/packages/drawnix/src/hooks/useTaskExecutor', () => ({ useTaskExecutor: () => {} }));
vi.mock('../upstream/packages/drawnix/src/hooks/useBeforeUnload', () => ({ useBeforeUnload: () => {} }));
vi.mock('../src/videoTaskRecovery', () => ({ startVideoTaskRecovery: () => {} }));
vi.mock('../src/updateGuard', () => ({ setCreativeRuntimeReady: () => {}, registerEditorUpdateGuard: () => () => {} }));
vi.mock('../src/opentuMcpBridge', () => ({ startOpenTuMcpBridge: mocks.runtimeStart, stopOpenTuMcpBridge: mocks.runtimeStop }));
vi.mock('../src/id-photo/IdPhotoWorkbench', () => ({ IdPhotoWorkbench: () => null }));
vi.mock('../src/AssistantAccountQuickPicker', () => ({ AssistantAccountQuickPicker: () => null }));
vi.mock('../src/OpenTuConnectionGuide', () => ({ OpenTuConnectionGuide: () => null }));
vi.mock('tdesign-react/es/config-provider', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
import { CreativeWorkspace } from '../src';

afterEach(cleanup);
beforeEach(() => { mocks.switchBoard.mockReset(); mocks.runtimeStart.mockClear(); mocks.runtimeStop.mockClear(); });

it('waits for user intent, then overlaps both editor imports with pending project IO', async () => {
  let finish!: () => void;
  mocks.switchBoard.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  const onPageChange = vi.fn();
  render(React.createElement(CreativeWorkspace, { page: 'projects', onPageChange }));
  const open = await screen.findByRole('button', { name: /^合成历史项目/ });
  expect(mocks.appLoaded).not.toHaveBeenCalled();
  expect(mocks.rendererLoaded).not.toHaveBeenCalled();
  fireEvent.click(open);
  await waitFor(() => {
    expect(mocks.appLoaded).toHaveBeenCalledOnce();
    expect(mocks.rendererLoaded).toHaveBeenCalledOnce();
  });
  expect(mocks.switchBoard).toHaveBeenCalledWith('synthetic-board');
  expect(onPageChange).not.toHaveBeenCalled();
  expect((open as HTMLButtonElement).disabled).toBe(true);
  await act(async () => { finish(); });
  expect(onPageChange).toHaveBeenCalledWith('canvas');
});

it('keeps a failed project on the project page and allows another attempt', async () => {
  mocks.switchBoard.mockRejectedValueOnce(new Error('synthetic storage failure')).mockResolvedValue(undefined);
  const onPageChange = vi.fn();
  render(React.createElement(CreativeWorkspace, { page: 'projects', onPageChange }));
  const open = await screen.findByRole('button', { name: /^合成历史项目/ });
  fireEvent.click(open);
  await screen.findByText('项目打开失败，已有内容已保留，请重试。');
  expect(onPageChange).not.toHaveBeenCalled();
  expect((open as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(open);
  await waitFor(() => expect(onPageChange).toHaveBeenCalledWith('canvas'));
});

it('keeps the background runtime alive while the visible workspace is inactive', async () => {
  const onPageChange = vi.fn();
  const view = render(React.createElement(CreativeWorkspace, { active: true, page: 'projects', onPageChange }));
  await screen.findByRole('button', { name: /^合成历史项目/ });
  view.rerender(React.createElement(CreativeWorkspace, { active: false, page: 'projects', onPageChange }));
  expect(screen.queryByRole('button', { name: /^合成历史项目/ })).toBeNull();
  expect(mocks.runtimeStop).not.toHaveBeenCalled();
  view.rerender(React.createElement(CreativeWorkspace, { active: true, page: 'projects', onPageChange }));
  await screen.findByRole('button', { name: /^合成历史项目/ });
  expect(mocks.runtimeStart).toHaveBeenCalledOnce();
  view.unmount();
  expect(mocks.runtimeStop).toHaveBeenCalledOnce();
});

it.each(['hidden', 'another-page', 'leave-and-return'] as const)('does not navigate a late project open after %s', async (destination) => {
  let finish!: () => void;
  mocks.switchBoard.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  const onPageChange = vi.fn();
  const view = render(React.createElement(CreativeWorkspace, { page: 'projects', onPageChange }));
  fireEvent.click(await screen.findByRole('button', { name: /^合成历史项目/ }));
  view.rerender(React.createElement(CreativeWorkspace, { active: destination === 'another-page', page: destination === 'another-page' ? 'id-photo' : 'projects', onPageChange }));
  if (destination === 'leave-and-return') view.rerender(React.createElement(CreativeWorkspace, { active: true, page: 'projects', onPageChange }));
  await act(async () => { finish(); });
  expect(onPageChange).not.toHaveBeenCalled();
});

it('leaves a newly created project saved without switching a different active page', async () => {
  let finish!: (board: { id: string }) => void;
  mocks.createBoard.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const onPageChange = vi.fn();
  const view = render(React.createElement(CreativeWorkspace, { page: 'projects', onPageChange }));
  fireEvent.click(await screen.findByRole('button', { name: '新建项目' }));
  view.rerender(React.createElement(CreativeWorkspace, { active: false, page: 'projects', onPageChange }));
  await act(async () => { finish({ id: 'new-synthetic-project' }); });
  expect(mocks.switchBoard).not.toHaveBeenCalled();
  expect(onPageChange).not.toHaveBeenCalled();
});
