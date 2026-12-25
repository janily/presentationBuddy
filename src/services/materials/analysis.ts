import { analyzeOriginalMaterial } from './model';
import { materialBytes, readMaterial, updateMaterial, type StoredMaterial } from './store';

type Reading = {
  controller: AbortController;
  subscribers: number;
  result: Promise<StoredMaterial>;
};

const readings = new Map<string, Reading>();

async function readOnce(id: string, owner: string, signal: AbortSignal) {
  // An earlier job may have committed between HTTP authorization and subscription.
  const record = await readMaterial(id, owner);
  if (record.analysis) return record;
  signal.throwIfAborted();
  const bytes = await materialBytes(id);
  signal.throwIfAborted();
  const analysis = await analyzeOriginalMaterial(record.mimeType, bytes, signal);
  signal.throwIfAborted();
  return updateMaterial(id, { analysis }, signal);
}

// Every caller must first authorize its own record. Failures are shared only by
// active subscribers: a later explicit retry starts a fresh model request.
export async function analyzeMaterial(record: StoredMaterial, signal: AbortSignal) {
  signal.throwIfAborted();
  if (record.analysis) return record;
  const key = `${record.owner}:${record.id}`;
  let job = readings.get(key);
  if (!job) {
    const controller = new AbortController();
    const result = readOnce(record.id, record.owner, controller.signal).finally(() => {
      if (readings.get(key)?.controller === controller) readings.delete(key);
    });
    job = { controller, result, subscribers: 0 };
    readings.set(key, job);
  }
  job.subscribers++;
  const cancelled = Promise.withResolvers<never>();
  const onAbort = () => {
    // Invalidate a late model result synchronously, before its write can start.
    if (--job.subscribers === 0 && readings.get(key) === job) {
      readings.delete(key);
      job.controller.abort();
    }
    cancelled.reject(signal.reason);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([job.result, cancelled.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
