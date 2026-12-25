import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMaterial, removeMaterial, resolveMaterials, updateMaterial } from './store';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, readFile: vi.fn(fs.readFile), writeFile: vi.fn(fs.writeFile) };
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'materials-quota-'));
  vi.stubEnv('MATERIALS_DIR', dir);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

function upload(group = randomUUID(), owner = 'user') {
  return createMaterial(owner, group, 'notes.md', Buffer.from('notes'));
}

it('does not read unrelated users’ records on a warm upload', async () => {
  for (let i = 0; i < 25; i++) await upload(randomUUID(), 'another-user');
  const group = randomUUID();
  await upload(group);
  vi.clearAllMocks();
  await upload(group);
  expect(vi.mocked(readFile).mock.calls.length).toBeLessThanOrEqual(1);
});

it('skips known live records during cleanup but removes expired files', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  for (let i = 0; i < 25; i++) await upload(randomUUID(), 'another-user');
  const expired = await upload();
  await updateMaterial(expired.id, { expiresAt: Date.now() + 1000 });
  vi.setSystemTime(Date.now() + 61000);
  vi.clearAllMocks();
  await upload();
  expect(vi.mocked(readFile).mock.calls.length).toBe(1);
  await expect(readFile(path.join(dir, expired.id, 'original'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('restores group limits from disk on startup and releases deleted and expired slots', async () => {
  const group = randomUUID();
  const first = await upload(group);
  for (let i = 0; i < 4; i++) await upload(group);
  // Simulate a restart by reopening the same files through a different root path.
  vi.stubEnv('MATERIALS_DIR', dir + '/.');
  await expect(upload(group)).rejects.toThrow(/最多/);
  await expect(upload(group, 'another-user')).resolves.toMatchObject({ groupId: group });
  await removeMaterial(first.id, 'user');
  const next = await upload(group);
  await updateMaterial(next.id, { expiresAt: Date.now() - 1 });
  await expect(upload(group)).resolves.toMatchObject({ groupId: group });
  await expect(upload(group)).rejects.toThrow(/最多/);
});

it('rechecks ownership and expiry but never rewrites pinned material on later turns', async () => {
  const { id } = await upload();
  await updateMaterial(id, {
    analysis: { summary: 'data', facts: [], sections: [], tables: [], uncertainties: [], imageDescription: '' },
  });
  const context = await resolveMaterials([id], 'user');
  vi.clearAllMocks();
  for (let i = 0; i < 10; i++) expect(await resolveMaterials([id], 'user')).toBe(context);
  expect(writeFile).not.toHaveBeenCalled();
  await expect(resolveMaterials([id], 'another-user')).rejects.toThrow(/无权/);
  await updateMaterial(id, { expiresAt: Date.now() - 1 });
  await expect(resolveMaterials([id], 'user')).rejects.toThrow(/过期/);
});

it('validates all references before loading previews and loads each image only once', async () => {
  const sharp = (await import('sharp')).default;
  const { embedMaterialImages } = await import('./store');
  const bytes = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#123456' } }).png().toBuffer();
  const { id } = await createMaterial('user', randomUUID(), 'chart.png', bytes);
  const html = '<img src="material:' + id + '">';
  vi.clearAllMocks();
  await expect(embedMaterialImages(html + 'material:unknown', [id])).rejects.toThrow(/未知/);
  expect(readFile).not.toHaveBeenCalled();
  expect((await embedMaterialImages(html.repeat(12), [id])).match(/data:image\/webp/g)).toHaveLength(12);
  expect(readFile).toHaveBeenCalledTimes(2); // metadata and preview
});
