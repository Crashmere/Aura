import exifr from "exifr";
import {
  APP_BASE,
  formatIsoDayLocal,
  HttpServiceError,
  isPurgedOriginalError,
  requestJson,
} from "./client";
import type { CatalogAsset } from "./types";
import { UPLOAD_RATE_WINDOW_MS, UploadRateMeter } from "./upload-rate";
import { isLivpFile, readLivp } from "./livp";

export type UploadTaskPhase =
  | "waiting"
  | "reading"
  | "unpacking"
  | "uploading"
  | "verifying"
  | "adding"
  | "done"
  | "duplicate"
  | "trashed"
  | "skipped"
  | "error";

export interface UploadQueueEntry {
  id: string;
  file: File;
  name: string;
  albumId?: string;
  archiveKey?: string;
  sourceKey?: string;
  resourceType?: string;
  completionState?: "done" | "duplicate";
  state: UploadTaskPhase;
  progress: number;
  readProgress?: number;
  bytesPerSecond: number;
  error?: string;
  date?: string;
  assetId?: string;
  hash?: string;
  trashedAt?: string;
  restoring?: boolean;
  restoreError?: string;
}

export interface UploadEngineSnapshot {
  items: UploadQueueEntry[];
  totalBytesPerSecond: number;
  running: boolean;
  paused: boolean;
  scanning: boolean;
  watching: boolean;
  sourceName: string;
  from: string;
  to: string;
  error: string;
}

interface ServerUploadSession {
  id: string;
  offset: number;
  complete: boolean;
  duplicate?: boolean;
  filtered?: boolean;
  chunkSize: number;
  assetId?: string;
  trashed?: boolean;
  trashedAt?: string;
  missing?: boolean;
  status?: string;
}

type WatchableDirectoryHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  requestPermission(opts: { mode: string }): Promise<string>;
};

const SUPPORTED_MEDIA_EXT =
  /\.(jpe?g|heic|heif|png|webp|gif|tiff?|avif|jxl|dng|cr[23]|nef|arw|raf|rw2|orf|pef|srw|mov|mp4|m4v|avi|mkv|mts|3gp|aae|xmp|livp)$/i;
const VIDEO_MEDIA_EXT = /\.(mov|mp4|m4v|avi|mkv|mts|3gp)$/i;

let engineState: UploadEngineSnapshot = {
  items: [],
  totalBytesPerSecond: 0,
  running: false,
  paused: false,
  scanning: false,
  watching: false,
  sourceName: "",
  from: "",
  to: "",
  error: "",
};

const stateSubscribers = new Set<() => void>();
const queueWaiters = new Set<() => void>();
let workerLoopActive = false;
let watchedDirHandle: WatchableDirectoryHandle | undefined;
let watchIntervalId: number | undefined;
let throttledTimer: ReturnType<typeof setTimeout> | undefined;
let libraryChangeTimer: ReturnType<typeof setTimeout> | undefined;
let totalRateMeter: UploadRateMeter | undefined;
let totalSentBytes = 0;
let activeUploadRequests = 0;
let totalRateStopTimer: ReturnType<typeof setTimeout> | undefined;

const broadcastState = () => {
  clearTimeout(throttledTimer);
  throttledTimer = undefined;
  engineState = { ...engineState };
  stateSubscribers.forEach((fn) => fn());
  queueWaiters.forEach((wake) => wake());
  queueWaiters.clear();
};

const broadcastThrottled = () => {
  if (!throttledTimer) {
    throttledTimer = setTimeout(broadcastState, 120);
  }
};

const notifyLibraryChanged = () => {
  // Coalesce near-simultaneous completions without waiting for the upload batch.
  if (!libraryChangeTimer) {
    libraryChangeTimer = setTimeout(() => {
      libraryChangeTimer = undefined;
      window.dispatchEvent(new Event("aura-library-changed"));
    }, 120);
  }
};

export function subscribeUploadEngine(cb: () => void): () => void {
  stateSubscribers.add(cb);
  return () => {
    stateSubscribers.delete(cb);
  };
}

export function getUploadSnapshot(): UploadEngineSnapshot {
  return engineState;
}

let cachedSummary = {
  running: false,
  scanning: false,
  total: 0,
  completed: 0,
  items: engineState.items,
};

