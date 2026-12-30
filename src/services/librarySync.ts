import { useSyncExternalStore } from 'react';
import type { LibraryEntry } from '@/types/book';
import { supabase } from '@/lib/supabase';
import { useLibraryStore, type LibraryState } from '@/store/libraryStore';
import { useSocialStore } from '@/store/socialStore';
import { isDemoUser } from '@/config/demoAccounts';
import { downloadLibrary, toBookRow, toEntryRow } from './cloudSync';

/**
 * 로그인한 동안 서재를 계정(Supabase)에 자동 저장합니다.
 *
 * - 로그인 직후: 계정 서재를 내려받아 이 기기 기록과 합칩니다(책마다 더 최근에 고친 쪽).
 *   · 이 기기 기록이 같은 계정 것이거나 로그인 전에 쓴 기록이면 합쳐서 올립니다.
 *   · 샘플 서재이거나 다른 계정이 쓰던 기기면 계정 서재로 바꿉니다(섞이지 않게).
 * - 그 뒤로는 기록이 바뀔 때마다 0.8초 모아서 바뀐 책만 올리고, 지운 책은 계정에서도 지웁니다.
 * - 앱이 다시 화면에 보이면(15초 간격) 계정 서재를 다시 받아 다른 기기 변경을 반영합니다.
 * - 마지막으로 맞춘 상태를 기억해서, 다른 기기에서 뺀 책을 다시 올리지 않습니다.
 * - 문장 사진은 용량 때문에 이 기기에만 남습니다(텍스트 문장만 저장).
 */
export type SyncStatus = 'off' | 'loading' | 'saving' | 'saved' | 'error';

type Listener = (status: SyncStatus, error?: string) => void;
const listeners = new Set<Listener>();
let status: SyncStatus = 'off';
let lastError: string | undefined;

function setStatus(next: SyncStatus, error?: string) {
  status = next;
  lastError = error;
  listeners.forEach((l) => l(next, error));
}

export function getSyncStatus() {
  return { status, error: lastError };
}

