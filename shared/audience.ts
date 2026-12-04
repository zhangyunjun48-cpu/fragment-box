import type { AudienceAssessment, AudienceProfile, Notice } from './types.js';

export const audienceLabels = { matched: '符合', unmatched: '不匹配', unknown: '待判断' };
export const emptyAudienceProfile: AudienceProfile = {
  version: 0,
  role: '',
  education: '',
  college: '',
  major: '',
  entryYear: null,
  graduationYear: null,
  campus: '',
  tags: [],
};
const normalize = (text: string) => text.replace(/山东大学|[\s，,、。；;：:（）()]/g, '');
type Result = 'yes' | 'no' | 'unknown';
type Check = { result: Result; reason: string };

// Only audience clauses are eligible evidence. A source's name, contact person,
// publication year and historical paragraphs never become participation limits.
export function audienceEvidence(content: string): AudienceAssessment['evidence'] {
  const found: AudienceAssessment['evidence'] = [];
  const pattern =
    /(?:参与对象|参赛对象|报名对象|参加对象|申报对象|申请对象|招生对象|服务对象|面向|仅限)[ \t]*[:：]?[ \t]*/g;
  const markers = [...content.matchAll(pattern)];
  for (const [index, match] of markers.entries()) {
    const start = match.index!;
    const prefix =
      content
        .slice(Math.max(0, start - 50), start)
        .split(/[\n。；;，,]/)
        .at(-1) || '';
    if (/去年|往年|此前|曾经|上一届|上次|原先/.test(prefix) && !/本次|本届|今年/.test(prefix))
      continue;
    const section = content.slice(start, markers[index + 1]?.index ?? content.length);
    const delimiter = section.search(/[\n。；;]/);
    const audienceSection = section.slice(0, delimiter < 0 ? section.length : delimiter);
    const nextField = audienceSection.search(
      /(?:[，,]|[ \t]+)\s*(?:联系人|联系电话|咨询|联系|电话|活动地点|地点|活动时间|时间|报名截止|报名方式|报名时间|提交材料|截止时间|注意事项|备注)[ \t]*(?:[:：]|在|为|是)?/,
    );
    const text = audienceSection
      .slice(0, nextField < 0 ? audienceSection.length : nextField)
      .replace(/[\s，,]+$/, '');
    if (text.length > match[0].trimEnd().length)
      found.push({ text, start, end: start + text.length });
  }
  return found;
}

function checkClause(raw: string, profile: AudienceProfile): Check[] {
  if (/以上|以下|学位/.test(raw))
    return [{ result: 'unknown', reason: '学历范围或学位条件需要人工核对' }];
  if (/非(?:党员|团员)|不含|不包括|除.+外/.test(raw))
    return [{ result: 'unknown', reason: '存在排除条件，需要人工核对适用范围' }];
  // Preferred candidates are not eligibility restrictions.
  const clause = raw.replace(
    /(?:[，,；;]\s*)?[^，,；;]*(?:优先考虑|优先报名|优先推荐|优先)[^，,；;]*/g,
    '',
  );
  const checks: Check[] = [];
  const add = (values: string[], actual: string, noun: string) => {
    if (!values.length) return;
    checks.push({
      result: !actual ? 'unknown' : values.includes(actual) ? 'yes' : 'no',
      reason: `${noun}要求：${values.join(' / ')}${actual ? `；你的设置：${actual}` : '；尚未填写'}`,
    });
  };
  const degrees: string[] = [];
  if (/本科|学士/.test(clause)) degrees.push('本科生');
  if (/研究生/.test(clause) && !/硕士|博士/.test(clause)) degrees.push('硕士研究生', '博士研究生');
  if (/硕士/.test(clause)) degrees.push('硕士研究生');
  if (/博士/.test(clause)) degrees.push('博士研究生');
  const degree = { undergraduate: '本科生', master: '硕士研究生', doctor: '博士研究生', '': '' }[
    profile.education
  ];
  const student = /学生|本科生|研究生|硕士生|博士生|本科毕业生|同学|师生/.test(clause);
  const staff = /教职工|教师(?!资格)|教工|行政人员|工作人员|师生/.test(clause);
  const alumni = /校友|往届毕业生/.test(clause);
  const other = /社会人士|社会人员|校外人员/.test(clause);
  const roles = [
    ...(student ? ['学生'] : []),
    ...(staff ? ['教职工'] : []),
    ...(alumni ? ['校友'] : []),
    ...(other ? ['其他'] : []),
  ];
  const role = { student: '学生', staff: '教职工', alumni: '校友', other: '其他', '': '' }[
    profile.role || (profile.education ? 'student' : '')
  ];
  add(roles, role, '身份');
  // "本科生及教职工" is a union of two role branches, not a degree limit on teachers.
  if (!(staff && role === '教职工') && !(alumni && role === '校友'))
    add([...new Set(degrees)], degree, '学历');
  for (const [suffix, actual, noun] of [
    ['级', profile.entryYear, '入学年份'],
    ['届', profile.graduationYear, '毕业年份'],
  ] as const) {
    const groups = [...clause.matchAll(new RegExp(`((?:20\\d{2}[、,，/\\s]*)+)${suffix}`, 'g'))];
    const years = groups.flatMap((m) => m[1].match(/20\d{2}/g) || []);
    add([...new Set(years)], actual ? String(actual) : '', noun);
  }
  for (const [suffix, actual, noun] of [
    ['学院', profile.college, '学院'],
    ['专业', profile.major, '专业'],
    ['校区', profile.campus, '校区'],
  ] as const) {
    // Strip introductory language before extracting named units. Generic "各学院"
    // is not a restriction; short "青岛校区" and "软件工程专业" remain explicit.
    const cleaned = normalize(
      clause.replace(
        /^(?:参与对象|参赛对象|报名对象|参加对象|申报对象|申请对象|招生对象|服务对象|面向|仅限)[\s:：]*/,
        '',
      ),
    )
      .replace(/全体|在校|本校|所有|来自|就读于|限于|仅限|限|的/g, '')
      .replace(/本科生|研究生|硕士生|博士生|学生|师生|教职工|教师|毕业生|20\d{2}[级届]/g, '|')
      .replace(/(学院|专业|校区)/g, '$1|');
    const names = [...cleaned.matchAll(new RegExp(`([\\u4e00-\\u9fa5]{1,14}${suffix})`, 'g'))]
      .map((m) => m[1])
      .filter(
        (name) =>
          !new RegExp(`^(各|各个|相关|不限|任何|全部|所有|各类|所)[${suffix}]*$`).test(name),
      );
    if (names.length)
      add(
        names.map(normalize),
        normalize(actual.endsWith(suffix) ? actual : actual ? actual + suffix : ''),
        noun,
      );
  }
  const tags = [
    ...new Set(
      clause.match(/(?<!非)(?:中共党员|预备党员|党员|共青团员|团员|学生干部|应届毕业生)/g) || [],
    ),
  ];
  for (const tag of tags) {
    const accepted = tag.includes('党员')
      ? ['中共党员', '党员', '预备党员']
      : tag.includes('团员')
        ? ['共青团员', '团员']
        : [tag];
    // Missing special-status tags mean unknown, not a negative assertion.
    checks.push({
      result: profile.tags.some((t) => accepted.includes(t)) ? 'yes' : 'unknown',
      reason: `需核对身份条件：${tag}`,
    });
  }
  if (
    /非(?:党员|团员)|不含|不包括|除.+外|须|必须|满足|具有|获得|通过|成绩|绩点|资格|年龄|经验|工作年限|大[一二三四五]|年级|应届|全日制|学籍|户籍|国籍|民族|性别|男生|女生|贫困|家庭困难|奖学金|优秀|排名|已报名|已注册|正式党员|学位|以上|以下|子女|家属|配偶/.test(
      clause.replace(/应届毕业生/g, ''),
    )
  ) {
    checks.push({ result: 'unknown', reason: '存在额外资格或排除条件，需要人工核对' });
  }
  if (!checks.length) checks.push({ result: 'unknown', reason: '未识别到足够明确的身份条件' });
  return checks;
}