export function getUploadActivitySummary() {
  let doneCount = 0;
  for (const item of engineState.items) {
    if (["done", "duplicate", "trashed", "skipped"].includes(item.state)) {
      doneCount++;
    }
  }
  if (
    cachedSummary.running !== engineState.running ||
    cachedSummary.scanning !== engineState.scanning ||
    cachedSummary.total !== engineState.items.length ||
    cachedSummary.completed !== doneCount
  ) {
    cachedSummary = {
      running: engineState.running,
      scanning: engineState.scanning,
      total: engineState.items.length,
      completed: doneCount,
      items: engineState.items,
    };
  }
  return cachedSummary;
}

export function setUploadDateBounds(from: string, to: string): void {
  engineState.from = from;
  engineState.to = to;
  broadcastState();
}

export function pauseUploads(): void {
  engineState.paused = true;
  broadcastState();
}

export function resumeUploads(): void {
  engineState.paused = false;
  for (const item of engineState.items) {
    if (item.state === "error") {
      item.state = "waiting";
      item.error = undefined;
    }
  }
  broadcastState();
  void driveUploadLoop();
}

export function clearCompletedUploads(): void {
  engineState.items = engineState.items.filter(
    (item) => !["done", "duplicate", "trashed", "skipped"].includes(item.state),
  );
  broadcastState();
}

export function markAssetsPurgedInQueue(purgedAssetIds: string[]): void {
  for (const item of engineState.items) {
    if (
      !item.assetId ||
      !purgedAssetIds.includes(item.assetId) ||
      !["done", "duplicate", "trashed"].includes(item.state)
    ) {
      continue;
    }
    item.state = "skipped";
    item.error = "已永久删除，不会重新导入";
    item.assetId = undefined;
    item.trashedAt = undefined;
  }
  broadcastState();
}

export async function resolveUploadedAssetId(entryId: string): Promise<string> {
  const entry = engineState.items.find((x) => x.id === entryId);
  if (!entry) throw new Error("上传记录已清除");
  if (entry.hash) {
    const status = await requestJson<ServerUploadSession>(`uploads/${entry.hash}`);
    entry.assetId = status.assetId || entry.assetId;
  }
  if (!entry.assetId) {
    throw new Error("服务器尚未建立照片项目，请稍后重试");
  }
  return entry.assetId;
}

export async function restoreTrashedUploadEntry(entryId: string): Promise<void> {
  const entry = engineState.items.find((x) => x.id === entryId);
  if (!entry?.assetId || entry.restoring) return;
  entry.restoring = true;
  entry.restoreError = undefined;
  broadcastState();
  try {
    await resolveUploadedAssetId(entryId);
    await requestJson<CatalogAsset>(`assets/${entry.assetId}`, { trash: false }, "PATCH");
    entry.state = "duplicate";
    entry.trashedAt = undefined;
    window.dispatchEvent(new Event("aura-library-changed"));
  } catch (err) {
    entry.restoreError = err instanceof Error ? err.message : String(err);
  } finally {
    entry.restoring = false;
    broadcastState();
  }
}

export function stopDirectoryWatch(): void {
  if (watchIntervalId) clearInterval(watchIntervalId);
  watchIntervalId = undefined;
  engineState.watching = false;
  watchedDirHandle = undefined;
  broadcastState();
}

export function enqueueUploadFiles(files: File[], albumId = ""): void {
  const existingKeys = new Set(
    engineState.items
      .filter((x) => x.state !== "error")
      .flatMap((x) => [uploadEntryKey(x), ...(x.archiveKey ? [x.archiveKey] : [])]),
  );
  const unsupported = files.filter((file) => !SUPPORTED_MEDIA_EXT.test(file.name));
  engineState.error = unsupported.length
    ? `不支持的文件：${unsupported.slice(0, 3).map((file) => file.name).join("、")}${unsupported.length > 3 ? ` 等 ${unsupported.length} 个文件` : ""}`
    : "";
  for (const file of files) {
    const relName = file.webkitRelativePath || file.name;
    const key = `${relName}|${file.size}|${file.lastModified}|${albumId}`;
    if (SUPPORTED_MEDIA_EXT.test(relName) && !existingKeys.has(key)) {
      engineState.items.push({
        id: crypto.randomUUID(),
        file,
        name: relName,
        albumId,
        state: "waiting",
        progress: 0,
        bytesPerSecond: 0,
      });
      existingKeys.add(key);
    }
  }
  broadcastState();
  void driveUploadLoop();
}

function uploadEntryKey(entry: Pick<UploadQueueEntry, "name" | "file" | "albumId">): string {
  return `${entry.name}|${entry.file.size}|${entry.file.lastModified}|${entry.albumId || ""}`;
}

