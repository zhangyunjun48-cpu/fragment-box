import { validDate, today, addDays } from '../shared/dates.js';
import type { Extraction, ExtractionKind } from '../shared/types.js';
import { classStart } from '../shared/class-times.js';
export type Candidate = Omit<
  Extraction,
  'id' | 'version' | 'createdAt' | 'updatedAt' | 'noticeId' | 'noticeRevision'
>;
const pad = (n: number) => String(n).padStart(2, '0');
const categoryRules = [
  ['竞赛科创', /竞赛|大赛|挑战杯|科创|比赛|设计赛/],
  ['科研训练', /科研|研究训练|SRT|实验室/],
  ['志愿服务', /志愿|义工/],
  ['评优奖助', /奖学金|评优|助学|资助/],
  ['实习就业', /实习|招聘|就业/],
  ['选课考试', /选课|考试|成绩/],
  ['讲座活动', /讲座|报告会|论坛|沙龙/],
] as const;
export function classify(title: string, content = ''): string {
  for (const text of [title, content])
    for (const [category, pattern] of categoryRules) if (pattern.test(text)) return category;
  return '其他';
}
const historical = (text: string) =>
  /已(?:经)?(?:发布|发出|发送|发放|发|公布|召开|举行|结束|完成|提交)|曾(?:于|在)|此前.*(?:发布|召开)|往年/.test(
    text,
  );

function isSignature(content: string, start: number, end: number, time: string | null): boolean {
  if (time) return false;
  const lineStart = content.lastIndexOf('\n', start - 1) + 1;
  const next = content.indexOf('\n', end);
  const lineEnd = next < 0 ? content.length : next;
  const prefix = content.slice(lineStart, start).trim();
  const suffix = content
    .slice(end, lineEnd)
    .trim()
    .replace(/[。．.]$/, '');
  const metadata = /^(?:落款(?:日期)?|发文日期|发布日期|印发日期)[：:\s]*$/;
  if (metadata.test(prefix) && !suffix) return true;
  if (prefix || suffix || content.slice(lineEnd).trim()) return false;
  const previous = content.slice(0, lineStart).trim();
  if (!previous) return false;
  const lastLine = previous.split('\n').at(-1)!.trim();
  if (metadata.test(lastLine)) return true;
  // A date on the line below an explicit schedule label is still an event date.
  if (
    /^(?:请)?(?:于|在)?(?:以下|下列|如下)?(?:时间|日期|报名|提交|截止|截至|活动|考试|开会|比赛|讲座|集合|报到|签到|作品提交)(?:截止|开始|结束|时间|日期|前完成提交)*[：:\s]*$/.test(
      lastLine,
    ) ||
    /(?:以下|下列|如下).*(?:日期|时间)|(?:日期|时间|截止)[：:]$/.test(lastLine)
  )
    return false;
  return (
    /(?:委员会|办公室|学院|学校|班委会|班委|班级|团支部|学生会|体育委员|学习委员)$/.test(
      lastLine,
    ) || /截止|截至|提交|报名|上交|报送|举行|举办|召开|开会|上台讲/.test(previous)
  );
}

