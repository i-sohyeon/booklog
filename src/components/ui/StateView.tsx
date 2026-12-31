import type { ReactNode } from 'react';
import { BookOpen, CloudOff } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from './Button';
import styles from './StateView.module.scss';

/**
 * 빈 상태 (#60 공통 규칙)
 * - 화면 전체 (기본): 책장 일러스트 + 큰 제목 — 찾을 수 없음 · 화면 전체가 비었을 때
 * - 목록 안 (compact): 테두리 카드 + 동그라미 아이콘 + 제목 · 설명 · 버튼(sm) — 화면 안 한 목록이 비었을 때
 *   버튼: 새로 만들기는 primary, 다른 곳으로 이동 · 필터 해제는 outline
 */
interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  /** 화면 전체 상태에서 일러스트 대신 쓰는 장식 */
  visual?: ReactNode;
  /** 목록 안(compact) 상태의 아이콘 (lucide, 기본 BookOpen) */
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
  /** 화면 전체가 이 상태일 때 제목을 화면 제목(h1)으로 (#61) */
  titleAs?: 'p' | 'h1' | 'h2';
}

export function EmptyState({ title, description, visual, icon, action, compact, className, titleAs: Title = 'p' }: EmptyStateProps) {
  return (
    <div className={cn(styles.state, compact && styles.compact, className)}>
      {compact ? <span className={styles.iconWrap}>{icon ?? <BookOpen aria-hidden />}</span> : (visual ?? <ShelfIllustration />)}
      <Title className={styles.title}>{title}</Title>
      {description && <p className={styles.desc}>{description}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  description?: string;
  onRetry?: () => void;
  compact?: boolean;
}

export function ErrorState({
  title = '불러오지 못했어요',
  description = '네트워크 상태를 확인한 뒤 다시 시도해 주세요.',
  onRetry,
  compact,
}: ErrorStateProps) {
  return (
    <div className={cn(styles.state, compact && styles.compact)} role="alert">
      <span className={styles.iconWrap}>
        <CloudOff aria-hidden />
      </span>
      <p className={styles.title}>{title}</p>
      <p className={styles.desc}>{description}</p>
      {onRetry && (
        <div className={styles.action}>
          <Button variant="outline" size="sm" onClick={onRetry}>
            다시 시도
          </Button>
        </div>
      )}
    </div>
  );
}

/** 빈 책장 일러스트 — 기울어진 책 세 권 */
function ShelfIllustration() {
  return (
    <svg className={styles.illust} width="120" height="80" viewBox="0 0 120 80" aria-hidden>
      <rect x="18" y="74" width="84" height="3" rx="1.5" fill="var(--paper-300)" />
      <rect x="32" y="26" width="14" height="48" rx="2" fill="var(--plum-200)" />
      <rect x="48" y="16" width="16" height="58" rx="2" fill="var(--plum-400)" />
      <rect x="35" y="34" width="8" height="2" rx="1" fill="var(--paper-50)" opacity=".8" />
      <rect x="52" y="24" width="8" height="2" rx="1" fill="var(--paper-50)" opacity=".8" />
      <g transform="rotate(14 74 74)">
        <rect x="68" y="30" width="13" height="44" rx="2" fill="var(--ochre-400)" />
      </g>
      <circle cx="92" cy="20" r="3" fill="var(--ochre-400)" opacity=".5" />
      <circle cx="22" cy="40" r="2" fill="var(--plum-300)" opacity=".6" />
    </svg>
  );
}
