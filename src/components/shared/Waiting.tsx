import { SkeletonBlock, SkeletonPage } from '../UI/Skeleton';
import styles from './Waiting.module.css';

/** The first time a list of people or rooms loads: rows where they will be. Shown only when it takes a moment, so a quick answer doesn't flash. */
export default function Waiting({ label, rows = 4, face = 34 }: { label: string; rows?: number; face?: number }) {
  return (
    <div className={styles.waiting}>
      <SkeletonPage label={label}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.row}>
            <SkeletonBlock width={face} height={34} borderRadius={face > 34 ? 8 : 999} />
            <span><SkeletonBlock width={[120, 88, 146, 104][i % 4]} height={12} /><SkeletonBlock width={[190, 230, 160, 210][i % 4]} height={10} /></span>
          </div>
        ))}
      </SkeletonPage>
    </div>
  );
}
