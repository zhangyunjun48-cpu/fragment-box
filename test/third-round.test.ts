import test from 'node:test';
import assert from 'node:assert/strict';
import { extract } from '../server/extraction.js';
import { classStart } from '../shared/class-times.js';
import { dateLabel } from '../shared/dates.js';

const reference = '2026-12-03';
const textB =
  '英语课终身学习作文本周五前交，下周一第二节课上台讲，请提前15分钟到中心校区图书馆报告厅入场。';
test('第三轮 B：原文动作、纯地点、第二小节和提前入场均保留可靠依据', () => {
  const candidates = extract(textB, reference);
  assert.deepEqual(
    candidates.filter((c) => c.date).map((c) => [c.actionLabel, c.kind, c.date, c.time]),
    [
      ['作文提交', 'submission', '2026-12-04', null],
      ['上台讲', 'start', '2026-12-07', '09:00'],
      ['提前入场', 'other', '2026-12-07', '08:45'],
    ],
  );
  assert.deepEqual(
    candidates.filter((c) => c.kind === 'location').map((c) => c.value),
    ['中心校区图书馆报告厅'],
  );
  for (const c of candidates) assert.equal(textB.slice(c.start, c.end), c.evidence);
  assert.match(candidates[1].inferenceNote!, /第二节课.*09:00/);
  assert.match(candidates[2].inferenceNote!, /09:00.*提前15分钟.*08:45/);
});
test('第三轮地点：标签、动作前缀和原有无前缀地点兼容，去重仍保留原文', () => {
  for (const prefix of ['请提前15分钟到', '请提前十五分钟到', '请到', '到达', '前往', '在', '']) {
    const text = `下周一第二节课上台讲，${prefix}中心校区图书馆报告厅入场。`;
    const places = extract(text, reference).filter((c) => c.kind === 'location');
    assert.deepEqual(
      places.map((c) => c.value),
      ['中心校区图书馆报告厅'],
      prefix,
    );
    assert.equal(text.slice(places[0].start, places[0].end), places[0].evidence);
  }
  assert.equal(
    extract('地点：请到中心校区图书馆报告厅入场。', reference)[0].value,
    '中心校区图书馆报告厅',
  );
  assert.equal(extract('地点：另行通知。', reference)[0].value, '另行通知');
});
test('第三轮课节：小节与大节区分，未配置节次不猜时刻', () => {
  assert.equal(classStart(2), '09:00');
  assert.equal(classStart(3), '10:10');
  assert.equal(classStart(2, true), '10:10');
  for (const [phrase, time] of [
    ['第2节课', '09:00'],
    ['第二小节', '09:00'],
    ['第二大节课', '10:10'],
    ['第十节课', '20:00'],
    ['第十一节课', null],
  ] as const) {
    const c = extract(`下周一${phrase}开会。`, reference)[0];
    assert.equal(c.time, time, phrase);
    if (!time) assert.match(c.inferenceNote!, /未配置/);
  }
  assert.equal(classStart(0), null);
  assert.equal(classStart(2.5), null);
  assert.equal(extract('下周一第二节活动，具体时刻另行通知。', reference)[0].time, null);
});
test('第三轮提醒：跨日减时、不同日期不串联，不从未知时刻或历史叙述造提醒', () => {
  const c = extract('12月7日凌晨零点十分开会，请提前十五分钟签到。', reference).filter(
    (c) => c.date,
  );
  assert.deepEqual(
    c.map((c) => [c.date, c.time]),
    [
      ['2026-12-07', '00:10'],
      ['2026-12-06', '23:55'],
    ],
  );
  assert.equal(c[1].actionLabel, '提前签到');
  assert.equal(
    extract('下周一开会，请提前15分钟入场。', reference).filter((c) => c.date).length,
    1,
  );
  assert.equal(
    extract('12月7日09:00已举行会议，要求提前15分钟入场。', reference).filter((c) => c.date).length,
    1,
  );
  assert.equal(
    extract('下周一第二节课开会，无需提前15分钟入场。', reference).filter((c) => c.date).length,
    1,
  );
  const multiple = extract(
    '12月7日9点开会，12月8日10点上台讲，请提前15分钟入场。',
    reference,
  ).filter((c) => c.date);
  assert.deepEqual(
    multiple.map((c) => [c.date, c.time]),
    [
      ['2026-12-07', '09:00'],
      ['2026-12-08', '10:00'],
      ['2026-12-08', '09:45'],
    ],
  );
});
test('第三轮任务名：紧邻动作优先；缺动词时保留原文短句', () => {
  assert.equal(extract('报名材料请于12月7日前提交发票。', reference)[0].actionLabel, '提交发票');
  assert.equal(extract('取件安排：12月7日。', reference)[0].actionLabel, '取件安排');
  assert.equal(extract('下周一。', reference)[0].actionLabel, '下周一');
});
test('第三轮日期：核对可显示完整年份，其他页面格式兼容，推定有解释', () => {
  assert.equal(dateLabel('2026-12-04', null, true), '2026年12月4日');
  assert.equal(dateLabel('2027-01-01', '09:00', true), '2027年1月1日 09:00');
  assert.equal(dateLabel('2026-12-04'), '12月4日');
  const c = extract('报名截止：12月4日。', reference)[0];
  assert.equal(c.date, '2026-12-04');
  assert.equal(c.inferredYear, true);
  assert.match(c.inferenceNote!, /2026-12-03.*2026年/);
});
