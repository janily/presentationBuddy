import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { useSourceMaterials } from './use-source-materials';

function materialsController() {
  let controller: ReturnType<typeof useSourceMaterials> | undefined;
  function Probe() { controller = useSourceMaterials(); return null; }
  renderToString(createElement(Probe));
  if (!controller) throw new Error('Missing materials controller');
  return controller;
}

function file(index: number) {
  return new File(['content'], `test${index}.md`);
}

function completed(index: number) {
  return Response.json({ type: 'complete', attachment: { id: String(index) } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('reads at most two files concurrently and refills an open slot without reordering attachments', async () => {
  const materials = materialsController();
  const reads: string[] = [];
  let uploaded = 0;
  let resolveFirst!: (value: Response) => void;
  let resolveSecond!: (value: Response) => void;
  const first = new Promise<Response>(resolve => { resolveFirst = resolve; });
  const second = new Promise<Response>(resolve => { resolveSecond = resolve; });
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/materials') return Response.json({ id: String(++uploaded) });
    reads.push(url);
    return [first, second, completed(3)][reads.length - 1];
  });
  materials.add([file(1), file(2), file(3)]);
  await vi.waitFor(() => expect(uploaded).toBe(3));
  const preparing = materials.prepare();
  expect(reads).toHaveLength(2);
  resolveSecond(completed(2));
  await vi.waitFor(() => expect(reads).toHaveLength(3));
  resolveFirst(completed(1));
  const result = await preparing;
  expect(result?.map(item => item.id)).toEqual(['1', '2', '3']);
  expect(materials.sourceIds.current).toEqual(['1', '2', '3']);
});

it('does not read a file while deletion is pending', async () => {
  const materials = materialsController();
  const key = crypto.randomUUID();
  vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(crypto.randomUUID()).mockReturnValueOnce(key);
  let finish!: (value: Response) => void;
  const deleting = new Promise<Response>(resolve => { finish = resolve; });
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ id: '1' })).mockReturnValueOnce(deleting).mockResolvedValueOnce(completed(1));
  vi.stubGlobal('fetch', fetch);
  materials.add([file(1)]);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const removing = materials.remove(key);
  expect(await materials.prepare()).toBeNull();
  finish(new Response(null, { status: 204 }));
  await removing;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(materials.sourceIds.current).toEqual([]);
});