export function onSyncStatus(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

let snapshot: { status: SyncStatus; error?: string } = { status, error: lastError };
/** 화면용: 자동 저장 상태 */
export function useSyncStatus() {
  return useSyncExternalStore(
    (cb) => onSyncStatus(cb),
    () => (snapshot.status === status && snapshot.error === lastError ? snapshot : (snapshot = { status, error: lastError })),
  );
}

const OWNER_KEY = 'booklog:library-owner';
const readOwner = () => {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
};
const writeOwner = (id: string) => {
  try {
    localStorage.setItem(OWNER_KEY, id);
  } catch {
    /* ignore */
  }
};

/** 같은 책이면 더 최근에 고친 기록을 쓰고, 기기에만 있는 문장 사진은 살립니다 */
function mergeEntry(local: LibraryEntry | undefined, server: LibraryEntry | undefined): LibraryEntry {
  if (!local) return server!;
  if (!server) return local;
  if (time(local.updatedAt) >= time(server.updatedAt)) return local;
  const photos = new Map((local.quotes ?? []).filter((q) => q.image).map((q) => [q.id, q.image]));
  if (!photos.size) return server;
  const quotes = (server.quotes ?? []).map((q) => (photos.has(q.id) ? { ...q, image: photos.get(q.id) } : q));
  const serverIds = new Set(quotes.map((q) => q.id));
  const photoOnly = (local.quotes ?? []).filter((q) => q.image && !q.text && !serverIds.has(q.id));
  return { ...server, quotes: [...quotes, ...photoOnly] };
}

/** 서버는 '…+00:00', 이 기기는 '…Z' 로 같은 시각을 다르게 적어서 숫자로 비교 */
const time = (iso: string) => Date.parse(iso) || 0;

/** 마지막으로 서버와 맞춘 상태: 책 id → 그때의 수정 시각(ms) */
export type SyncedMap = Record<string, number>;
const syncedKey = (userId: string) => `booklog:library-synced:${userId}`;
function readSynced(userId: string): SyncedMap {
  try {
    return JSON.parse(localStorage.getItem(syncedKey(userId)) ?? '{}') as SyncedMap;
  } catch {
    return {};
  }
}
function writeSynced(userId: string, entries: LibraryState['entries']) {
  const map: SyncedMap = Object.fromEntries(Object.values(entries).map((e) => [e.bookId, time(e.updatedAt)]));
  try {
    localStorage.setItem(syncedKey(userId), JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

/**
 * 이 기기 기록 · 서버 기록 · 마지막으로 맞춘 상태(synced)로 책마다 결과를 정합니다.
 * - 양쪽 다 있음: 더 최근에 고친 쪽 (이 기기가 더 최근이면 올림)
 * - 이 기기에만 있음: 마지막 동기화 뒤 그대로면 → 다른 기기에서 뺀 책이라 이 기기에서도 뺌,
 *   아니면(새로 담았거나 고침) → 올림
 * - 서버에만 있음: 마지막 동기화 뒤 그대로면 → 이 기기에서 뺐는데 아직 못 올린 것이라 서버에서도 뺌,
 *   아니면(다른 기기에서 담았거나 고침) → 받아옴
 * synced 가 비어 있으면(처음 · 예전 버전) 예전처럼 합치기만 합니다.
 */
export function reconcile(
  local: LibraryState['entries'],
  server: LibraryState['entries'],
  synced: SyncedMap,
): { entries: LibraryState['entries']; push: LibraryEntry[]; remove: string[] } {
  const entries: LibraryState['entries'] = {};
  const push: LibraryEntry[] = [];
  const remove: string[] = [];
  for (const id of new Set([...Object.keys(local), ...Object.keys(server)])) {
    const l = local[id];
    const s = server[id];
    const was = synced[id];
    if (l && s) {
      const merged = mergeEntry(l, s);
      entries[id] = merged;
      if (merged === l && time(l.updatedAt) > time(s.updatedAt)) push.push(l);
    } else if (l) {
      if (was !== undefined && was === time(l.updatedAt)) continue; // 다른 기기에서 뺌
      entries[id] = l;
      push.push(l);
    } else if (s) {
      if (was !== undefined && was === time(s.updatedAt)) {
        remove.push(id); // 이 기기에서 뺌(아직 못 올림)
        continue;
      }
      entries[id] = s;
    }
  }
  return { entries, push, remove };
}

let stop: (() => void) | null = null;
let flushNow: (() => Promise<void>) | null = null;
let activeUser: string | null = null;

/** 앱이 다시 화면에 보일 때 서버 서재를 다시 받는 최소 간격 */
const RESYNC_GAP_MS = 15_000;

export async function startLibrarySync(userId: string) {
  if (!supabase || activeUser === userId) return;
  stopLibrarySync();
  activeUser = userId;
  setStatus('loading');

  let baseline: LibraryState['entries'];
  try {
    const server = await downloadLibrary(userId);
    if (activeUser !== userId) return;
    const local = useLibraryStore.getState();
    const owner = readOwner();
    // 테스트 계정에는 이 기기의 게스트 기록을 섞지 않음
    const adoptLocal = local.dataSource === 'local' && (!owner || owner === userId) && !isDemoUser(userId);

    if (adoptLocal) {
      // 로그인 전에 쓴 게스트 기록(다른 주인 없음)은 synced 없이 합쳐서 올림
      const synced = owner === userId ? readSynced(userId) : {};
      const r = reconcile(local.entries, server.entries, synced);
      const books = { ...server.books, ...local.books };
      useLibraryStore.getState().replaceAll({ books, entries: r.entries });
      await push(userId, r.push.filter((e) => books[e.bookId]), r.remove);
    } else {
      useLibraryStore.getState().replaceAll(server);
    }
    // 이 기기에서 이 계정으로 처음 로그인: 샘플 친구·샘플 모임 참여가 내 것처럼 보이지 않게 비움
    if (owner !== userId) useSocialStore.getState().clearSampleRelations();
    writeOwner(userId);
    baseline = useLibraryStore.getState().entries;
    writeSynced(userId, baseline);
    setStatus('saved');
  } catch (e) {
    activeUser = null;
    setStatus('error', e instanceof Error ? e.message : String(e));
    return;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  let lastResync = Date.now();

  /** 바뀐 책만 올리기 */
  const doFlush = async () => {
    const state = useLibraryStore.getState();
    if (state.dataSource === 'sample' || activeUser !== userId) return;
    const current = state.entries;
    const changed = Object.values(current).filter((e) => baseline[e.bookId] !== e && state.books[e.bookId]);
    const removed = Object.keys(baseline).filter((id) => !current[id]);
    if (!changed.length && !removed.length) return;
    setStatus('saving');
    await push(userId, changed, removed);
    baseline = current;
    writeSynced(userId, current);
    setStatus('saved');
  };

  /** 다른 기기 · 브라우저에서 바뀐 서재 받아오기 (앱이 켜져 있는 동안) */
  const doResync = async () => {
    if (useLibraryStore.getState().dataSource === 'sample' || activeUser !== userId) return;
    const server = await downloadLibrary(userId);
    if (activeUser !== userId) return;
    // 내려받는 동안 이 기기에서 고친 것까지 포함해서 다시 읽음 (여기부터 끝까지 await 없이 한 번에)
    const local = useLibraryStore.getState();
    if (local.dataSource === 'sample') return;
    const r = reconcile(local.entries, server.entries, readSynced(userId));
    const books = { ...server.books, ...local.books };
    const same =
      Object.keys(r.entries).length === Object.keys(local.entries).length && Object.values(r.entries).every((e) => local.entries[e.bookId] === e);
    baseline = same ? local.entries : r.entries;
    if (!same) useLibraryStore.getState().replaceAll({ books, entries: r.entries });
    const toPush = r.push.filter((e) => books[e.bookId]);
    if (toPush.length || r.remove.length) {
      setStatus('saving');
      await push(userId, toPush, r.remove);
    }
    writeSynced(userId, baseline);
    setStatus('saved');
  };

  const run = (task: () => Promise<void>) => {
    running = running.then(async () => {
      try {
        await task();
      } catch (e) {
        setStatus('error', e instanceof Error ? e.message : String(e));
      }
    });
    return running;
  };

  const flush = () => {
    clearTimeout(timer);
    return run(doFlush);
  };
  flushNow = flush;

  const resyncSoon = () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastResync < RESYNC_GAP_MS) return;
    lastResync = Date.now();
    clearTimeout(timer);
    void run(async () => {
      await doFlush(); // 아직 안 올린 변경 먼저
      await doResync();
    });
  };

  const unsub = useLibraryStore.subscribe((s, prev) => {
    if (s.entries === prev.entries) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 800);
  });
  const onOnline = () => {
    void flush();
    resyncSoon();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', resyncSoon);
  window.addEventListener('focus', resyncSoon);

  stop = () => {
    clearTimeout(timer);
    unsub();
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', resyncSoon);
    window.removeEventListener('focus', resyncSoon);
  };
}

/** 로그아웃 직전: 아직 올리지 않은 변경을 바로 저장 */
export async function flushLibrarySync() {
  await flushNow?.();
}

export function stopLibrarySync() {
  stop?.();
  stop = null;
  flushNow = null;
  activeUser = null;
  setStatus('off');
}

async function push(userId: string, changed: LibraryEntry[], removed: string[]) {
  const db = supabase!;
  const books = useLibraryStore.getState().books;
  if (changed.length) {
    const bookRows = changed.map((e) => books[e.bookId]).filter(Boolean).map((b) => toBookRow(b!));
    const r1 = await db.from('books').upsert(bookRows);
    if (r1.error) throw new Error(r1.error.message);
    const r2 = await db.from('library_entries').upsert(changed.map((e) => toEntryRow(userId, e)));
    if (r2.error) throw new Error(r2.error.message);
  }
  if (removed.length) {
    const r3 = await db.from('library_entries').delete().eq('user_id', userId).in('book_id', removed);
    if (r3.error) throw new Error(r3.error.message);
  }
}

/**
 * 로그아웃 상태(게스트)가 되면 — 직접 로그아웃 · 자동 로그인 없이 새로고침하거나 다시 연 경우 모두 —
 * 이 기기의 서재와 개인 활동을 비웁니다. 남의 기록이나 샘플이 '내 것'처럼 보이지 않게 하기 위함입니다.
 * 계정 기록은 서버에 저장돼 있어 다시 로그인하면 그대로 불러옵니다.
 */
export function resetAfterSignOut() {
  const lib = useLibraryStore.getState();
  if (lib.dataSource === 'sample' || Object.keys(lib.entries).length) lib.clearAll();
  const social = useSocialStore.getState();
  social.reset();
  social.clearSampleRelations();
  try {
    localStorage.removeItem(OWNER_KEY);
  } catch {
    /* ignore */
  }
}
