import { addDays } from '../shared/dates.js';
import type { Task, Activity } from '../shared/types.js';
const escape = (text: string) =>
  text
    .replaceAll('\\', '\\\\')
    .replaceAll('\r', '')
    .replaceAll('\n', '\\n')
    .replaceAll(',', '\\,')
    .replaceAll(';', '\\;');
function fold(line: string): string {
  let current = '',
    result = '';
  for (const char of line) {
    if (Buffer.byteLength(current + char) > 73) {
      result += current + '\r\n';
      current = ' ';
    }
    current += char;
  }
  return result + current;
}
export function calendar(tasks: Task[], activities: Activity[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FragmentBox//Campus Actions//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:碎片匣行动日历',
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];
  for (const task of tasks.filter((t) => t.dueDate)) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${task.id}@fragment-box.local`,
      `DTSTAMP:${task.updatedAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`,
    );
    if (task.dueTime) {
      const utc = new Date(`${task.dueDate}T${task.dueTime}:00+08:00`)
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d+Z$/, 'Z');
      lines.push(`DTSTART:${utc}`);
    } else
      lines.push(
        `DTSTART;VALUE=DATE:${task.dueDate!.replaceAll('-', '')}`,
        `DTEND;VALUE=DATE:${addDays(task.dueDate!, 1).replaceAll('-', '')}`,
      );
    const activity = activities.find((a) => a.id === task.activityId);
    lines.push(
      `SUMMARY:${escape(task.title)}`,
      `DESCRIPTION:${escape(activity?.title || '')}`,
      `STATUS:${task.status === 'done' ? 'CONFIRMED' : 'TENTATIVE'}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
