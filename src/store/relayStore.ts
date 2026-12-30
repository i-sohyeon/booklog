import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import type { Book } from '@/types/book';
import { SAMPLE_CATALOG } from '@/mocks/catalog';
import { toBookRow } from '@/services/cloudSync';
import { ensureBooks } from './cloudStore';

/**
 * 릴레이 독서 토론 (서버 저장, 참여자만 볼 수 있음).
 * 방 만들기·참여·시작·바통 넘기기는 모두 서버 함수(supabase/migrations/004_relay.sql)로 해서
 * 차례·정원 규칙을 서버가 지킵니다.
 */
export type RelayStatus = 'waiting' | 'active' | 'done';
/** 토론 방식: 감상형(소설·에세이) / 공부형(경제·인문·과학 — 바통마다 질문 카드) */
export type RelayMode = 'talk' | 'study';
export type RelaySkipReason = 'timeout' | 'member' | 'host';
/** 멤버 반응 (015): 👍 좋아요 · 💡 새로워요 · ❤️ 공감해요 */
export type RelayReactionKind = 'like' | 'idea' | 'heart';
export const REACTIONS: { kind: RelayReactionKind; emoji: string; label: string }[] = [
  { kind: 'like', emoji: '👍', label: '좋아요' },
  { kind: 'idea', emoji: '💡', label: '새로워요' },
  { kind: 'heart', emoji: '❤️', label: '공감해요' },
];
export interface RelayReaction {
  postId: string;
  userId: string;
  kind: RelayReactionKind;
}

/** 함께 만드는 용어장 (008_relay_study.sql) */
export interface RelayTerm {
  id: string;
  userId: string;
  term: string;
  meaning: string;
  createdAt: string;
}

export interface RelayMember {
  userId: string;
  seat: number;
}

export interface RelayPost {
  id: string;
  userId: string;
  turn: number;
  /** 몇 바퀴째 바통인지 (005 이전 기록은 없을 수 있음) */
  lap?: number;
  /** 넘어간 차례 (글 없음) */
  skipped: boolean;
  /** 넘긴 이유 (013 이후): 시간 초과 자동 · 멤버가 넘김 · 방장이 넘김. 없으면 예전 기록(방장) */
  skipReason?: RelaySkipReason;
  /** 넘긴 사람 (자동이면 없음) */
  skippedBy?: string;
  body: string;
  question?: string;
  createdAt: string;
}

export interface Relay {
  id: string;
  hostId: string;
  bookId: string;
  title: string;
  code: string;
  status: RelayStatus;
  /** 008 이전 서버면 항상 감상형 */
  mode: RelayMode;
  rounds: number;
  turnHours: number;
  turn: number;
  /** 지금 차례인 자리 (005_relay_join_anytime.sql 이후) */
  currentSeat?: number;
  /** 지금 몇 바퀴째 */
  lap?: number;
  turnStartedAt?: string;
  /** 이 시각 전에는 시간 초과로 넘기지 않음 (013 적용 때 진행 중이던 릴레이의 24시간 유예) */
  graceUntil?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  members: RelayMember[];
}

export interface RelayDetail extends Relay {
  posts: RelayPost[];
  /** 공부형만 불러옴 */
  terms: RelayTerm[];
  /** 멤버 반응 (015 이전 서버면 빈 배열) */
  reactions: RelayReaction[];
}

type RelayRow = {
  id: string;
  host_id: string;
  book_id: string;
  title: string;
  code: string;
  status: RelayStatus;
  mode?: RelayMode;
  rounds: number;
  turn_hours: number;
  turn: number;
  current_seat?: number;
  lap?: number;
  turn_started_at: string | null;
  timeout_grace_until?: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  relay_members?: { user_id: string; seat: number }[];
};

const fromRow = (r: RelayRow): Relay => ({
  id: r.id,
  hostId: r.host_id,
  bookId: r.book_id,
  title: r.title,
  code: r.code,
  status: r.status,
  mode: r.mode === 'study' ? 'study' : 'talk',
  rounds: r.rounds,
  turnHours: r.turn_hours,
  turn: r.turn,
  currentSeat: r.current_seat,
  lap: r.lap,
  turnStartedAt: r.turn_started_at ?? undefined,
  graceUntil: r.timeout_grace_until ?? undefined,
  createdAt: r.created_at,
  startedAt: r.started_at ?? undefined,
  finishedAt: r.finished_at ?? undefined,
  members: (r.relay_members ?? []).map((m) => ({ userId: m.user_id, seat: m.seat })).sort((a, b) => a.seat - b.seat),
});

