import { SCHOOL_COLORS } from '../../lib/schoolColors';
import type { Rival } from '../../lib/schoolTeam';

/** What "your school's color" looks like on someone else: from the school they proved, else Soma's blue. */
export const schoolTop = (school: string | null) => SCHOOL_COLORS[school as Rival]?.fill[0] ?? 'oklch(46% .19 266)';
