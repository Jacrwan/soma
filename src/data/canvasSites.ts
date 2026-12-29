/**
 * Where each university keeps Canvas, by its name in universities.json, so
 * the setup can open the right page. A school that isn't here still works:
 * the student opens Canvas themselves.
 */
export const CANVAS_SITES: Record<string, { host: string; name: string }> = {
  'University of California, Berkeley': { host: 'bcourses.berkeley.edu', name: 'bCourses' },
  'Stanford University': { host: 'canvas.stanford.edu', name: 'Canvas' },
};