/**
 * 지금 차례 정보.
 * 진행 중에 사람이 들어올 수 있어서, 차례는 서버가 저장한 자리(currentSeat)·바퀴(lap)를 씀.
 * (005 실행 전 서버면 예전처럼 바통 수로 계산)
 */
export function turnInfo(r: Pick<Relay, 'turn' | 'rounds' | 'members' | 'turnStartedAt' | 'turnHours' | 'status' | 'currentSeat' | 'lap'>) {
  const n = Math.max(1, r.members.length);
  const seat = r.currentSeat ?? r.turn % n;
  const lap = r.lap ?? Math.min(r.rounds, Math.floor(r.turn / n) + 1);
  const current = r.status === 'active' ? r.members.find((m) => m.seat === seat) : undefined;
  // 전체 바통 수 = 지금까지 + 남은 것 (중간에 사람이 늘면 함께 늘어남)
  const remaining = r.status === 'active' ? (r.rounds - lap) * n + (n - seat) : 0;
  const total = r.status === 'waiting' ? r.rounds * n : r.turn + remaining;
  const deadline = r.turnStartedAt ? new Date(new Date(r.turnStartedAt).getTime() + r.turnHours * 3600_000) : undefined;
  return { total, current, lap, deadline, last: r.status === 'active' && remaining === 1 };
}

/** 자동 넘김: 마감 1시간 뒤 (서버와 같은 규칙, 013) */
export const AUTO_PASS_AFTER_MS = 3600_000;
/** 마감 임박: 1시간 이내 */
export const DUE_SOON_MS = 3600_000;

export type TurnPhase = 'normal' | 'soon' | 'overdue' | 'auto' | 'grace';

/**
 * 지금 차례의 마감 · 자동 넘김 시각과 상태 (서버 013 의 relay_due_at 과 같은 계산).
 * now 는 서버 시각에 맞춘 값(clockOffset 반영)을 넘겨요.
 * - 마감 = max(차례 시작 + 한 사람당 시간, 유예 시각)
 * - grace: 유예 시각이 원래 마감보다 늦고 아직 유예 중 → 방장만 넘길 수 있음
 */
export function turnTiming(r: Pick<Relay, 'turnStartedAt' | 'turnHours' | 'graceUntil' | 'status'>, now: number) {
  if (r.status !== 'active' || !r.turnStartedAt) return undefined;
  const base = new Date(r.turnStartedAt).getTime() + r.turnHours * 3600_000;
  const grace = r.graceUntil ? new Date(r.graceUntil).getTime() : -Infinity;
  const due = Math.max(base, grace);
  const autoAt = due + AUTO_PASS_AFTER_MS;
  const phase: TurnPhase =
    grace > base && now <= grace ? 'grace' : now > autoAt ? 'auto' : now > due ? 'overdue' : due - now <= DUE_SOON_MS ? 'soon' : 'normal';
  return { due, autoAt, phase };
}

/** 쓰던 차례가 이미 넘어갔을 때 (013: post_relay 가 TURN_MOVED) */
export class TurnMovedError extends Error {
  constructor() {
    super('차례가 넘어갔어요');
    this.name = 'TurnMovedError';
  }
}

/** 서버에 함수가 아직 없음 (013 미적용) */
function isMissingFunction(e: unknown) {
  const err = e as { code?: string; message?: string } | null;
  return err?.code === 'PGRST202' || err?.code === '42883' || /could not find the function|does not exist/i.test(err?.message ?? '');
}
/** 표가 아직 없음 (015 미적용) */
function isMissingTable(e: unknown) {
  const err = e as { code?: string; message?: string } | null;
  return err?.code === 'PGRST205' || err?.code === '42P01' || /could not find the table|does not exist/i.test(err?.message ?? '');
}
function isTurnMoved(e: unknown) {
  const err = e as { code?: string; message?: string } | null;
  return err?.code === 'BLR01' || /^TURN_MOVED/.test(err?.message ?? '');
}

export type PassResult = 'passed' | 'not_due' | 'already_moved' | 'inactive';

