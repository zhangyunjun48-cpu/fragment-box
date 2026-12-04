import test from 'node:test';
import assert from 'node:assert/strict';
import { assessAudience, emptyAudienceProfile } from '../shared/audience.js';
import type { AudienceProfile } from '../shared/types.js';

const profile: AudienceProfile = {
  ...emptyAudienceProfile,
  version: 1,
  role: 'student',
  education: 'undergraduate',
  college: '软件学院',
  major: '软件工程',
  entryYear: 2024,
  graduationYear: 2028,
  campus: '青岛校区',
  tags: ['团员'],
};
const check = (content: string, changes: Partial<AudienceProfile> = {}) =>
  assessAudience({ content, contentRevision: 1 }, { ...profile, ...changes });
for (const [content, expected] of [
  ['参与对象：全体在校本科生。', 'matched'],
  ['仅限硕士研究生。', 'unmatched'],
  ['面向全体教职工。', 'unmatched'],
  ['面向本科生、研究生。', 'matched'],
  ['参与对象：软件学院2024级本科生。', 'matched'],
  ['参与对象：软件学院2023级本科生。', 'unmatched'],
  ['参与对象：计算机学院本科生。', 'unmatched'],
  ['面向2024、2025级本科生。', 'matched'],
  ['面向2028届本科毕业生。', 'matched'],
  ['面向青岛校区本科生。', 'matched'],
  ['面向软件学院软件工程专业2024级本科生。', 'matched'],
  ['面向全体本科生，计算机学院优先。', 'matched'],
  ['参与对象：各学院本科生。', 'matched'],
  ['参与对象：全体在校本科生。\n联系人：张老师。', 'matched'],
  ['面向本科生。仅限研究生。', 'unknown'],
  ['面向优秀本科生，须获得国家奖学金。', 'unknown'],
  ['面向本科生团员。', 'matched'],
  ['面向除本科生外的在校学生。', 'unknown'],
  ['学校已召开年度工作会议。2024年曾举行本科生座谈。', 'unknown'],
  ['面向软件学院本科生或计算机学院研究生。', 'matched'],
  ['面向全体师生。', 'matched'],
  ['去年面向本科生，但本次面向研究生。', 'unmatched'],
  ['面向全日制本科生。', 'unknown'],
  ['面向全体本科生，联系人：张老师。', 'matched'],
  ['参与对象：教职工，联系人：本科生志愿者。', 'unmatched'],
  ['面向教师子女中的本科生。', 'unknown'],
] as const)
  test(`对象初筛：${content}`, () => assert.equal(check(content).status, expected));

test('对象判断区分硕士/博士，并正确组合多组对象条件', () => {
  assert.equal(check('仅限硕士研究生', { education: 'doctor' }).status, 'unmatched');
  assert.equal(
    check('面向软件学院本科生或计算机学院研究生', { college: '计算机学院', education: 'master' })
      .status,
    'matched',
  );
  assert.equal(
    check('面向软件学院本科生或计算机学院研究生', { education: 'master' }).status,
    'unmatched',
  );
  assert.equal(check('面向2024、2025级本科生', { entryYear: 2023 }).status, 'unmatched');
});
test('缺失身份与特殊条件保持待判断，来源和历史日期不补造对象', () => {
  assert.equal(
    assessAudience({ content: '面向本科生', contentRevision: 1 }, emptyAudienceProfile).status,
    'unknown',
  );
  assert.equal(check('面向本科生党员').status, 'unknown');
  assert.equal(check('面向本科生', { education: '' }).status, 'unknown');
  assert.equal(check('面向本科及以上学历人员', { education: 'doctor' }).status, 'unknown');
  assert.equal(check('面向教师资格证持有人').status, 'unknown');
  assert.equal(
    check('面向全体本科生，地点：软件学院报告厅。', { college: '计算机学院' }).status,
    'matched',
  );
});
test('人工参与决定只适用于对应正文版本，保留准确的对象原文范围', () => {
  const notice = {
    content: '前言。\n面向：硕士研究生。\n结束。',
    contentRevision: 1,
    audienceOverride: { decision: 'include' as const, contentRevision: 1 },
  };
  const assessment = assessAudience(notice, profile);
  assert.equal(assessment.status, 'matched');
  assert.ok(assessment.manual);
  for (const e of assessment.evidence) assert.equal(notice.content.slice(e.start, e.end), e.text);
  const changed = assessAudience({ ...notice, contentRevision: 2 }, profile);
  assert.equal(changed.status, 'unmatched');
  assert.ok(changed.staleOverride);
  assert.equal(
    assessAudience(
      { ...notice, audienceOverride: { decision: 'exclude', contentRevision: 1 } },
      profile,
    ).status,
    'unmatched',
  );
});
