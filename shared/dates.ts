export const timezone = 'Asia/Shanghai';
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function addDays(date: string, count: number): string {
  const d = new Date(`${date}T12:00:00+08:00`);
  d.setUTCDate(d.getUTCDate() + count);
  return today(d);
}
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
}
export function overdue(
  task: { dueDate: string | null; dueTime: string | null; status: string },
  now = new Date(),
): boolean {
  if (task.status !== 'todo' || !task.dueDate) return false;
  return task.dueTime
    ? +new Date(`${task.dueDate}T${task.dueTime}:00+08:00`) < +now
    : task.dueDate < today(now);
}
export function dateLabel(date: string | null, time?: string | null, includeYear = false): string {
  if (!date) return '无日期';
  return `${includeYear ? date.slice(0, 4) + '年' : ''}${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日${time ? ' ' + time : ''}`;
}
export function sortTasks<
  T extends { dueDate: string | null; dueTime: string | null; createdAt: string },
>(tasks: T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
      (a.dueTime || '23:59').localeCompare(b.dueTime || '23:59') ||
      a.createdAt.localeCompare(b.createdAt),
  );
}
