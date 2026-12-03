import type { ReactNode } from 'react';
import styles from './PageHeader.module.css';

/**
 * Every page's title and one line about it (2026-12-03: widths, title sizes
 * and whether there was a title at all differed page to page). `children` is
 * what sits across from it. Pages sit in `frame`; ones that fill the window
 * (Calendar, AI, Settings) add `fill` and put their content in `panel`.
 */
export default function PageHeader({ title, description, children, tour }: { title: ReactNode; description: ReactNode; children?: ReactNode; tour?: string }) {
  return (
    <header className={styles.header} data-tour={tour}>
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children && <div className={styles.side}>{children}</div>}
    </header>
  );
}