async function expandLivpEntry(entry: UploadQueueEntry): Promise<void> {
  entry.state = "unpacking";
  entry.error = undefined;
  broadcastState();
  const resources = await readLivp(entry.file, (ratio) => {
    entry.progress = ratio * 0.9;
    broadcastThrottled();
  });
  const hash = await computeFileSha256(entry.file, (ratio) => {
    entry.progress = 0.9 + ratio * 0.1;
    broadcastThrottled();
  });
  const children: UploadQueueEntry[] = resources.map((resource) => ({
    id: crypto.randomUUID(),
    file: resource.file,
    name: `${entry.name}/${resource.path}`,
    albumId: entry.albumId,
    archiveKey: uploadEntryKey(entry),
    sourceKey: `livp:${hash}`,
    resourceType: resource.resourceType,
    state: "waiting",
    progress: 0,
    bytesPerSecond: 0,
  }));
  engineState.items.splice(engineState.items.indexOf(entry), 1, ...children);
  broadcastState();
}

function computeFileSha256(file: File, onProgress: (ratio: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./sha256.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (e) => {
      if (e.data.hash) {
        worker.terminate();
        resolve(e.data.hash);
      } else if (e.data.error) {
        worker.terminate();
        reject(new Error(e.data.error));
      } else {
        onProgress(e.data.progress);
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(file);
  });
}

async function extractCaptureDate(file: File): Promise<Date> {
  if (VIDEO_MEDIA_EXT.test(file.name)) {
    return new Date(file.lastModified);
  }
  try {
    const parsed = await exifr.parse(file, {
      pick: ["DateTimeOriginal", "CreateDate"],
      reviveValues: true,
    });
    const candidate = parsed?.DateTimeOriginal || parsed?.CreateDate;
    if (candidate instanceof Date && !Number.isNaN(candidate.getTime())) {
      return candidate;
    }
  } catch {
    /* Non-EXIF or video containers fall back to file modification date */
  }
  return new Date(file.lastModified);
}

async function prepareUploadEntry(entry: UploadQueueEntry): Promise<{ date: Date; hash: string }> {
  entry.state = "reading";
  entry.readProgress = 0;
  entry.error = undefined;
  broadcastState();
  const date = await extractCaptureDate(entry.file);
  entry.date = formatIsoDayLocal(date);
  const hash = await computeFileSha256(entry.file, (r) => {
    entry.readProgress = r;
    entry.progress = r * 0.05;
    broadcastThrottled();
  });
  entry.hash = hash;
  return { date, hash };
}

function assertValidSession(session: ServerUploadSession, fileSize: number): void {
  if (typeof session.complete !== "boolean") {
    throw new Error("服务器返回了无效的上传状态");
  }
  if (session.complete) return;
  if (
    !Number.isInteger(session.offset) ||
    session.offset < 0 ||
    session.offset > fileSize ||
    !Number.isInteger(session.chunkSize) ||
    session.chunkSize < 1 ||
    session.chunkSize > 128 * 1024 * 1024
  ) {
    throw new Error("服务器返回了无效的续传参数");
  }
}

async function finishUploadEntry(
  entry: UploadQueueEntry,
  result: Pick<ServerUploadSession, "assetId" | "filtered" | "trashed" | "trashedAt" | "status">,
  state: "done" | "duplicate",
): Promise<void> {
  entry.assetId = result.assetId;
  entry.trashedAt = result.trashedAt;
  entry.completionState = state;
  entry.progress = 1;
  const unavailable = result.filtered || result.trashed || entry.trashedAt;
  if (entry.albumId && !unavailable) {
    if (!entry.assetId) {
      if (result.status === "error") {
        throw new Error("原件已保存，但照片项目建立失败，请在处理任务中重试后继续");
      }
      entry.state = "adding";
      broadcastState();
      return;
    }
    await requestJson(`albums/${entry.albumId}/assets`, { assets: [entry.assetId] });
  }
  entry.state = result.filtered ? "skipped" : result.trashed || entry.trashedAt ? "trashed" : state;
  broadcastState();
  if (state === "done" || (entry.albumId && !unavailable)) {
    notifyLibraryChanged();
  }
}

function beginUploadRateTracking(): void {
  clearTimeout(totalRateStopTimer);
  totalRateStopTimer = undefined;
  if (!totalRateMeter) {
    totalSentBytes = 0;
    totalRateMeter = new UploadRateMeter((rate) => {
      engineState.totalBytesPerSecond = rate;
      broadcastThrottled();
    });
  }
  activeUploadRequests++;
}

function endUploadRateTracking(): void {
  if (--activeUploadRequests) return;
  // Keep short transfers visible and share the same window with the next file.
  totalRateStopTimer = setTimeout(() => {
    totalRateStopTimer = undefined;
    totalRateMeter?.stop();
    totalRateMeter = undefined;
  }, UPLOAD_RATE_WINDOW_MS);
}

function sendUploadChunk(entry: UploadQueueEntry, hash: string, offset: number, chunkSize: number) {
  return new Promise<{ status: number; payload: { offset?: number; error?: string; [key: string]: unknown } }>((resolve, reject) => {
    const chunk = entry.file.slice(offset, offset + chunkSize);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `${APP_BASE}api/uploads/${hash}`);
    xhr.withCredentials = true;
    xhr.responseType = "json";
    xhr.timeout = 660000;
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("Upload-Offset", String(offset));
    beginUploadRateTracking();
    let sentBytes = 0;
    const meter = new UploadRateMeter((rate) => {
      entry.bytesPerSecond = rate;
      broadcastThrottled();
    });
    const finish = (settle: () => void) => {
      meter.stop();
      endUploadRateTracking();
      xhr.onload = xhr.onerror = xhr.ontimeout = xhr.onabort = null;
      xhr.upload.onprogress = xhr.upload.onload = null;
      settle();
    };
    const updateProgress = (sent: number) => {
      totalSentBytes += Math.max(0, sent - sentBytes);
      sentBytes = Math.max(sentBytes, sent);
      totalRateMeter?.update(totalSentBytes);
      entry.progress = 0.05 + (0.9 * (offset + sent)) / entry.file.size;
      broadcastThrottled();
    };
    updateProgress(0);
    xhr.upload.onprogress = (event) => {
      const sent = Math.min(chunk.size, event.loaded);
      updateProgress(sent);
      meter.update(sent);
    };
    // Sending has ended; waiting for durable acknowledgment is not upload throughput.
    xhr.upload.onload = () => {
      updateProgress(chunk.size);
      meter.stop();
    };
    xhr.onload = () => finish(() => resolve({ status: xhr.status, payload: xhr.response || {} }));
    xhr.onerror = () => finish(() => reject(new Error("网络连接中断，请重试")));
    xhr.ontimeout = () => finish(() => reject(new Error("分片上传超时，请重试")));
    xhr.onabort = () => finish(() => reject(new Error("分片上传已中止，请重试")));
    try { xhr.send(chunk); }
    catch (error) { finish(() => reject(error)); }
  });
}