function audienceBranches(raw: string, profile: AudienceProfile): Check[] {
  if (!/或/.test(raw)) return checkClause(raw, profile);
  const branches = raw.split(/或者|或/).filter(Boolean);
  const dimensions = [/学院/, /专业/, /校区/, /20\d{2}级/, /20\d{2}届/].filter((pattern) =>
    pattern.test(raw),
  );
  const checked = branches.map((branch) => {
    const checks = checkClause(branch, profile);
    if (dimensions.some((pattern) => !pattern.test(branch)))
      checks.push({ result: 'unknown', reason: '多组对象中有条件归属不明确，请核对完整原文' });
    return checks;
  });
  const yes = checked.find((checks) => checks.every((c) => c.result === 'yes'));
  if (yes) return yes;
  if (checked.every((checks) => checks.some((c) => c.result === 'no')))
    return [
      {
        result: 'no',
        reason: `所列对象均不匹配：${checked
          .flat()
          .filter((c) => c.result === 'no')
          .map((c) => c.reason)
          .join('；')}`,
      },
    ];
  return [{ result: 'unknown', reason: '多组参与对象尚不能明确判断，请人工核对' }];
}

export function assessAudience(
  notice: Pick<Notice, 'content' | 'contentRevision' | 'audienceOverride'>,
  profile: AudienceProfile,
): AudienceAssessment {
  const evidence = audienceEvidence(notice.content);
  const override = notice.audienceOverride;
  const validOverride = override?.contentRevision === notice.contentRevision;
  if (validOverride)
    return {
      status: override!.decision === 'include' ? 'matched' : 'unmatched',
      reasons: [override!.decision === 'include' ? '已人工指定仍需参与' : '已人工指定不作为活动'],
      evidence,
      manual: true,
      staleOverride: false,
    };
  const base = { evidence, manual: false, staleOverride: Boolean(override && !validOverride) };
  if (!evidence.length)
    return { ...base, status: 'unknown', reasons: ['原文未明确面向对象，请人工核对'] };
  if (evidence.some((e) => e.text.length > 800))
    return { ...base, status: 'unknown', reasons: ['对象段落较长，需要人工核对完整限制条件'] };
  const branches = evidence.map((e) => audienceBranches(e.text, profile));
  // Distinct audience clauses can be alternatives. Contradictory paragraphs
  // never become a confident positive or an automatic rejection.
  const results = branches.map((checks) =>
    checks.some((c) => c.result === 'no')
      ? 'no'
      : checks.every((c) => c.result === 'yes')
        ? 'yes'
        : 'unknown',
  );
  const contradictory = results.includes('yes') && results.includes('no');
  const status = contradictory
    ? 'unknown'
    : results.every((r) => r === 'yes')
      ? 'matched'
      : results.every((r) => r === 'no')
        ? 'unmatched'
        : 'unknown';
  return {
    ...base,
    status,
    reasons: [
      ...new Set([
        ...(contradictory ? ['不同对象表述存在冲突，请人工核对'] : []),
        ...branches
          .flat()
          .filter((c) => status === 'matched' || c.result !== 'yes')
          .map((c) => c.reason),
      ]),
    ],
  };
}
