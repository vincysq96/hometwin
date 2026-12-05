export const TOUR_KEY = 'hometwin.tour';

/** Whether the first-run tour was finished or skipped in this browser. */
export function tourDone(storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  return storage.getItem(TOUR_KEY) === 'done';
}
