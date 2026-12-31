import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AlarmClock, BookA, Copy, Crown, Pencil, Plus, Repeat, Send, Share2, Trash2, UserPlus } from 'lucide-react';
import { useBookLookup, useMemberLookup, useMyCloudId } from '@/hooks/useSocial';
import {
  REACTIONS,
  relayError,
  turnInfo,
  turnTiming,
  TurnMovedError,
  useRelayStore,
  type PassResult,
  type RelayDetail,
  type RelayPost,
  type RelayReaction,
  type RelayReactionKind,
  type RelayTerm,
  type TurnPhase,
} from '@/store/relayStore';
import { useCloudStore } from '@/store/cloudStore';
import { useAuthGate } from '@/store/loginGate';
import { GuestScreen } from '@/components/auth/LoginPrompt';
import { Page, PageHeader } from '@/components/layout/Page';
import { Avatar, BookCover, Button, EmptyState, IconButton, SegmentedControl, Sheet, LoadingRegion, Skeleton, Tabs, TextArea, TextField, useToast, Card } from '@/components/ui';
import { formatRelative } from '@/lib/date';
import { paths } from '@/routes/paths';
import { cn } from '@/lib/cn';
import styles from './Relay.module.scss';
import { HOUR_OPTIONS, ROUND_OPTIONS, STUDY_STEPS, studyStep, toHours, toRounds, type Hours, type Rounds } from './relayOptions';

/** 남은 시간 한 줄 */
function leftText(ms: number) {
  const h = Math.floor(ms / 3600_000);
  if (h >= 24) return `${Math.floor(h / 24)}일 ${h % 24}시간`;
  if (h >= 1) return `${h}시간 ${Math.floor((ms % 3600_000) / 60_000)}분`;
  return `${Math.max(1, Math.ceil(ms / 60_000))}분`;
}

