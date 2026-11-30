import { Blob as NodeBlob } from 'node:buffer';
import { unzipSync } from 'fflate';
import { afterEach, expect, it, vi } from 'vitest';
import { ecommerceBatchArchive } from '../src/ecommerce-batch-export';
import { copyEcommerceImage } from '../src/ecommerce-clipboard';
afterEach(() => vi.unstubAllGlobals());
it('archives only completed edited images with unique safe filenames and original bytes', async () => {
  vi.stubGlobal('Blob', NodeBlob);
  const image = new Blob(['edited png'], {type:'image/png'});
  const archive = await ecommerceBatchArchive({generationParams:{},items:[{label:'../same',status:'complete',image},{label:'../same',status:'complete',image},{label:'failed',status:'failed',image}]} as any);
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  expect(Object.keys(files)).toEqual(['01-.._same.png','02-.._same.png']);
  expect(new TextDecoder().decode(Object.values(files)[0])).toBe('edited png');
});
it('begins clipboard write synchronously in the click and writes actual PNG bytes', async () => {
  const write = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { write } });
  vi.stubGlobal('ClipboardItem', class { constructor(public data: any) {} });
  const blob = new Blob(['image'], {type:'image/png'});
  const promise = copyEcommerceImage(blob);
  expect(write).toHaveBeenCalledOnce();
  expect(await write.mock.calls[0][0][0].data['image/png']).toBe(blob);
  await promise;
});
it('reports missing clipboard support instead of claiming successful copy', async () => {
  vi.stubGlobal('navigator', {});
  await expect(copyEcommerceImage(new Blob(['image']))).rejects.toThrow('不支持复制图片');
});
