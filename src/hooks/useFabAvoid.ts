import { useEffect, useState, type RefObject } from 'react';

/** 플로팅 버튼 둘레 여유 — 칩 · 탭이 버튼 바로 옆에 붙어 있어도 피하도록 */
const MARGIN = 8;

/**
 * 플로팅 버튼이 필터 · 탭 같은 조작 영역(`data-fab-avoid`)을 가리면 true.
 * 그 영역이 버튼 자리를 지나가는 동안만 버튼을 숨겨, 필터를 누르는 데 방해가 되지 않게 해요 (QA).
 * 버튼 자리는 숨김 애니메이션(transform)과 무관한 원래 자리(offset*)로 계산합니다.
 */
export function useFabAvoid(fabRef: RefObject<HTMLElement | null>, resetKey?: unknown) {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const fab = fabRef.current?.firstElementChild as HTMLElement | null | undefined;
      if (!fab || fab.offsetWidth === 0) return setBlocked(false); // 버튼이 없거나 PC(숨김)
      const left = fab.offsetLeft - MARGIN;
      const right = fab.offsetLeft + fab.offsetWidth + MARGIN;
      const top = fab.offsetTop - MARGIN;
      const bottom = fab.offsetTop + fab.offsetHeight + MARGIN;
      const hit = Array.from(document.querySelectorAll<HTMLElement>('main [data-fab-avoid]')).some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.left < right && r.right > left && r.top < bottom && r.bottom > top;
      });
      setBlocked(hit);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    schedule();
    // 화면이 바뀐 직후(목록 · 필터가 그려진 뒤)에도 한 번 더
    const later = window.setTimeout(schedule, 300);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(later);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [fabRef, resetKey]);

  return blocked;
}