type TermRow = { id: string; user_id: string; term: string; meaning: string; created_at: string };
const fromTermRow = (t: TermRow): RelayTerm => ({ id: t.id, userId: t.user_id, term: t.term, meaning: t.meaning, createdAt: t.created_at });

/** 서버 오류 메시지 → 사람이 읽을 문장 (서버 함수가 이미 한국어로 알려 줌) */
export function relayError(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
  if (/[가-힣]/.test(msg)) return msg;
  if (/relay_terms_unique|duplicate key/i.test(msg)) return '이미 용어장에 있는 용어예요.';
  if (/relay|function|does not exist|schema cache/i.test(msg)) return '릴레이 기능을 준비 중이에요. 잠시 후 다시 시도해 주세요.';
  return '잠시 후 다시 시도해 주세요.';
}

function db() {
  if (!supabase) throw new Error('로그인이 필요해요');
  return supabase;
}

interface RelayState {
  list: Relay[];
  listStatus: 'idle' | 'loading' | 'ready' | 'error';
  listError?: string;
  details: Record<string, RelayDetail>;
  loadList: () => Promise<void>;
  loadDetail: (id: string) => Promise<RelayDetail | null>;
  create: (input: { book: Book; title: string; rounds: number; turnHours: number; mode: RelayMode }) => Promise<string>;
  join: (code: string) => Promise<string>;
  start: (id: string) => Promise<void>;
  leave: (id: string) => Promise<void>;
  /** 013 시간 초과 기능을 서버가 지원하는지 (처음 확인 전 unknown) */
  timeoutApi: 'unknown' | 'yes' | 'no';
  /** 015 반응 기능을 서버가 지원하는지 */
  reactionsApi: 'unknown' | 'yes' | 'no';
  /** 반응 달기 · 바꾸기 · 취소(null). 화면에 먼저 반영하고, 실패하면 되돌림 */
  react: (id: string, postId: string, kind: RelayReactionKind | null) => Promise<void>;
  /** 서버 시각 - 이 기기 시각 (ms). 마감 판단을 서버 시각 기준으로 */
  clockOffset: number;
  /** 글 쓰기. turn: 쓰기 시작한 차례 번호 — 그새 넘어갔으면 TurnMovedError */
  post: (id: string, body: string, question: string, turn: number) => Promise<void>;
  /** 방장 넘기기 (같은 차례 요청은 한 번만) */
  skip: (id: string, turn: number) => Promise<PassResult>;
  /** 마감 뒤 다른 멤버가 바통 넘기기 */
  pass: (id: string, turn: number) => Promise<PassResult>;
  /** 방을 열 때 · 주기적으로: 자동 넘김 시각이 지났으면 서버가 한 차례 넘김. 넘겼으면 true */
  checkTimeout: (id: string, turn: number) => Promise<boolean>;
  /** 방장: 시작 전 바퀴 수·한 사람당 시간 바꾸기 */
  updateSettings: (id: string, rounds: number, turnHours: number) => Promise<void>;
  /** 방장: 멤버 내보내기 (다시 들어올 수 없음) */
  kick: (id: string, userId: string) => Promise<void>;
  /** 용어장: 추가·고치기(쓴 사람만)·지우기(쓴 사람만) */
  addTerm: (id: string, term: string, meaning: string) => Promise<void>;
  updateTerm: (id: string, termId: string, term: string, meaning: string) => Promise<void>;
  removeTerm: (id: string, termId: string) => Promise<void>;
  clear: () => void;
}

