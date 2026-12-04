/**
 * sduclass11.cn 当前课表的大节作息（2026-12-04 核对线上 semesters.sections）。
 * 每大节包含两节 50 分钟的课，中间休息 10 分钟。
 * 上午小节另经校方作息表核对：第二节 09:00，第三节 10:10。
 * https://www.phy.sdu.edu.cn/info/1060/2238.htm
 * 未配置的课节不推算时刻；明确写“大节”时使用班站的大节编号。
 */
const blocks = ['08:00', '10:10', '14:00', '16:10', '19:00'];
export function classStart(period: number, block = false): string | null {
  if (!Number.isInteger(period) || period < 1 || period > (block ? blocks.length : 10)) return null;
  const start = blocks[block ? period - 1 : Math.floor((period - 1) / 2)];
  const hour = Number(start.slice(0, 2)) + (!block && period % 2 === 0 ? 1 : 0);
  return `${String(hour).padStart(2, '0')}:${start.slice(3)}`;
}
