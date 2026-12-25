import { mkdir, readFile, writeFile, rename, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { MAX_MATERIAL_BYTES, MAX_MATERIAL_FILES, type MaterialAttachment, type MaterialAnalysis } from '@/src/types/materials';
import { prepareMaterialFile } from './model';

export type StoredMaterial = MaterialAttachment & { owner: string; groupId: string; pinned: boolean; analysis?: MaterialAnalysis };
const TTL = 24 * 60 * 60 * 1000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// One Node process owns the store. Cache membership and expiry, never content.
// Quota checks still read current sizes and expiry from the group's own files.
type GroupIndex = {
  root: string;
  groups: Map<string, Set<string>>;
  expiresAt: Map<string, number>;
  nextSweep: number;
};
const shared = globalThis as typeof globalThis & {
  __materialLocks?: Map<string, Promise<unknown>>;
  __materialIndex?: GroupIndex;
};
const locks = shared.__materialLocks ??= new Map<string, Promise<unknown>>();
export function materialRoot() { return process.env.MATERIALS_DIR || path.join(tmpdir(), 'presentation-buddy-materials'); }
function recordDir(id: string) { if (!uuid.test(id)) throw new Error('资料不存在'); return path.join(materialRoot(), id); }
export function materialDto(record: StoredMaterial): MaterialAttachment {
  const { id, name, mimeType, size, expiresAt } = record;
  return { id, name, mimeType, size, expiresAt };
}
export async function withMaterialLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const running = previous.catch(() => {}).then(fn);
  locks.set(key, running);
  try { return await running; } finally { if (locks.get(key) === running) locks.delete(key); }
}
function addToGroup(index: GroupIndex, record: StoredMaterial) {
  const key = `${record.owner}:${record.groupId}`;
  const ids = index.groups.get(key) ?? new Set<string>();
  ids.add(record.id);
  index.groups.set(key, ids);
  index.expiresAt.set(record.id, record.expiresAt);
}

function leaveGroup(record: StoredMaterial) {
  const index = shared.__materialIndex;
  if (!index || index.root !== materialRoot()) return;
  const key = `${record.owner}:${record.groupId}`;
  const ids = index.groups.get(key);
  if (ids?.delete(record.id) && !ids.size) index.groups.delete(key);
  index.expiresAt.delete(record.id);
}

// Rebuild from existing records on first upload, then refresh during TTL cleanup.
// The index lock guards only the scan, never image decoding or file writes.
async function groupIndex() {
  const root = materialRoot();
  return withMaterialLock(`index:${root}`, async () => {
    if (shared.__materialIndex?.root !== root) {
      shared.__materialIndex = { root, groups: new Map(), expiresAt: new Map(), nextSweep: 0 };
    }
    const index = shared.__materialIndex;
    if (Date.now() >= index.nextSweep) {
      await cleanup(index);
      index.nextSweep = Date.now() + 60000;
    }
    return index;
  });
}