export const useRelayStore = create<RelayState>()((set, get) => ({
  list: [],
  listStatus: 'idle',
  details: {},
  timeoutApi: 'unknown',
  reactionsApi: 'unknown',
  clockOffset: 0,

  loadList: async () => {
    if (!supabase) return;
    set({ listStatus: get().list.length ? 'ready' : 'loading', listError: undefined });
    const { data, error } = await supabase.from('relays').select('*, relay_members(user_id, seat)').order('created_at', { ascending: false }).limit(100);
    if (error) {
      set({ listStatus: 'error', listError: relayError(error) });
      return;
    }
    const list = (data as RelayRow[]).map(fromRow);
    set({ list, listStatus: 'ready' });
    await ensureBooks(list.map((r) => r.bookId));
  },

  loadDetail: async (id) => {
    const client = db();
    const [relay, posts] = await Promise.all([
      client.from('relays').select('*, relay_members(user_id, seat)').eq('id', id).maybeSingle(),
      client.from('relay_posts').select('*').eq('relay_id', id).order('turn', { ascending: true }),
    ]);
    if (relay.error) throw relay.error;
    if (!relay.data) return null;
    if (posts.error) throw posts.error;
    const base = fromRow(relay.data as RelayRow);
    // 반응: 표가 없는 서버(015 이전)면 조용히 빈 배열
    let reactions: RelayReaction[] = [];
    if (get().reactionsApi !== 'no') {
      const rx = await client.from('relay_reactions').select('post_id, user_id, kind').eq('relay_id', id);
      if (rx.error) {
        if (isMissingTable(rx.error)) set({ reactionsApi: 'no' });
        else throw rx.error;
      } else {
        set({ reactionsApi: 'yes' });
        reactions = (rx.data as { post_id: string; user_id: string; kind: RelayReactionKind }[]).map((r) => ({ postId: r.post_id, userId: r.user_id, kind: r.kind }));
      }
    }
    let terms: RelayTerm[] = [];
    if (base.mode === 'study') {
      const t = await client.from('relay_terms').select('id, user_id, term, meaning, created_at').eq('relay_id', id).order('created_at', { ascending: true });
      if (t.error) throw t.error;
      terms = (t.data as TermRow[]).map(fromTermRow);
    }
    const detail: RelayDetail = {
      ...base,
      terms,
      reactions,
      posts: (
        posts.data as {
          id: string;
          user_id: string;
          turn: number;
          lap?: number | null;
          skipped?: boolean;
          skip_reason?: RelaySkipReason | null;
          skipped_by?: string | null;
          body: string | null;
          question: string | null;
          created_at: string;
        }[]
      ).map((p) => ({
        id: p.id,
        userId: p.user_id,
        turn: p.turn,
        lap: p.lap ?? undefined,
        skipped: Boolean(p.skipped),
        skipReason: p.skip_reason ?? undefined,
        skippedBy: p.skipped_by ?? undefined,
        body: p.body ?? '',
        question: p.question ?? undefined,
        createdAt: p.created_at,
      })),
    };
    set((s) => ({ details: { ...s.details, [id]: detail } }));
    await ensureBooks([detail.bookId]);
    return detail;
  },

  create: async ({ book, title, rounds, turnHours, mode }) => {
    const client = db();
    // 도서 API에서 고른 책이면 다른 참여자도 볼 수 있게 서버 books 에 저장
    if (!SAMPLE_CATALOG.some((b) => b.id === book.id)) await client.from('books').upsert(toBookRow(book));
    // 감상형은 예전 함수 그대로 (008 실행 전 서버에서도 동작), 공부형만 방식을 함께 보냄
    const args = { p_book_id: book.id, p_title: title, p_rounds: rounds, p_turn_hours: turnHours };
    const { data, error } = await client.rpc('create_relay', mode === 'study' ? { ...args, p_mode: mode } : args);
    if (error) throw error;
    const id = (data as RelayRow).id;
    void get().loadList();
    return id;
  },

  join: async (code) => {
    const { data, error } = await db().rpc('join_relay', { p_code: code });
    if (error) throw error;
    void get().loadList();
    return data as string;
  },

  start: async (id) => {
    const { error } = await db().rpc('start_relay', { p_id: id });
    if (error) throw error;
    await get().loadDetail(id);
  },

  leave: async (id) => {
    const { error } = await db().rpc('leave_relay', { p_id: id });
    if (error) throw error;
    set((s) => {
      const details = { ...s.details };
      delete details[id];
      return { details, list: s.list.filter((r) => r.id !== id) };
    });
  },

  post: async (id, body, question, turn) => {
    const client = db();
    const legacy = () => client.rpc('post_relay', { p_id: id, p_body: body, p_question: question });
    let { error } = get().timeoutApi === 'no' ? await legacy() : await client.rpc('post_relay', { p_id: id, p_body: body, p_question: question, p_turn: turn });
    if (error && isMissingFunction(error)) {
      set({ timeoutApi: 'no' });
      ({ error } = await legacy());
    }
    if (error && isTurnMoved(error)) {
      await get().loadDetail(id);
      throw new TurnMovedError();
    }
    if (error) throw error;
    await get().loadDetail(id);
  },

  skip: async (id, turn) => {
    const client = db();
    if (get().timeoutApi !== 'no') {
      const { data, error } = await client.rpc('skip_relay_turn', { p_id: id, p_turn: turn });
      if (!error) {
        await get().loadDetail(id);
        return ((data as { result?: PassResult } | null)?.result ?? 'passed') as PassResult;
      }
      if (!isMissingFunction(error)) throw error;
      set({ timeoutApi: 'no' });
    }
    const { error } = await client.rpc('skip_relay_turn', { p_id: id });
    if (error) throw error;
    await get().loadDetail(id);
    return 'passed';
  },

  pass: async (id, turn) => {
    const { data, error } = await db().rpc('pass_relay_turn', { p_id: id, p_turn: turn });
    if (error) {
      if (isMissingFunction(error)) set({ timeoutApi: 'no' });
      throw error;
    }
    const res = data as { result: PassResult; now?: string };
    if (res.now) set({ clockOffset: new Date(res.now).getTime() - Date.now() });
    await get().loadDetail(id);
    return res.result;
  },

  checkTimeout: async (id, turn) => {
    if (!supabase || get().timeoutApi === 'no') return false;
    const { data, error } = await supabase.rpc('check_relay_timeout', { p_id: id, p_turn: turn });
    if (error) {
      if (isMissingFunction(error)) set({ timeoutApi: 'no' });
      return false; // 확인 실패는 화면을 막지 않음 (다음 확인 때 다시)
    }
    const res = data as { result: string; now?: string };
    set({ timeoutApi: 'yes', ...(res.now ? { clockOffset: new Date(res.now).getTime() - Date.now() } : {}) });
    if (res.result === 'skipped' || res.result === 'already_moved') {
      await get().loadDetail(id);
      return res.result === 'skipped';
    }
    return false;
  },

  react: async (id, postId, kind) => {
    const client = db();
    const { data: auth } = await client.auth.getSession();
    const me = auth.session?.user.id;
    if (!me) throw new Error('로그인이 필요해요');
    const apply = (list: RelayReaction[]) => [...list.filter((r) => !(r.postId === postId && r.userId === me)), ...(kind ? [{ postId, userId: me, kind }] : [])];
    const before = get().details[id]?.reactions ?? [];
    set((s) => (s.details[id] ? { details: { ...s.details, [id]: { ...s.details[id], reactions: apply(before) } } } : s));
    const { error } = await client.rpc('set_relay_reaction', { p_post: postId, p_kind: kind });
    if (error) {
      set((s) => (s.details[id] ? { details: { ...s.details, [id]: { ...s.details[id], reactions: before } } } : s));
      throw error;
    }
  },

  updateSettings: async (id, rounds, turnHours) => {
    const { error } = await db().rpc('update_relay_settings', { p_id: id, p_rounds: rounds, p_turn_hours: turnHours });
    if (error) throw error;
    await get().loadDetail(id);
  },

  kick: async (id, userId) => {
    const { error } = await db().rpc('kick_relay_member', { p_id: id, p_user_id: userId });
    if (error) throw error;
    await get().loadDetail(id);
  },

  addTerm: async (id, term, meaning) => {
    const client = db();
    const { data: auth } = await client.auth.getSession();
    const uid = auth.session?.user.id;
    if (!uid) throw new Error('로그인이 필요해요');
    const { error } = await client.from('relay_terms').insert({ relay_id: id, user_id: uid, term: term.trim(), meaning: meaning.trim() });
    if (error) throw error;
    await get().loadDetail(id);
  },

  updateTerm: async (id, termId, term, meaning) => {
    const { error } = await db()
      .from('relay_terms')
      .update({ term: term.trim(), meaning: meaning.trim(), updated_at: new Date().toISOString() })
      .eq('id', termId);
    if (error) throw error;
    await get().loadDetail(id);
  },

  removeTerm: async (id, termId) => {
    const { error } = await db().from('relay_terms').delete().eq('id', termId);
    if (error) throw error;
    await get().loadDetail(id);
  },

  clear: () => set({ list: [], listStatus: 'idle', details: {}, timeoutApi: 'unknown', reactionsApi: 'unknown', clockOffset: 0 }),
}));
