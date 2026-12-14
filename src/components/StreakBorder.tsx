import type { getStreakEffect } from './DuelistIdentity';
import styles from './streak-effects.module.css';

interface StreakBorderProps {
  effect: ReturnType<typeof getStreakEffect>;
  compact?: boolean;
}

export function StreakBorder({ effect, compact }: StreakBorderProps) {
  if (!effect) return null;

  const border = effect === 'frost' ? (
    <span className={styles.frost} aria-hidden />
  ) : (
    <span className={styles.fire} aria-hidden>
      <span className={styles.bottom} />
      {!compact && (
        <>
          <span className={styles.top} />
          <span className={styles.right} />
          <span className={styles.left} />
        </>
      )}
    </span>
  );

  return compact ? (
    <span className={styles.edge} data-streak-effect={effect} aria-hidden>{border}</span>
  ) : border;
}