async function transferEntry(
  entry: UploadQueueEntry,
  preparation: Promise<{ date: Date; hash: string }>,
): Promise<void> {
  const { date, hash } = await preparation;
  if (engineState.paused) {
    entry.state = "waiting";
    broadcastState();
    return;
  }

  let session = await requestJson<ServerUploadSession>("uploads", {
    hash,
    name: entry.file.name,
    size: entry.file.size,
    capturedAt: date.toISOString(),
    modifiedAt: new Date(entry.file.lastModified).toISOString(),
    sourceKey: entry.sourceKey,
    resourceType: entry.resourceType,
    from: engineState.from,
    to: engineState.to,
  });

  assertValidSession(session, entry.file.size);
  entry.assetId = session.assetId;
  entry.trashedAt = session.trashedAt;

  if (session.complete) {
    await finishUploadEntry(entry, session, "duplicate");
    return;
  }

  entry.state = "uploading";
  entry.progress = entry.file.size ? 0.05 + (0.9 * session.offset) / entry.file.size : 0.95;
  broadcastState();

  let offset = session.offset;
  let retryCount = 0;

  while (offset < entry.file.size) {
    if (engineState.paused) {
      entry.state = "waiting";
      broadcastState();
      return;
    }
    try {
      const { status, payload } = await sendUploadChunk(entry, hash, offset, session.chunkSize);
      if (status === 409 && typeof payload.offset === "number") {
        if (
          !Number.isInteger(payload.offset) ||
          payload.offset < 0 ||
          payload.offset > entry.file.size
        ) {
          throw new Error("服务器返回了无效的续传位置");
        }
        offset = payload.offset;
        continue;
      }
      if (status < 200 || status >= 300) {
        throw new HttpServiceError(
          payload.error ||
            (status === 401 ? "请返回门户重新登录" : `上传失败 (${status})`),
          status,
          payload,
        );
      }
      if (
        typeof payload.offset !== "number" ||
        !Number.isInteger(payload.offset) ||
        payload.offset <= offset ||
        payload.offset > entry.file.size
      ) {
        throw new Error("服务器未确认已接收的分片");
      }
      offset = payload.offset;
      retryCount = 0;
      entry.progress = 0.05 + (0.9 * offset) / entry.file.size;
      broadcastThrottled();
    } catch (err) {
      if (isPurgedOriginalError(err)) throw err;
      if (++retryCount > 3) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** retryCount));
      session = await requestJson<ServerUploadSession>(`uploads/${hash}`);
      assertValidSession(session, entry.file.size);
      offset = session.offset;
      if (session.complete) break;
    }
  }

  entry.state = "verifying";
  entry.progress = 0.95;
  broadcastState();
  const commitResult = await requestJson<{
    filtered?: boolean;
    assetId?: string;
    trashed?: boolean;
    trashedAt?: string;
    status?: string;
  }>(`uploads/${hash}/complete`, {});

  await finishUploadEntry(entry, commitResult, "done");
}