/** 시각 표시: 오늘이면 '오후 3:20', 아니면 '12월 31일 오후 3:20' */
function clockText(ms: number) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.getMonth() + 1}월 ${d.getDate()}일 ${time}`;
}

type Timing = NonNullable<ReturnType<typeof turnTiming>>;

/**
 * 지금 차례 상태 문장 (색만으로 구분하지 않게 글로). 013 이 없는 서버면 예전처럼 남은 시간만.
 * - 자동 넘김 '가능 시점'과 실제로 넘어간 시각(기록)은 따로 보여 줌
 */
function phaseText(t: Timing | undefined, now: number, mine: boolean, timeoutOn: boolean): { label: string; detail?: string } {
  if (!t) return { label: '' };
  if (!timeoutOn) return { label: now > t.due ? '마감 시간이 지났어요' : `마감까지 ${leftText(t.due - now)}` };
  switch (t.phase) {
    case 'grace':
      return {
        label: `유예 중 · ${clockText(t.due)}까지`,
        detail: mine
          ? `새 시간 규칙 전부터 진행하던 릴레이라 ${clockText(t.due)}까지 여유 있게 써 주세요.`
          : `새 시간 규칙 전부터 진행하던 릴레이라 ${clockText(t.due)}까지는 방장만 차례를 넘길 수 있어요.`,
      };
    case 'normal':
      return { label: `마감까지 ${leftText(t.due - now)}`, detail: `마감 ${clockText(t.due)}` };
    case 'soon':
      return { label: `마감 임박 · ${leftText(t.due - now)} 남았어요`, detail: `마감 ${clockText(t.due)}` };
    case 'overdue':
      return {
        label: '마감 시간이 지났어요',
        detail: mine
          ? `바통이 넘어가기 전까지는 쓸 수 있어요. ${clockText(t.autoAt)}부터 자동으로 다음 사람에게 넘어가요.`
          : `${clockText(t.autoAt)}부터 자동으로 넘어가요. 그 전에 다음 사람에게 바통을 넘길 수 있어요.`,
      };
    case 'auto':
      return { label: '자동 넘김 시간이 지났어요', detail: '방을 연 멤버가 있으면 다음 사람에게 바로 넘어가요.' };
  }
}

/**
 * 멤버 반응 (015): 글 하나에 한 사람이 한 번. 같은 걸 다시 누르면 취소, 다른 걸 누르면 바꿈.
 * 내 글에는 누를 수 없고 받은 수만 보여 줘요.
 */
function ReactionBar({ relayId, post, reactions, me }: { relayId: string; post: RelayPost; reactions: RelayReaction[]; me: string | null }) {
  const react = useRelayStore((s) => s.react);
  const showToast = useToast((s) => s.show);
  const [busy, setBusy] = useState(false);
  const forPost = reactions.filter((r) => r.postId === post.id);
  const mineKind = forPost.find((r) => r.userId === me)?.kind;
  const own = post.userId === me;
  const count = (k: RelayReactionKind) => forPost.filter((r) => r.kind === k).length;
  if (own && forPost.length === 0) return null;

  const toggle = async (k: RelayReactionKind) => {
    if (busy) return;
    setBusy(true);
    try {
      await react(relayId, post.id, mineKind === k ? null : k);
    } catch (err) {
      showToast(relayError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.reactions} role="group" aria-label={own ? '내 글이 받은 반응' : '반응 남기기'}>
      {REACTIONS.map(({ kind, emoji, label }) => {
        const n = count(kind);
        if (own)
          return n > 0 ? (
            <span key={kind} className={cn(styles.reaction, styles.reactionStatic)} aria-label={`${label} ${n}명`}>
              <span aria-hidden>{emoji}</span>
              <span aria-hidden>{n}</span>
            </span>
          ) : null;
        return (
          <button
            key={kind}
            type="button"
            className={styles.reaction}
            aria-pressed={mineKind === kind}
            aria-label={`${label}${n ? ` ${n}명` : ''}`}
            onClick={() => toggle(kind)}
          >
            <span aria-hidden>{emoji}</span>
            {n > 0 && <span aria-hidden>{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** 넘어간 차례 기록 문장 */
function skipText(p: RelayPost, nameOf: (id: string) => string) {
  if (p.skipReason === 'timeout') return '⏰ 시간 초과로 넘어갔어요';
  if (p.skipReason === 'member') return `${p.skippedBy ? nameOf(p.skippedBy) : '멤버'}님이 바통을 넘겼어요`;
  return '방장이 차례를 넘겼어요';
}

export function RelayRoomPage() {
  const gate = useAuthGate();
  if (gate === 'loading') return null;
  if (gate === 'guest')
    return (
      <Page narrow>
        <GuestScreen icon={<Repeat aria-hidden />} title="릴레이에 참여하려면 로그인해 주세요" description="초대받은 릴레이는 로그인하면 바로 볼 수 있어요." />
      </Page>
    );
  return <RelayRoom />;
}

function RelayRoom() {
  const { relayId = '' } = useParams();
  const relay = useRelayStore((s) => s.details[relayId]);
  const loadDetail = useRelayStore((s) => s.loadDetail);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>(relay ? 'ready' : 'loading');
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    try {
      const d = await loadDetail(relayId);
      setState(d ? 'ready' : 'missing');
      useCloudStore.getState().refreshSoon(); // 새로 들어온 참여자 이름
    } catch (e) {
      setError(relayError(e));
      setState((s) => (s === 'ready' ? s : 'error'));
    }
  }, [loadDetail, relayId]);

  // 처음 + 15초마다(화면이 보일 때만) 새로 불러와 다른 사람의 바통을 반영
  useEffect(() => {
    void reload();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 15_000);
    return () => clearInterval(t);
  }, [reload]);

  if (state === 'loading')
    return (
      <Page narrow>
        <PageHeader back title="릴레이" />
        <LoadingRegion label="릴레이 불러오는 중">
          <Skeleton height={140} radius="var(--radius-lg)" />
        </LoadingRegion>
      </Page>
    );
  if (state === 'missing' || !relay)
    return (
      <Page narrow>
        <PageHeader back title="릴레이" />
        <EmptyState
          title={state === 'error' ? '릴레이를 불러오지 못했어요' : '릴레이를 찾을 수 없어요'}
          description={state === 'error' ? error : '참여하지 않았거나 방장이 없앤 릴레이예요. 초대 링크로 다시 들어와 보세요.'}
          action={
            <Link to={paths.relays} className={styles.textLink}>
              릴레이 목록으로
            </Link>
          }
        />
      </Page>
    );
  return <RelayView relay={relay} reload={reload} />;
}

function RelayView({ relay, reload }: { relay: RelayDetail; reload: () => Promise<void> }) {
  const me = useMyCloudId();
  const showToast = useToast((s) => s.show);
  const findBook = useBookLookup();
  const findMember = useMemberLookup();
  const book = findBook(relay.bookId);
  const info = turnInfo(relay);
  const isHost = relay.hostId === me;
  const study = relay.mode === 'study';
  const [tab, setTab] = useState<'thread' | 'terms'>('thread');
  const timeoutOn = useRelayStore((s) => s.timeoutApi) === 'yes';
  const showReactions = useRelayStore((s) => s.reactionsApi) === 'yes';
  const clockOffset = useRelayStore((s) => s.clockOffset);
  const checkTimeout = useRelayStore((s) => s.checkTimeout);
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const now = tick + clockOffset; // 서버 시각 기준
  const timing = turnTiming(relay, now);

  // 방을 열 때 · 차례가 바뀔 때 · 자동 넘김 시각이 지났을 때: 서버가 확인해서 한 차례만 넘김 (013)
  const lastCheck = useRef(0);
  const autoDue = timing?.phase === 'auto';
  useEffect(() => {
    if (relay.status !== 'active' || Date.now() - lastCheck.current < 20_000) return;
    lastCheck.current = Date.now();
    void checkTimeout(relay.id, relay.turn);
  }, [relay.id, relay.turn, relay.status, autoDue, tick, checkTimeout]);

  // 쓰던 글: 차례가 넘어가도 지우지 않고 '글 복사'로 살림
  const [draft, setDraft] = useState({ turn: relay.turn, body: '', next: '' });
  const [moved, setMoved] = useState<string | null>(null);
  const posted = useRef<number | null>(null);
  useEffect(() => {
    if (draft.turn === relay.turn) return;
    if (draft.body.trim() && posted.current !== draft.turn) setMoved(draft.body);
    setDraft({ turn: relay.turn, body: '', next: '' });
  }, [relay.turn]); // eslint-disable-line react-hooks/exhaustive-deps

  // 바통 기록: 서버 기록 그대로 (넘긴 차례도 기록됨). 예전 버전에서 넘긴 차례는 기록이 없어 빈 칸으로
  const timeline = useMemo(() => {
    const byTurn = new Map(relay.posts.map((p) => [p.turn, p]));
    let lap = 1;
    return Array.from({ length: relay.turn }, (_, t) => {
      const post = byTurn.get(t);
      lap = post?.lap ?? lap;
      return { turn: t, lap, post: post && !post.skipped ? post : undefined, skip: post?.skipped ? post : undefined, userId: post?.userId };
    });
  }, [relay.posts, relay.turn]);
  const lastQuestion = [...relay.posts].reverse().find((p) => p.question);

  return (
    <Page narrow>
      <PageHeader back title={relay.title} />

      <section className={styles.roomHead} aria-label="함께 이야기할 책">
        {book && (
          <Link to={paths.book(book.id)} className={styles.roomBook}>
            <BookCover book={book} size="sm" />
            <span>
              <strong>{book.title}</strong>
              {book.authors.join(', ')}
            </span>
          </Link>
        )}
        <p className={styles.roomMeta}>
          {study && <span className={styles.modeTag}>공부형</span>}
          {relay.rounds}바퀴 · 한 사람당 {relay.turnHours >= 24 ? `${relay.turnHours / 24}일` : `${relay.turnHours}시간`} · {relay.members.length}명
        </p>
        {relay.status !== 'waiting' && (
          <div className={styles.progress} role="img" aria-label={`바통 ${Math.min(relay.turn, info.total)}/${info.total}개 넘김`}>
            {Array.from({ length: info.total }, (_, t) => (
              <span key={t} className={cn(styles.dot, t < relay.turn && styles.dotDone, t === relay.turn && relay.status === 'active' && styles.dotNow)} />
            ))}
          </div>
        )}
      </section>

      <Seats relay={relay} currentUserId={info.current?.userId} isHost={isHost} />

      {relay.status === 'waiting' && <WaitingRoom relay={relay} isHost={isHost} />}
      {relay.status === 'active' && relay.members.length < 8 && (
        <details className={styles.moreInvite}>
          <summary>
            <UserPlus aria-hidden />
            친구 더 초대하기
          </summary>
          <p className={styles.inviteText}>지금 들어온 친구는 맨 뒤 차례로 이어서 참여해요.</p>
          <InviteCode relay={relay} />
        </details>
      )}

      {study && relay.status !== 'waiting' && (
        <Tabs
          label="릴레이 보기"
          className={styles.roomTabs}
          value={tab}
          onChange={setTab}
          items={[
            { value: 'thread', label: '바통 기록' },
            { value: 'terms', label: '용어장', count: relay.terms.length },
          ]}
        />
      )}
      {study && (relay.status === 'waiting' || tab === 'terms') && <Glossary relay={relay} me={me} heading={relay.status === 'waiting'} />}

      {relay.status !== 'waiting' && (!study || tab === 'thread') && (
        <section className={styles.thread} aria-labelledby="thread-title">
          <h2 id="thread-title" className={study ? 'sr-only' : styles.h2}>
            바통 기록
          </h2>
          {timeline.length === 0 && <p className={styles.muted}>첫 바통을 기다리고 있어요.</p>}
          <ol className={styles.posts}>
            {timeline.map(({ turn, lap, post, skip, userId }) => {
              const m = userId ? findMember(userId) : undefined;
              return (
                <li key={turn} className={cn(styles.post, !post && styles.skipped)}>
                  {/* 공통 카드: 헤더(누가·언제 | 바통 번호) · 본문 · 푸터(다음 질문) */}
                  <Card
                    as="div"
                    className={styles.postCard}
                    header={
                      <span className={styles.who}>
                        <Avatar name={m?.nickname ?? '?'} tone={m?.tone} size="sm" />
                        <span className={styles.whoText}>
                          <strong>{m?.nickname ?? '참여자'}</strong>
                          {(post ?? skip) && <span>{formatRelative((post ?? skip)!.createdAt)}</span>}
                        </span>
                      </span>
                    }
                    headerAside={
                      <span className={styles.baton}>
                        바통 {turn + 1} · {lap}바퀴
                      </span>
                    }
                    footer={
                      post && (post.question || showReactions) ? (
                        <div className={styles.postFoot}>
                          {post.question && (
                            <p className={styles.question}>
                              <Send aria-hidden />
                              <span>
                                <em>다음 사람에게</em>
                                {post.question}
                              </span>
                            </p>
                          )}
                          {showReactions && <ReactionBar relayId={relay.id} post={post} reactions={relay.reactions} me={me} />}
                        </div>
                      ) : undefined
                    }
                  >
                    {study && post && <span className={cn(styles.stepTag, styles.postStep)}>{studyStep(turn).label}</span>}
                    {post ? (
                      <p className={styles.body}>{post.body}</p>
                    ) : (
                      <p className={styles.muted}>{skip ? skipText(skip, (id) => findMember(id).nickname) : '방장이 차례를 넘겼어요'}</p>
                    )}
                  </Card>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {moved && (
        <section className={styles.movedBox} role="status" aria-label="넘어간 차례에 쓰던 글">
          <p className={styles.turnTitle}>쓰는 동안 차례가 넘어갔어요</p>
          <p className={styles.muted}>쓴 글은 지우지 않았어요. 복사해 두었다가 다음 차례에 써 주세요.</p>
          <p className={styles.movedText}>{moved}</p>
          <div className={styles.movedActions}>
            <Button
              size="sm"
              variant="outline"
              leadingIcon={<Copy aria-hidden />}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(moved);
                  showToast('글을 복사했어요');
                } catch {
                  showToast('복사하지 못했어요. 글을 길게 눌러 복사해 주세요');
                }
              }}
            >
              글 복사
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMoved(null)}>
              닫기
            </Button>
          </div>
        </section>
      )}

      {relay.status === 'active' && info.current && (!study || tab === 'thread') && (
        <CurrentTurn
          relay={relay}
          mine={info.current.userId === me}
          isHost={isHost}
          name={findMember(info.current.userId).nickname}
          question={lastQuestion?.question}
          asker={lastQuestion ? findMember(lastQuestion.userId).nickname : undefined}
          last={info.last}
          status={phaseText(timing, now, info.current.userId === me, timeoutOn)}
          phase={timing?.phase}
          timeoutOn={timeoutOn}
          draft={draft}
          setDraft={setDraft}
          onPosted={(t) => (posted.current = t)}
          onMoved={(text) => {
            posted.current = null;
            setMoved(text);
          }}
          reload={reload}
          onOpenTerms={() => setTab('terms')}
        />
      )}

      {relay.status === 'done' && (
        <section className={styles.finish} aria-label="완주">
          <strong>완주했어요!</strong>
          <span>
            {relay.members.length}명이 바통 {relay.posts.length}개로 『{book?.title ?? '이 책'}』을 함께 읽었어요.
          </span>
        </section>
      )}
    </Page>
  );
}

function Seats({ relay, currentUserId, isHost }: { relay: RelayDetail; currentUserId?: string; isHost: boolean }) {
  const findMember = useMemberLookup();
  const me = useMyCloudId();
  const [managing, setManaging] = useState<string | null>(null);
  // 방장은 완주 전까지 다른 멤버를 눌러 내보낼 수 있음
  const canManage = (userId: string) => isHost && relay.status !== 'done' && userId !== relay.hostId;
  return (
    <section className={styles.seatsWrap} aria-labelledby="seats-title">
      <h2 id="seats-title" className={styles.h2}>
        차례 <span>{relay.status === 'done' ? `${relay.members.length}명` : `${relay.members.length}/8명`}</span>
      </h2>
      <ol className={styles.seats}>
        {relay.members.map((m) => {
          const p = findMember(m.userId);
          const now = m.userId === currentUserId;
          return (
            <li key={m.userId} className={cn(styles.seat, now && styles.seatNow)} aria-current={now ? 'step' : undefined}>
              {canManage(m.userId) && (
                <button type="button" className={styles.seatManage} onClick={() => setManaging(m.userId)} aria-label={`${p.nickname} 관리`} />
              )}
              <span className={styles.seatNo}>{m.seat + 1}</span>
              <Avatar name={p.nickname} tone={p.tone} size="md" />
              <span className={styles.seatName}>{p.nickname}</span>
              {(m.userId === relay.hostId || m.userId === me) && (
                <span className={styles.host}>
                  {m.userId === relay.hostId && <Crown aria-hidden />}
                  {[m.userId === relay.hostId && '방장', m.userId === me && '나'].filter(Boolean).join(' · ')}
                </span>
              )}
              {now && <span className={styles.nowTag}>차례</span>}
            </li>
          );
        })}
      </ol>
      {isHost && relay.status !== 'done' && relay.members.length > 1 && <p className={styles.seatHint}>멤버를 누르면 내보낼 수 있어요.</p>}
      <KickSheet relay={relay} userId={managing} isCurrent={managing !== null && managing === currentUserId} onClose={() => setManaging(null)} />
    </section>
  );
}

/** 방장: 멤버 내보내기 확인 */
function KickSheet({ relay, userId, isCurrent, onClose }: { relay: RelayDetail; userId: string | null; isCurrent: boolean; onClose: () => void }) {
  const member = useMemberLookup()(userId ?? '');
  const kick = useRelayStore((s) => s.kick);
  const showToast = useToast((s) => s.show);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const close = () => {
    if (busy) return;
    setError(undefined);
    onClose();
  };
  return (
    <Sheet
      open={userId !== null}
      onClose={close}
      title={`${member.nickname}님을 내보낼까요?`}
      description={
        relay.status === 'active'
          ? isCurrent
            ? '지금 이 멤버의 차례예요. 내보내면 바통이 바로 다음 사람에게 넘어가요.'
            : '뒷사람들이 한 칸씩 당겨 앉고, 지금 차례는 그대로 이어져요.'
          : '뒷사람들이 한 칸씩 당겨 앉아요.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            취소
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              if (!userId) return;
              setBusy(true);
              setError(undefined);
              try {
                await kick(relay.id, userId);
                showToast(`${member.nickname}님을 내보냈어요`);
                onClose();
              } catch (e) {
                setError(relayError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            내보내기
          </Button>
        </>
      }
    >
      <ul className={styles.kickNotes}>
        <li>내보낸 멤버는 이 릴레이를 더 볼 수 없어요.</li>
        <li>같은 초대 코드로 다시 들어올 수 없어요.</li>
        <li>이미 남긴 바통 글은 기록에 그대로 남아요.</li>
      </ul>
      {error && (
        <p className={styles.kickError} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}

/** 초대 코드(눌러서 복사) + 링크 복사 + 공유 */
function InviteCode({ relay }: { relay: RelayDetail }) {
  const showToast = useToast((s) => s.show);
  const link = `${window.location.origin}${paths.relayJoin(relay.code)}`;
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(done);
    } catch {
      showToast('복사하지 못했어요. 길게 눌러 직접 복사해 주세요');
    }
  };
  return (
    <>
      <button type="button" className={styles.code} onClick={() => void copy(relay.code, '초대 코드를 복사했어요')} aria-label={`초대 코드 ${relay.code}, 눌러서 복사`}>
        {relay.code.split('').map((c, i) => (
          <span key={i}>{c}</span>
        ))}
      </button>
      <div className={styles.inviteActions}>
        <Button variant="outline" leadingIcon={<Copy aria-hidden />} onClick={() => void copy(link, '초대 링크를 복사했어요')}>
          링크 복사
        </Button>
        {canShare && (
          <Button
            variant="outline"
            leadingIcon={<Share2 aria-hidden />}
            onClick={() => void navigator.share({ title: relay.title, text: `북로그 릴레이 독서 토론에 초대할게요! 코드: ${relay.code}`, url: link }).catch(() => {})}
          >
            공유하기
          </Button>
        )}
      </div>
    </>
  );
}

function WaitingRoom({ relay, isHost }: { relay: RelayDetail; isHost: boolean }) {
  const start = useRelayStore((s) => s.start);
  const leave = useRelayStore((s) => s.leave);
  const showToast = useToast((s) => s.show);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const enough = relay.members.length >= 2;

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      showToast(ok);
    } catch (e) {
      showToast(relayError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.invite} aria-labelledby="invite-title">
      <h2 id="invite-title" className={styles.inviteTitle}>
        친구를 초대해 주세요
      </h2>
      <p className={styles.inviteText}>초대 코드나 링크를 보내면 친구가 바로 들어올 수 있어요. 시작한 뒤에 들어온 친구는 맨 뒤 차례로 이어서 참여해요.</p>
      <InviteCode relay={relay} />
      {isHost ? (
        <>
          <Button block size="lg" disabled={!enough} loading={busy} onClick={() => void run(() => start(relay.id), '릴레이를 시작했어요')}>
            {enough ? '시작하기' : '2명 이상 모이면 시작할 수 있어요'}
          </Button>
          <Button block variant="outline" onClick={() => setEditing(true)}>
            바퀴 수·시간 바꾸기
          </Button>
          <button type="button" className={styles.textLink} onClick={() => setConfirm(true)}>
            릴레이 없애기
          </button>
          <SettingsSheet key={`${relay.rounds}-${relay.turnHours}`} relay={relay} open={editing} onClose={() => setEditing(false)} />
        </>
      ) : (
        <>
          <p className={styles.muted}>방장이 시작하면 차례대로 바통이 돌아요.</p>
          <button type="button" className={styles.textLink} onClick={() => setConfirm(true)}>
            릴레이에서 나가기
          </button>
        </>
      )}
      <Sheet
        open={confirm}
        onClose={() => setConfirm(false)}
        title={isHost ? '릴레이를 없앨까요?' : '릴레이에서 나갈까요?'}
        description={isHost ? '참여한 친구들에게서도 사라져요.' : '초대 코드로 다시 들어올 수 있어요.'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              취소
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() =>
                void run(async () => {
                  await leave(relay.id);
                  navigate(paths.relays, { replace: true });
                }, isHost ? '릴레이를 없앴어요' : '릴레이에서 나왔어요')
              }
            >
              {isHost ? '없애기' : '나가기'}
            </Button>
          </>
        }
      >
        {null}
      </Sheet>
    </section>
  );
}

type Draft = { turn: number; body: string; next: string };

function CurrentTurn({
  relay,
  mine,
  isHost,
  name,
  question,
  asker,
  last,
  status,
  phase,
  timeoutOn,
  draft,
  setDraft,
  onPosted,
  onMoved,
  reload,
  onOpenTerms,
}: {
  relay: RelayDetail;
  onOpenTerms: () => void;
  mine: boolean;
  isHost: boolean;
  name: string;
  question?: string;
  asker?: string;
  last: boolean;
  status: { label: string; detail?: string };
  phase?: TurnPhase;
  timeoutOn: boolean;
  draft: Draft;
  setDraft: (d: Draft) => void;
  onPosted: (turn: number) => void;
  onMoved: (text: string) => void;
  reload: () => Promise<void>;
}) {
  const post = useRelayStore((s) => s.post);
  const skip = useRelayStore((s) => s.skip);
  const pass = useRelayStore((s) => s.pass);
  const showToast = useToast((s) => s.show);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'host' | 'member' | null>(null);
  // 공부형: 이번 바통의 질문 카드와 다음 카드
  const step = relay.mode === 'study' ? studyStep(relay.turn) : undefined;
  const nextStep = relay.mode === 'study' ? studyStep(relay.turn + 1) : undefined;
  // 마감 뒤에는 지금 차례가 아닌 멤버 누구나 넘길 수 있음 (유예 중 · 마감 전에는 방장만)
  const memberCanPass = timeoutOn && (phase === 'overdue' || phase === 'auto');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.body.trim() || busy) return;
    setBusy(true);
    const turn = relay.turn;
    onPosted(turn);
    try {
      await post(relay.id, draft.body, last ? '' : draft.next, turn);
      showToast(last ? '마지막 바통으로 완주했어요' : '바통을 넘겼어요');
    } catch (err) {
      if (err instanceof TurnMovedError) {
        onMoved(draft.body);
        showToast('차례가 넘어갔어요. 쓴 글은 남겨 두었어요');
      } else {
        onPosted(-1);
        showToast(relayError(err));
        void reload();
      }
    } finally {
      setBusy(false);
    }
  };

  const doPass = async (kind: 'host' | 'member') => {
    setBusy(true);
    try {
      const res: PassResult = kind === 'host' ? await skip(relay.id, relay.turn) : await pass(relay.id, relay.turn);
      const msg: Record<PassResult, string> = {
        passed: '다음 사람에게 바통을 넘겼어요',
        already_moved: '이미 다음 차례로 넘어갔어요',
        not_due: '아직 마감 전이에요',
        inactive: '진행 중인 릴레이가 아니에요',
      };
      showToast(msg[res]);
      setConfirm(null);
      if (res !== 'passed') void reload();
    } catch (err) {
      showToast(relayError(err));
      void reload();
    } finally {
      setBusy(false);
    }
  };

  const statusLine = (
    <div className={styles.turnStatus} role="status" aria-live="polite">
      {status.label && (
        <p className={cn(styles.phase, phase && styles[`phase_${phase}`])}>
          {(phase === 'overdue' || phase === 'auto') && <AlarmClock aria-hidden />}
          {step ? `‘${step.label}’ 카드 · ` : ''}
          {status.label}
        </p>
      )}
      {status.detail && <p className={styles.muted}>{status.detail}</p>}
    </div>
  );

  if (!mine)
    return (
      <section className={styles.turnBox} aria-label="지금 차례">
        <p className={styles.turnTitle}>지금 {name}님 차례예요</p>
        {statusLine}
        {memberCanPass && !isHost && (
          <Button variant="outline" block onClick={() => setConfirm('member')}>
            다음 사람에게 바통 넘기기
          </Button>
        )}
        {isHost && (
          <button type="button" className={styles.textLink} onClick={() => setConfirm('host')}>
            {memberCanPass ? '다음 사람에게 바통 넘기기' : '응답이 없으면 차례 넘기기'}
          </button>
        )}
        <Sheet
          open={confirm !== null}
          onClose={() => setConfirm(null)}
          title={`${name}님 차례를 넘길까요?`}
          description={
            confirm === 'member'
              ? '마감이 지나 다음 사람에게 바통을 넘겨요. 이번 바통은 비워 두고, 내가 넘겼다고 기록에 남아요.'
              : '이번 바통은 비워 두고 다음 사람 차례로 넘어가요. 방장이 넘겼다고 기록에 남아요.'
          }
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                취소
              </Button>
              <Button loading={busy} onClick={() => confirm && doPass(confirm)}>
                넘기기
              </Button>
            </>
          }
        >
          {null}
        </Sheet>
      </section>
    );

  return (
    <form className={cn(styles.turnBox, styles.turnMine)} onSubmit={submit} aria-label="내 차례">
      <p className={styles.turnTitle}>내 차례예요!</p>
      {statusLine}
      {step && (
        <div className={styles.stepCard}>
          <span className={styles.stepTag}>
            질문 카드 {(relay.turn % STUDY_STEPS.length) + 1}/{STUDY_STEPS.length} · {step.label}
          </span>
          <p>{step.prompt}</p>
          {step.key === 'term' && (
            <button type="button" className={styles.textLink} onClick={onOpenTerms}>
              <BookA aria-hidden />
              용어장에도 남기기
            </button>
          )}
        </div>
      )}
      {question ? (
        <p className={styles.question}>
          <Send aria-hidden />
          <span>
            <em>{asker}님의 질문</em>
            {question}
          </span>
        </p>
      ) : (
        !step && <p className={styles.muted}>첫 바통이에요. 책을 읽고 든 생각으로 이야기를 열어 주세요.</p>
      )}
      <TextArea
        label={step ? '내 답' : '내 생각'}
        maxLength={1000}
        placeholder={step ? step.placeholder : '질문에 답하거나, 읽으며 든 생각을 자유롭게 써 주세요.'}
        hint={step && question ? '질문 카드와 앞사람 질문 중 편한 쪽에 답해도 좋아요.' : undefined}
        value={draft.body}
        onChange={(e) => setDraft({ ...draft, body: e.target.value })}
      />
      {!last && (
        <TextField
          label="다음 사람에게 넘길 질문"
          optional
          maxLength={200}
          hint={nextStep ? `다음 사람은 ‘${nextStep.label}’ 카드를 받아요. 덧붙이고 싶은 질문이 있으면 남겨 주세요.` : undefined}
          placeholder={nextStep ? '예: 그 용어가 우리 생활에선 어디에 보일까요?' : '예: 가장 오래 남은 장면은 어디였나요?'}
          value={draft.next}
          onChange={(e) => setDraft({ ...draft, next: e.target.value })}
        />
      )}
      <Button type="submit" block size="lg" disabled={!draft.body.trim()} loading={busy} leadingIcon={<Send aria-hidden />}>
        {last ? '마지막 바통으로 완주하기' : '바통 넘기기'}
      </Button>
    </form>
  );
}

/** 방장: 시작 전 바퀴 수·한 사람당 시간 바꾸기 */
function SettingsSheet({ relay, open, onClose }: { relay: RelayDetail; open: boolean; onClose: () => void }) {
  const updateSettings = useRelayStore((s) => s.updateSettings);
  const showToast = useToast((s) => s.show);
  const [rounds, setRounds] = useState<Rounds>(toRounds(relay.rounds));
  const [hours, setHours] = useState<Hours>(toHours(relay.turnHours));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const unchanged = Number(rounds) === relay.rounds && Number(hours) === relay.turnHours;

  const close = () => {
    if (busy) return;
    setRounds(toRounds(relay.rounds));
    setHours(toHours(relay.turnHours));
    setError(undefined);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title="릴레이 설정 바꾸기"
      description="시작하기 전까지만 바꿀 수 있어요. 참여한 친구들에게도 바로 반영돼요."
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            취소
          </Button>
          <Button
            loading={busy}
            disabled={unchanged}
            onClick={async () => {
              setBusy(true);
              setError(undefined);
              try {
                await updateSettings(relay.id, Number(rounds), Number(hours));
                showToast('릴레이 설정을 바꿨어요');
                onClose();
              } catch (e) {
                setError(relayError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            저장
          </Button>
        </>
      }
    >
      <div className={styles.settingsForm}>
        <SegmentedControl label="몇 바퀴 돌까요?" value={rounds} onChange={setRounds} options={ROUND_OPTIONS} />
        <SegmentedControl label="한 사람당 시간" value={hours} onChange={setHours} options={HOUR_OPTIONS} />
        {error && (
          <p className={styles.kickError} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** 공부형: 참여자끼리 함께 채우는 용어장 (읽기·추가는 누구나, 고치기·지우기는 쓴 사람만) */
function Glossary({ relay, me, heading }: { relay: RelayDetail; me: string | null; heading: boolean }) {
  const findMember = useMemberLookup();
  const [editing, setEditing] = useState<RelayTerm | 'new' | null>(null);
  const [removing, setRemoving] = useState<RelayTerm | null>(null);
  const removeTerm = useRelayStore((s) => s.removeTerm);
  const showToast = useToast((s) => s.show);
  const [busy, setBusy] = useState(false);
  const terms = useMemo(() => [...relay.terms].sort((a, b) => a.term.localeCompare(b.term, 'ko')), [relay.terms]);

  return (
    <section className={styles.glossary} aria-labelledby="glossary-title">
      <div className={styles.glossaryHead}>
        <h2 id="glossary-title" className={heading ? styles.h2 : 'sr-only'}>
          용어장 <span>{terms.length}개</span>
        </h2>
        <p className={styles.muted}>책에서 만난 낯선 용어를 내 말로 풀어 두세요. 다 읽고 나면 둘만의 사전이 남아요.</p>
        <Button size="sm" variant="outline" leadingIcon={<Plus aria-hidden />} onClick={() => setEditing('new')}>
          용어 추가
        </Button>
      </div>

      {terms.length === 0 ? (
        <EmptyState compact icon={<BookA aria-hidden />} title="아직 용어가 없어요" description="처음 본 용어 하나로 시작해 볼까요?" />
      ) : (
        <dl className={styles.terms}>
          {terms.map((t) => {
            const m = findMember(t.userId);
            const mine = t.userId === me;
            return (
              <div key={t.id} className={styles.term}>
                <dt>{t.term}</dt>
                <dd>
                  <p>{t.meaning}</p>
                  <span className={styles.termBy}>
                    <Avatar name={m.nickname} tone={m.tone} size="xs" />
                    {mine ? '내가 풀이' : `${m.nickname}님 풀이`}
                    {mine && (
                      <span className={styles.termActions}>
                        <IconButton label={`${t.term} 고치기`} size="sm" onClick={() => setEditing(t)}>
                          <Pencil />
                        </IconButton>
                        <IconButton label={`${t.term} 지우기`} size="sm" onClick={() => setRemoving(t)}>
                          <Trash2 />
                        </IconButton>
                      </span>
                    )}
                  </span>
                </dd>
              </div>
            );
          })}
        </dl>
      )}

      <TermSheet key={editing === 'new' ? 'new' : (editing?.id ?? 'none')} relay={relay} target={editing} onClose={() => setEditing(null)} />
      <Sheet
        open={removing !== null}
        onClose={() => !busy && setRemoving(null)}
        title={`‘${removing?.term ?? ''}’을 지울까요?`}
        description="용어장에서 모두에게 사라져요."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)} disabled={busy}>
              취소
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={async () => {
                if (!removing) return;
                setBusy(true);
                try {
                  await removeTerm(relay.id, removing.id);
                  showToast('용어를 지웠어요');
                  setRemoving(null);
                } catch (e) {
                  showToast(relayError(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              지우기
            </Button>
          </>
        }
      >
        {null}
      </Sheet>
    </section>
  );
}

function TermSheet({ relay, target, onClose }: { relay: RelayDetail; target: RelayTerm | 'new' | null; onClose: () => void }) {
  const addTerm = useRelayStore((s) => s.addTerm);
  const updateTerm = useRelayStore((s) => s.updateTerm);
  const showToast = useToast((s) => s.show);
  const editing = target && target !== 'new' ? target : undefined;
  const [term, setTerm] = useState(editing?.term ?? '');
  const [meaning, setMeaning] = useState(editing?.meaning ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const errors = {
    term: term.trim() ? undefined : '용어를 적어 주세요.',
    meaning: meaning.trim() ? undefined : '뜻을 내 말로 적어 주세요.',
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.term || errors.meaning || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (editing) await updateTerm(relay.id, editing.id, term, meaning);
      else await addTerm(relay.id, term, meaning);
      showToast(editing ? '풀이를 고쳤어요' : '용어장에 추가했어요');
      onClose();
    } catch (err) {
      setError(relayError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={target !== null} onClose={() => !busy && onClose()} title={editing ? '풀이 고치기' : '용어 추가'} description="사전 뜻보다 내가 이해한 말로 쓰면 더 오래 기억나요.">
      <form className={styles.termForm} onSubmit={save} noValidate>
        <TextField label="용어" maxLength={30} placeholder="예: 기회비용" value={term} onChange={(e) => setTerm(e.target.value)} error={submitted ? errors.term : undefined} />
        <TextArea
          label="내 말로 풀이"
          maxLength={300}
          placeholder="예: 하나를 고르면 포기해야 하는 다른 것의 가치. 만 원으로 점심을 먹으면, 그 돈으로 살 수 있던 책 한 권이 기회비용."
          value={meaning}
          onChange={(e) => setMeaning(e.target.value)}
          error={submitted ? errors.meaning : undefined}
        />
        {error && (
          <p className={styles.kickError} role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block size="lg" loading={busy}>
          {editing ? '고치기' : '추가하기'}
        </Button>
      </form>
    </Sheet>
  );
}
