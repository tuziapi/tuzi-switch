import { afterEach, expect, it, vi } from 'vitest';
import { ToolCommunicationService } from '../upstream/packages/drawnix/src/services/tool-communication-service';
import { ToolMessageType } from '../upstream/packages/drawnix/src/types/tool-communication.types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('releases message handlers, the sweep timer and pending replies on canvas exit', async () => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div data-element-id="synthetic"><iframe></iframe></div>';
  const frame = document.querySelector('iframe')!.contentWindow!;
  vi.spyOn(frame, 'postMessage').mockImplementation(() => {});
  const ready = ToolMessageType.TOOL_TO_BOARD_READY;
  const send = (messageId: string) => window.dispatchEvent(new MessageEvent('message', {
    data: { type: ready, version: '1.0', toolId: 'synthetic', timestamp: 1, messageId },
    source: frame,
  }));
  const baseline = vi.getTimerCount();
  const service = new ToolCommunicationService();
  const old = vi.fn();
  service.on(ready, old);
  send('initial');
  expect(old).toHaveBeenCalledOnce();
  const pending = service.sendToTool('synthetic', ToolMessageType.BOARD_TO_TOOL_DATA, {}, { expectReply: true });
  expect(vi.getTimerCount()).toBe(baseline + 2);
  service.destroy();
  service.destroy();
  await expect(pending).rejects.toThrow('Service destroyed');
  expect(vi.getTimerCount()).toBe(baseline);
  const next = new ToolCommunicationService();
  const current = vi.fn();
  next.on(ready, current);
  send('after-remount');
  expect(old).toHaveBeenCalledOnce();
  expect(current).toHaveBeenCalledOnce();
  next.destroy();
  expect(vi.getTimerCount()).toBe(baseline);
});