async function cleanup(index: GroupIndex) {
  // Run bindings intentionally remain as expired tombstones: deleting them would
  // make an old protected workflow indistinguishable from a source-free run.
  for (const entry of await readdir(/* turbopackIgnore: true */ materialRoot(), { withFileTypes: true })) {
    if (!entry.isDirectory() || !uuid.test(entry.name)) continue;
    if ((index.expiresAt.get(entry.name) ?? 0) > Date.now()) continue;
    const dir = recordDir(entry.name);
    try {
      const record = JSON.parse(await readFile(path.join(dir, 'record.json'), 'utf8')) as StoredMaterial;
      if (record.expiresAt <= Date.now()) {
        await rm(dir, { recursive: true, force: true });
        leaveGroup(record);
      } else {
        addToGroup(index, record);
      }
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      // Only remove abandoned partial uploads, never an upload currently being written.
      const info = await stat(dir).catch(() => null);
      if (info && info.mtimeMs < Date.now() - TTL) await rm(dir, { recursive: true, force: true });
    }
  }
}
async function activeRecord(id: string): Promise<StoredMaterial | null> {
  const dir = recordDir(id);
  let record: StoredMaterial;
  try { record = JSON.parse(await readFile(path.join(dir, 'record.json'), 'utf8')); }
  catch (error) {
    // Do not interpret a transient disk failure as newly available quota.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  return record.expiresAt > Date.now() ? record : null;
}
export async function readMaterialInternal(id: string): Promise<StoredMaterial> {
  const record = await activeRecord(id);
  if (!record) throw new Error('资料不存在或已过期，请重新上传');
  return record;
}
export async function readMaterial(id: string, owner: string) {
  const record = await readMaterialInternal(id);
  if (!owner || record.owner !== owner) throw new Error('资料不存在或无权访问');
  return record;
}
export async function updateMaterial(
  id: string,
  patch: Partial<Pick<StoredMaterial, 'analysis' | 'pinned' | 'expiresAt'>>,
  signal?: AbortSignal,
) {
  return withMaterialLock(id, async () => {
    const record = await readMaterialInternal(id);
    signal?.throwIfAborted();
    if (record.pinned && patch.pinned === true && Object.keys(patch).length === 1) return record;
    const updated = { ...record, ...patch };
    const temp = path.join(recordDir(id), `${randomUUID()}.json`);
    try {
      await writeFile(temp, JSON.stringify(updated), { mode: 0o600 });
      signal?.throwIfAborted();
      await rename(temp, path.join(recordDir(id), 'record.json'));
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    if (patch.expiresAt !== undefined && shared.__materialIndex?.root === materialRoot()) {
      addToGroup(shared.__materialIndex, updated);
    }
    return updated;
  });
}
export async function createMaterial(owner: string, groupId: string, filename: string, bytes: Buffer) {
  if (!uuid.test(groupId)) throw new Error('无效的资料分组');
  await mkdir(materialRoot(), { recursive: true, mode: 0o700 });
  const index = await groupIndex();
  const key = `${owner}:${groupId}`;
  return withMaterialLock(key, async () => {
    const ids = [...(index.groups.get(key) ?? [])];
    const records = (await Promise.all(ids.map(activeRecord)))
      .filter((item): item is StoredMaterial => item?.owner === owner && item.groupId === groupId);
    if (records.length >= MAX_MATERIAL_FILES || records.reduce((sum, item) => sum + item.size, bytes.length) > MAX_MATERIAL_BYTES) {
      throw new Error('每份文稿最多 5 个文件，资料总量不能超过 10 MiB');
    }
    const { mimeType, preview } = await prepareMaterialFile(filename, bytes);
    const id = randomUUID();
    const record: StoredMaterial = { id, owner, groupId, name: path.basename(filename).slice(0, 180), size: bytes.length, mimeType, expiresAt: Date.now() + TTL, pinned: false };
    const dir = recordDir(id);
    await mkdir(dir, { mode: 0o700 });
    try {
      await writeFile(path.join(dir, 'original'), bytes, { mode: 0o600 });
      if (preview) await writeFile(path.join(dir, 'preview.webp'), preview, { mode: 0o600 });
      await writeFile(path.join(dir, 'record.json'), JSON.stringify(record), { mode: 0o600 });
      addToGroup(index, record);
      return record;
    } catch (error) { await rm(dir, { recursive: true, force: true }); throw error; }
  });
}
export function materialBytes(id: string, preview = false) { return readFile(path.join(recordDir(id), preview ? 'preview.webp' : 'original')); }
export async function removeMaterial(id: string, owner: string) {
  return withMaterialLock(id, async () => {
    const record = await readMaterial(id, owner);
    if (record.pinned) throw new Error('已发送的资料不能删除，请重新开始以更换资料');
    await rm(recordDir(id), { recursive: true, force: true });
    leaveGroup(record);
  });
}
export async function resolveMaterials(ids: string[], owner: string) {
  if (!ids.length) return '';
  if (new Set(ids).size !== ids.length || ids.length > MAX_MATERIAL_FILES) throw new Error('资料数量无效');
  const records = await Promise.all(ids.map(id => readMaterial(id, owner)));
  if (records.reduce((sum, r) => sum + r.size, 0) > MAX_MATERIAL_BYTES) throw new Error('资料总量超过 10 MiB');
  if (records.some(r => !r.analysis)) throw new Error('请先完成所有附件的读取');
  const context = JSON.stringify(records.map(r => ({ sourceId: r.id, fileName: r.name, imageAsset: r.mimeType.startsWith('image/') ? `material:${r.id}` : undefined, ...r.analysis })));
  if (context.length > 80000) throw new Error('资料内容超过生成预算，请减少文件或拆分文稿');
  await Promise.all(records.filter(record => !record.pinned).map(record => updateMaterial(record.id, { pinned: true })));
  return context;
}

// Called only inside workflows after the HTTP boundary has verified source ownership.
export async function embedMaterialImages(html: string, ids: string[]) {
  const pattern = /material:([a-zA-Z0-9-]*)/g;
  const references = new Set(Array.from(html.matchAll(pattern), match => match[1]));
  if (!references.size) return html;
  if (references.has('')) throw new Error('生成结果包含无效的素材引用');
  for (const id of references) {
    if (!ids.includes(id)) throw new Error('生成结果引用了未知图片素材');
  }
  const urls = new Map<string, string>();
  await Promise.all(Array.from(references, async id => {
    const material = await readMaterialInternal(id);
    if (!material.mimeType.startsWith('image/')) throw new Error('生成结果将文档误用为图片');
    const bytes = await materialBytes(id, true);
    urls.set(id, `data:image/webp;base64,${bytes.toString('base64')}`);
  }));
  // Replace against the original input once, never scan already expanded images.
  return html.replace(pattern, (_, id: string) => urls.get(id)!);
}

export async function bindMaterialRun(runId: string, owner: string, ids: string[]) {
  if (!ids.length) return;
  const { createHash } = await import('node:crypto');
  const dir = path.join(materialRoot(), 'runs');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(path.join(dir, createHash('sha256').update(runId).digest('hex') + '.json'), JSON.stringify({ owner, ids, expiresAt: Date.now() + TTL }), { mode: 0o600 });
}
export async function verifyMaterialRun(runId: string, owner: string) {
  const { createHash } = await import('node:crypto');
  let binding: { owner: string; ids: string[]; expiresAt: number };
  try { binding = JSON.parse(await readFile(path.join(materialRoot(), 'runs', createHash('sha256').update(runId).digest('hex') + '.json'), 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  if (binding.owner !== owner || binding.expiresAt <= Date.now()) throw new Error('资料会话无效或已过期，请重新上传');
  await resolveMaterials(binding.ids, owner);
}
