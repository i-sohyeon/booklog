import { BookA, Feather, Flag, Lightbulb, Medal, MessagesSquare, Trophy, Crown, type LucideIcon } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/hooks/useAsync';
import { cn } from '@/lib/cn';
import styles from './RelayBadges.module.scss';

/** 릴레이 달성형 배지 (016, 소유자 확정 2026-12-30). 계산은 서버(relay_badges)가 해요 */
const BADGES: Record<string, { name: string; how: string; Icon: LucideIcon }> = {
  first_baton: { name: '첫 바통', how: '처음으로 글을 써서 바통 넘기기', Icon: Feather },
  finish_1: { name: '첫 완주', how: '글을 쓴 릴레이를 처음 완주하기', Icon: Flag },
  finish_5: { name: '완주 5회', how: '릴레이 5번 완주하기', Icon: Medal },
  finish_10: { name: '완주 10회', how: '릴레이 10번 완주하기', Icon: Trophy },
  finish_30: { name: '완주 30회', how: '릴레이 30번 완주하기', Icon: Crown },
  answer_10: { name: '질문 이어받기', how: '앞사람 질문에 10번 답하기', Icon: MessagesSquare },
  idea_5: { name: '좋은 질문', how: '내 글이 💡 반응 5개 받기', Icon: Lightbulb },
  terms_10: { name: '단어 수집가', how: '공부형 용어장에 용어 10개 남기기', Icon: BookA },
};

type BadgeRow = { badge: string; progress: number; goal: number; earned_at: string | null };

/** 서버에 배지 함수가 없으면(016 이전) null → 영역을 숨겨요 */
async function loadBadges(userId: string | undefined): Promise<BadgeRow[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('relay_badges', userId ? { p_user: userId } : {});
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message)) return null;
    throw error;
  }
  return (data as BadgeRow[]).filter((b) => b.badge in BADGES);
}

/**
 * 릴레이 배지 모음 (#37 · #38). 받은 배지를 먼저, 아직인 배지는 진행도와 함께 흐리게.
 * - userId 를 주면 그 사람 배지 (서재를 공개한 경우만 서버가 돌려줘요)
 * - 서버에 기능이 없거나 보여 줄 배지가 없으면 아무것도 그리지 않아요
 */
export function RelayBadges({ userId, title = '릴레이 배지', showLocked = true }: { userId?: string; title?: string; showLocked?: boolean }) {
  const state = useAsync(() => loadBadges(userId), [userId]);
  if (state.status !== 'success' || !state.data || state.data.length === 0) return null;
  const rows = [...state.data].sort((a, b) => Number(Boolean(b.earned_at)) - Number(Boolean(a.earned_at)));
  const earned = rows.filter((b) => b.earned_at).length;
  const shown = showLocked ? rows : rows.filter((b) => b.earned_at);
  if (shown.length === 0) return null;
  const headingId = `relay-badges-${userId ?? 'me'}`;

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.title}>
        {title} <span>{earned}/{rows.length}</span>
      </h2>
      <ul className={styles.grid}>
        {shown.map((b) => {
          const meta = BADGES[b.badge]!;
          const got = Boolean(b.earned_at);
          return (
            <li key={b.badge} className={cn(styles.badge, !got && styles.locked)}>
              <span className={styles.icon} aria-hidden>
                <meta.Icon />
              </span>
              <strong className={styles.name}>{meta.name}</strong>
              <span className={styles.meta}>
                {got ? (
                  <span className="sr-only">받았어요. </span>
                ) : (
                  <>
                    <span className="sr-only">아직이에요. 진행 </span>
                    {b.progress}/{b.goal}
                  </>
                )}
                <span className="sr-only">{meta.how}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