async function withUploadHash(
  hash: string,
  pending: Map<string, Promise<void>>,
  transfer: () => Promise<void>,
): Promise<void> {
  while (pending.has(hash)) await pending.get(hash);
  let release!: () => void;
  pending.set(hash, new Promise<void>((resolve) => { release = resolve; }));
  try {
    await transfer();
  } finally {
    pending.delete(hash);
    release();
  }
}

function failUploadEntry(entry: UploadQueueEntry, err: unknown): void {
  const purged = isPurgedOriginalError(err);
  entry.state = purged ? "skipped" : "error";
  entry.error = purged
    ? "已永久删除，不会重新导入"
    : err instanceof Error
      ? err.message
      : String(err);
  if (purged) entry.progress = 1;
  broadcastState();
}

async function resolvePendingAlbumAdditions(): Promise<void> {
  while (!engineState.paused) {
    const pending = engineState.items.filter((x) => x.state === "adding");
    if (!pending.length) return;
    for (const entry of pending) {
      if (engineState.paused) return;
      try {
        const status = await requestJson<ServerUploadSession>(`uploads/${entry.hash}`);
        if (!status.complete) throw new Error("原件未完成保存，请重试上传");
        await finishUploadEntry(entry, status, entry.completionState || "done");
      } catch (err) {
        failUploadEntry(entry, err);
      }
    }
    if (engineState.items.some((x) => x.state === "adding")) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

async function driveUploadLoop(): Promise<void> {
  if (workerLoopActive || engineState.paused) return;
  workerLoopActive = true;
  engineState.running = true;
  broadcastState();

  let wakeSentinel: WakeLockSentinel | undefined;
  try {
    wakeSentinel = await navigator.wakeLock?.request("screen");
  } catch {
    /* Optional browser wake lock */
  }

  const prefetchedMap = new Map<string, Promise<{ date: Date; hash: string }>>();
  const assigned = new Set<string>();
  const pendingHashes = new Map<string, Promise<void>>();
  const startPrep = (entry: UploadQueueEntry) => {
    const task = prepareUploadEntry(entry);
    task.catch(() => {});
    prefetchedMap.set(entry.id, task);
    return task;
  };
  let albumAdditions: Promise<void> | undefined;
  const startAlbumAdditions = () => {
    if (albumAdditions || !engineState.items.some((x) => x.state === "adding")) return;
    // Resolve published items while subsequent originals are still transferring.
    albumAdditions = resolvePendingAlbumAdditions().finally(() => {
      albumAdditions = undefined;
    });
  };

  try {
    await Promise.all(Array.from({ length: 2 }, async () => {
      while (!engineState.paused) {
        startAlbumAdditions();
        const current = engineState.items.find(
          (x) => !assigned.has(x.id) && (x.state === "waiting" || prefetchedMap.has(x.id)),
        );
        if (!current) {
          if (assigned.size) {
            // A free lane also picks up files added while its peer is busy.
            await new Promise<void>((resolve) => queueWaiters.add(resolve));
            continue;
          }
          if (!albumAdditions) break;
          await albumAdditions;
          continue;
        }
        assigned.add(current.id);
        try {
          if (isLivpFile(current.file)) {
            await expandLivpEntry(current);
            continue;
          }
          const currentPrep = prefetchedMap.get(current.id) || startPrep(current);
          const { hash } = await currentPrep;
          const following = engineState.items.find(
            (candidate) => !assigned.has(candidate.id) && candidate.state === "waiting" && !isLivpFile(candidate.file),
          );
          if (following && !engineState.paused) {
            startPrep(following);
          }
          // The next identical file prepares its session after publication, not during it.
          await withUploadHash(hash, pendingHashes, () => transferEntry(current, currentPrep));
        } catch (err) {
          failUploadEntry(current, err);
        } finally {
          prefetchedMap.delete(current.id);
          assigned.delete(current.id);
          broadcastState();
        }
      }
    }));
  } finally {
    await albumAdditions;
    await Promise.allSettled(prefetchedMap.values());
    for (const id of prefetchedMap.keys()) {
      const item = engineState.items.find((x) => x.id === id);
      if (item?.state === "reading") item.state = "waiting";
    }
    workerLoopActive = false;
    engineState.running = false;
    await wakeSentinel?.release();
    broadcastState();
    if (engineState.items.some((x) => x.state === "waiting" || x.state === "adding")) {
      void driveUploadLoop();
    }
  }
}

async function walkDirectory(dir: WatchableDirectoryHandle, prefix = ""): Promise<File[]> {
  const collected: File[] = [];
  for await (const handle of dir.values()) {
    if (handle.kind === "file") {
      const file = await (handle as FileSystemFileHandle).getFile();
      Object.defineProperty(file, "webkitRelativePath", {
        value: prefix + handle.name,
      });
      if (SUPPORTED_MEDIA_EXT.test(file.name)) {
        collected.push(file);
      }
    } else {
      collected.push(
        ...(await walkDirectory(handle as WatchableDirectoryHandle, `${prefix}${handle.name}/`)),
      );
    }
  }
  return collected;
}

async function scanWatchedDirectory(): Promise<void> {
  if (!watchedDirHandle || engineState.scanning) return;
  engineState.scanning = true;
  engineState.error = "";
  broadcastState();
  try {
    enqueueUploadFiles(await walkDirectory(watchedDirHandle));
  } catch (err) {
    engineState.error = err instanceof Error ? err.message : String(err);
    stopDirectoryWatch();
  } finally {
    engineState.scanning = false;
    broadcastState();
  }
}

function openSourceDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("aura-upload-sources", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("sources");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function persistDirectoryHandle(dir: WatchableDirectoryHandle): Promise<void> {
  const database = await openSourceDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction("sources", "readwrite");
    tx.objectStore("sources").put(dir, "directory");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  database.close();
}

export async function startDirectoryWatch(reconnectSaved = false): Promise<void> {
  try {
    let targetDir: WatchableDirectoryHandle | undefined;
    if (reconnectSaved) {
      const database = await openSourceDatabase();
      targetDir = await new Promise<WatchableDirectoryHandle>((resolve, reject) => {
        const getReq = database.transaction("sources").objectStore("sources").get("directory");
        getReq.onsuccess = () => resolve(getReq.result);
        getReq.onerror = () => reject(getReq.error);
      });
      database.close();
      if (!targetDir) throw new Error("还没有保存的文件夹");
      if ((await targetDir.requestPermission({ mode: "read" })) !== "granted") {
        throw new Error("需要允许读取此文件夹");
      }
    } else {
      const picker = (
        window as unknown as { showDirectoryPicker?: () => Promise<WatchableDirectoryHandle> }
      ).showDirectoryPicker;
      if (!picker) {
        throw new Error("此浏览器不支持持续读取文件夹，请使用 Chrome 或 Apple 客户端");
      }
      targetDir = await picker();
      await persistDirectoryHandle(targetDir);
    }

    stopDirectoryWatch();
    watchedDirHandle = targetDir;
    engineState.sourceName = targetDir.name;
    engineState.watching = true;
    broadcastState();
    await scanWatchedDirectory();
    watchIntervalId = window.setInterval(scanWatchedDirectory, 30000);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
    engineState.error = err instanceof Error ? err.message : String(err);
    broadcastState();
  }
}

window.addEventListener("online", () => {
  if (engineState.items.some((x) => x.state === "error")) {
    resumeUploads();
  }
});

window.addEventListener("beforeunload", (e) => {
  if (workerLoopActive) {
    e.preventDefault();
  }
});