function number(value: string): number {
  if (/^\d+$/.test(value)) return Number(value);
  const digits: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  if (value.includes('十')) {
    const [tens, units] = value.split('十');
    return (tens ? digits[tens] : 1) * 10 + (units ? digits[units] : 0);
  }
  return digits[value] ?? NaN;
}
function clock(text: string): {
  time: string | null;
  consumed: number;
  nextDay: boolean;
  note: string;
} {
  const period =
    /^[ \t]*第[ \t]*(\d{1,2}|[一二两三四五六七八九十]{1,3})[ \t]*(大节(?:课)?|小节(?:课)?|节课)/.exec(
      text,
    );
  if (period) {
    const time = classStart(number(period[1]), period[2].startsWith('大'));
    return {
      time,
      consumed: period[0].length,
      nextDay: false,
      note: time
        ? `按山大班级课表作息将“${period[0].trim()}”换算为 ${time}`
        : `课表未配置“${period[0].trim()}”，时刻需人工核对`,
    };
  }
  const match =
    /^[ \t]*(上午|中午|下午|晚上|夜间|凌晨|早上|傍晚)?[ \t]*(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})[ \t]*(?:[:：](\d{1,2})|[点时](?:[ \t]*(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})分?|半)?)/.exec(
      text,
    );
  if (!match) return { time: null, consumed: 0, nextDay: false, note: '' };
  let hour = number(match[2]);
  const minute = /半$/.test(match[0]) ? 30 : number(match[3] || match[4] || '0');
  if (/下午|晚上|夜间|傍晚/.test(match[1] || '') && hour >= 1 && hour < 12) hour += 12;
  if (match[1] === '中午' && hour >= 1 && hour < 3) hour += 12;
  if (/上午|早上|凌晨/.test(match[1] || '') && hour === 12) hour = 0;
  if (hour === 24 && minute === 0)
    return {
      time: '00:00',
      consumed: match[0].length,
      nextDay: true,
      note: '原文 24:00 已换算为次日 00:00',
    };
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || minute < 0 || minute > 59)
    return {
      time: null,
      consumed: match[0].length,
      nextDay: false,
      note: '原文时刻无效，请人工核对',
    };
  return {
    time: `${pad(hour)}:${pad(minute)}`,
    consumed: match[0].length,
    nextDay: false,
    note: '',
  };
}

function action(
  before: string,
  after: string,
  expression: string,
): { kind: ExtractionKind; label: string } {
  const pattern =
    /作品提交(?:截止)?|提交(?:截止|时间)?|报送|上交|交齐|补交|交(?=$|[\s，,。；;]|报名表|发票|作文|材料|作业|论文|作品)|报名(?!表|材料)(?:截止|时间|开始)?|注册(?:截止|时间)?|申请(?!书|表)(?:截止|时间)?|作品征集|活动开始|活动时间|比赛时间|讲座时间|评审会开始|开始评审|开幕|活动结束|闭幕|公布|领取|举行|举办|召开|上台讲|演讲|开会|答辩|展示|汇报/g;
  const preceding = [...before.matchAll(pattern)].at(-1);
  const following = [...after.matchAll(pattern)][0];
  const match =
    following &&
    (!preceding || following.index! < before.length - preceding.index! - preceding[0].length)
      ? following
      : preceding || following;
  const word = match?.[0] || '';
  const source = match === preceding ? before : after;
  let label = word;
  if (match && /提交|报送|上交|交齐|补交|^交$|公布|领取|举行|举办|召开/.test(word)) {
    const tail =
      source
        .slice(match.index! + word.length)
        .replace(/^[ \t:：]+/, '')
        .match(/^[\p{L}（）()·]{1,20}/u)?.[0] || '';
    label =
      (word === '交' ? '提交' : word) +
      tail.replace(/(?:截止|之前|以前|前|时间|日期|将于|于)$/, '');
    if (match === following && /^(?:提交|上交|交)$/.test(word) && !tail) {
      const object = before.match(/(报名表|申请表|发票|作文|作业|论文|作品|材料)[ \t]*$/)?.[1];
      if (object) label = `${object}提交`;
    }
  }
  if (/报名|注册|申请/.test(word)) return { kind: 'registration', label: label || '报名截止' };
  if (/提交|报送|上交|交齐|补交|^交$|作品征集/.test(word))
    return { kind: 'submission', label: label || '提交材料' };
  if (/结束|闭幕/.test(word)) return { kind: 'end', label };
  if (
    /开始|活动时间|比赛时间|讲座时间|开幕|举行|举办|召开|上台讲|演讲|开会|答辩|展示|汇报/.test(word)
  )
    return { kind: 'start', label };
  return {
    kind: 'other',
    label:
      label ||
      (before.trim() + after.trim()).replace(/^[\s:：]+|[\s:：]+$/g, '').slice(0, 24) ||
      expression,
  };
}

