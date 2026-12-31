import type { ReactNode } from "react";
import { ChevronDown, Info } from "lucide-react";
import styles from "./SampleNotice.module.scss";

/**
 * 서버 연결 전 소셜 기능 안내 — 샘플 데이터임을 명확히 표시
 * - short 를 주면 한 줄만 보이고, 눌러서 자세한 안내(children)를 펼쳐요 (#53)
 */
export function SampleNotice({
  children,
  short,
}: {
  children: ReactNode;
  short?: string;
}) {
  if (short)
    return (
      <div role="note">
        <details className={styles.fold}>
          <summary className={styles.summary}>
            <Info aria-hidden />
            <span className={styles.summaryText}>{short}</span>
            <ChevronDown aria-hidden className={styles.chevron} />
          </summary>
          <p className={styles.more}>{children}</p>
        </details>
      </div>
    );
  return (
    <p className={styles.notice} role="note">
      <Info aria-hidden />
      <span>{children}</span>
    </p>
  );
}