export function extract(content: string, referenceDate = today()): Candidate[] {
  const result: Candidate[] = [];
  function push(
    kind: ExtractionKind,
    value: string,
    start: number,
    end: number,
    extra: Partial<Candidate> = {},
  ) {
    result.push({
      kind,
      value,
      date: null,
      time: null,
      evidence: content.slice(start, end),
      start,
      end,
      inferredYear: false,
      status: 'pending',
      origin: 'rule',
      condition: '',
      actionLabel: '',
      temporalRole: 'actionable',
      inferenceNote: '',
      ...extra,
    });
  }
  const tokens: {
    start: number;
    end: number;
    date: string;
    inferredYear: boolean;
    note: string;
  }[] = [];
  const absolute = /(?:(20\d{2})\s*[年.\/-]\s*)?(\d{1,2})\s*[月.\/-]\s*(\d{1,2})(?:\s*日)?/g;
  let previous: (typeof tokens)[number] | undefined;
  for (const match of content.matchAll(absolute)) {
    const start = match.index!,
      end = start + match[0].length;
    if (
      /[\dA-Za-z/]/.test(content[start - 1] || '') ||
      (/\d/.test(content[end] || '') && !/日$/.test(match[0]))
    )
      continue;
    let year = Number(match[1] || referenceDate.slice(0, 4));
    const prefix = content.slice(Math.max(0, start - 8), start);
    const range =
      previous && /^\s*[-—~～至到]\s*(?:次年|翌年)?\s*$/.test(content.slice(previous.end, start));
    if (
      !match[1] &&
      previous &&
      (/次年|翌年|明年/.test(prefix) ||
        (range && +previous.date.slice(5, 7) >= 11 && +match[2] <= 2))
    )
      year = +previous.date.slice(0, 4) + 1;
    else if (!match[1] && range && previous) year = +previous.date.slice(0, 4);
    const date = `${year}-${pad(+match[2])}-${pad(+match[3])}`;
    if (!validDate(date)) continue;
    previous = {
      start,
      end,
      date,
      inferredYear: !match[1],
      note: match[1] ? '' : `年份按通知参考日期 ${referenceDate} 推定为 ${year}年`,
    };
    tokens.push(previous);
  }
  for (const match of content.matchAll(
    /今天|今日|明天|明日|后天|(?:本|这|下)周[一二三四五六日天]|下(?:个)?月\s*(\d{1,2})\s*日/g,
  )) {
    const expression = match[0];
    let date = referenceDate;
    if (/明天|明日/.test(expression)) date = addDays(date, 1);
    else if (expression === '后天') date = addDays(date, 2);
    else if (expression.includes('周')) {
      const weekday = new Date(date + 'T12:00:00+08:00').getUTCDay();
      const target = '一二三四五六日'.indexOf(expression.at(-1)!.replace('天', '日'));
      date = addDays(date, -((weekday + 6) % 7) + target + (expression.startsWith('下') ? 7 : 0));
    } else if (expression.includes('月')) {
      const month = Number(date.slice(5, 7));
      date = `${Number(date.slice(0, 4)) + (month === 12 ? 1 : 0)}-${pad((month % 12) + 1)}-${pad(Number(match[1]))}`;
    }
    if (validDate(date))
      tokens.push({
        start: match.index!,
        end: match.index! + expression.length,
        date,
        inferredYear: false,
        note: `按通知参考日期 ${referenceDate} 推断“${expression}”`,
      });
  }
  tokens.sort((a, b) => a.start - b.start);
  let preceding: { end: number; candidate: Candidate } | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const sentenceStart =
      Math.max(
        content.lastIndexOf('\n', token.start - 1),
        content.lastIndexOf('。', token.start - 1),
        content.lastIndexOf('；', token.start - 1),
        content.lastIndexOf(';', token.start - 1),
      ) + 1;
    const nextBreak = content.slice(token.end).search(/[\n。；;]/);
    const sentenceEnd = nextBreak < 0 ? content.length : token.end + nextBreak;
    const before =
      content
        .slice(Math.max(sentenceStart, tokens[i - 1]?.end || 0), token.start)
        .split(/[，,]/)
        .at(-1) || '';
    const after = content
      .slice(token.end, Math.min(sentenceEnd, tokens[i + 1]?.start ?? content.length))
      .split(/[，,]/)[0];
    const parsedClock = clock(after);
    const selectedAction = action(
      before,
      after.slice(parsedClock.consumed),
      content.slice(token.start, token.end),
    );
    const role = isSignature(content, token.start, token.end, parsedClock.time)
      ? 'signature'
      : historical(before + after)
        ? 'historical'
        : 'actionable';
    push(selectedAction.kind, token.date, sentenceStart, sentenceEnd, {
      date: parsedClock.nextDay ? addDays(token.date, 1) : token.date,
      time: parsedClock.time,
      inferredYear: token.inferredYear,
      actionLabel: role === 'signature' ? '通知落款' : selectedAction.label,
      temporalRole: role,
      inferenceNote: [
        token.note,
        parsedClock.note,
        role === 'signature' ? '独立的落款或发布日期，默认不生成行动任务；可人工改为行动时间' : '',
      ]
        .filter(Boolean)
        .join('；'),
    });
    const candidate = result.at(-1)!;
    if (
      preceding &&
      /^\s*[-—~～至到]\s*(?:次年|翌年)?\s*$/.test(content.slice(preceding.end, token.start))
    ) {
      if (preceding.candidate.kind === 'start') {
        candidate.kind = 'end';
        candidate.actionLabel = '活动结束';
      } else if (
        preceding.candidate.kind === 'registration' ||
        preceding.candidate.kind === 'submission'
      ) {
        candidate.kind = preceding.candidate.kind;
        candidate.actionLabel = preceding.candidate.actionLabel;
        preceding.candidate.kind = 'other';
        preceding.candidate.actionLabel =
          candidate.kind === 'registration' ? '报名开始' : '提交开始';
      }
    }
    preceding = { end: token.end + parsedClock.consumed, candidate };
    if (
      candidate.time &&
      role === 'actionable' &&
      !['registration', 'submission', 'end'].includes(candidate.kind)
    ) {
      const reminderText = content.slice(
        token.end + parsedClock.consumed,
        Math.min(sentenceEnd, tokens[i + 1]?.start ?? content.length),
      );
      const reminder =
        /提前[ \t]*(\d{1,3}|[零〇一二两三四五六七八九十]{1,3})[ \t]*分钟[^。；;\n]{0,60}?(入场|签到|报到|集合)/.exec(
          reminderText,
        );
      if (
        reminder &&
        !/(?:不必|无需|不用|不要)[ \t]*$/.test(reminderText.slice(0, reminder.index))
      ) {
        const minutes = number(reminder[1]);
        if (Number.isFinite(minutes) && minutes > 0) {
          const instant = new Date(`${candidate.date}T${candidate.time}:00Z`);
          instant.setUTCMinutes(instant.getUTCMinutes() - minutes);
          const date = instant.toISOString().slice(0, 10),
            time = instant.toISOString().slice(11, 16);
          push(
            'other',
            date,
            token.start,
            token.end + parsedClock.consumed + reminder.index + reminder[0].length,
            {
              date,
              time,
              actionLabel: `提前${reminder[2]}`,
              inferredYear: candidate.inferredYear,
              inferenceNote: [
                token.note,
                `按活动时间 ${candidate.date} ${candidate.time} 提前${minutes}分钟，提醒时间为 ${date} ${time}`,
              ]
                .filter(Boolean)
                .join('；'),
            },
          );
        }
      }
    }
  }

  const cleanLocation = (value: string) =>
    value
      .trim()
      .replace(/^.*\d日(?:[上午下午中午晚上凌晨\d点时:： ]*)/, '')
      .replace(
        /^(?:(?:会议|活动|比赛|举办)?地点[ \t]*[:：]?[ \t]*|(?:请|务必|需|须)?[ \t]*(?:提前[ \t]*(?:\d+|[一二两三四五六七八九十]+)[ \t]*分钟[ \t]*)?(?:前往|到达|到|在)[ \t]*)/,
        '',
      )
      .replace(/(?:入场|签到|报到|举行|举办|召开)[^\n]*$/, '')
      .trim();
  const addLocation = (value: string, start: number, end: number) => {
    const cleaned = cleanLocation(value);
    if (cleaned && !result.some((c) => c.kind === 'location' && c.value === cleaned))
      push('location', cleaned, start, end);
  };
  for (const match of content.matchAll(
    /(?:活动地点|比赛地点|举办地点|地点)[ \t]*[:：][ \t]*([^\n。；]+)/g,
  ))
    addLocation(match[1], match.index!, match.index! + match[0].length);
  for (const match of content.matchAll(
    /在[ \t]*([^，,。；;\n]{2,60}?)(?=举行|举办|开展|进行|开会|集合|报到|签到|入场|召开)/g,
  ))
    if (/校区|教室|报告厅|会议室|咖啡厅|礼堂|体育馆|实验室|楼|线上|腾讯会议/.test(match[1]))
      addLocation(match[1], match.index!, match.index! + match[0].length);
  for (const match of content.matchAll(
    /[^\s，,。；;\n：:在于]{1,28}(?:报告厅|会议室|咖啡厅|教室|体育馆|实验室|礼堂)/g,
  )) {
    const value = match[0]
      .replace(/^.*\d日(?:[上午下午中午晚上凌晨\d点时:： ]*)/, '')
      .replace(/^(?:地点|会议地点|活动地点|前往|到达|请到|到)/, '');
    if (value && !result.some((c) => c.kind === 'location' && c.value.includes(value)))
      addLocation(value, match.index!, match.index! + match[0].length);
  }
  for (const match of content.matchAll(
    /(?:参与对象|参赛对象|报名对象|面向|参加对象)[ \t]*[:：]?[ \t]*([^\n。；]+)/g,
  ))
    push('audience', match[1].trim(), match.index!, match.index! + match[0].length);

  const materialNames =
    /报名表|登记表|申请表|申请书|项目计划书|研究计划|计划书|演示视频|视频|发票|学生证明|身份证明|获奖证明|证明材料|作品说明|作品文件|作品链接|作品文档|成绩单|成员参与排名|成员名单|授权书|承诺书|复印件|作文|论文/g;
  for (const clause of content.matchAll(/[^\n。；;]+/g)) {
    const text = clause[0];
    const heading =
      /(?:提交材料|必交材料|材料要求|须提交|需提交|请提交|提交内容)[ \t]*[:：]?[ \t]*(.*)/.exec(
        text,
      );
    if (
      !heading &&
      !/(?:需|须|请|务必|提交|报送|附上|提供|携带|上交|交齐|补交|上传|交(?=报名表|发票|作文))/.test(
        text,
      )
    )
      continue;
    if (historical(text) && !/还需|仍需|请|须|务必/.test(text)) continue;
    const names = new Set([...text.matchAll(materialNames)].map((m) => m[0]));
    if (heading) {
      for (const item of heading[1].split(/[、，,]|以及|和|及/)) {
        const name = item.trim().replace(/^[与\s]+|[等\s]+$/g, '');
        if (
          !name ||
          names.has(name) ||
          /缺一不可|交齐|截止|[年月日]|\d|务必|必须|及时|请|提交|须|需|齐全|另行通知/.test(name)
        )
          continue;
        if (/^[\p{L}（）()·_-]{2,24}$/u.test(name) && ![...names].some((n) => name.includes(n)))
          names.add(name);
      }
    }
    const condition = /团队|组队/.test(text)
      ? '团队参赛时适用'
      : /可选|自愿|建议/.test(text)
        ? '可选材料'
        : '';
    for (const name of names)
      push('material', name, clause.index!, clause.index! + text.length, { condition });
  }
  return result.filter(
    (c, i, all) =>
      all.findIndex(
        (x) =>
          x.kind === c.kind &&
          x.value === c.value &&
          x.date === c.date &&
          x.time === c.time &&
          x.condition === c.condition &&
          x.temporalRole === c.temporalRole,
      ) === i,
  );
}
