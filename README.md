# 碎片匣

校园通知从收集、核对到行动和留档的一站式工作台。

**[开发文档与过程记录](docs/development.md)** · **[AI 使用声明](docs/ai-usage.md)** · **[验证记录](docs/verification.md)** · **[线上入口（需授权）](https://sduclass11.cn/fragment-box/)**

**[观看三分钟演示（1080p MP4）](https://github.com/zhangyunjun48-cpu/fragment-box/releases/download/v1.0.0/fragment-box-demo.mp4)** · **[视频与字幕下载](https://github.com/zhangyunjun48-cpu/fragment-box/releases/tag/v1.0.0)** · [分镜与旁白](docs/demo-script.md)

![今日行动：仿真演示空间](docs/screenshots/home.png)

## 一、项目简介

碎片匣面向需要处理班级、教务、竞赛和讲座通知的大学生，是协同码力实践挑战原创赛道赛题 3「校园信息碎片聚合与稍后读工具」的个人参赛作品。它保存原文，提出有依据的日期、地点、对象和材料候选，经人工核对后才创建活动、任务与材料清单。

本地规则无需 AI Key 即可使用；DeepSeek 提供可选增强。个人与演示空间的数据库和附件相互隔离，演示样例均为仿真内容。

## 二、功能说明

- 收集文字、公开网页链接或 UTF-8 TXT/Markdown；保留正文版本与候选依据，支持纯净阅读、分类、标签、收藏和搜索。
- 提取中文时刻、相对日期、跨年范围、课节、提前入场提醒、地点和材料。历史与落款默认不生成任务，可人工纠正；仅日期不补造钟点。
- 首次先设置基础身份，对象初筛显示符合、不匹配或待判断；明确不匹配可以人工指定仍需参与，再核对创建活动。
- 多任务、多材料与文件证据关联；上传和标记准备分开，进度实时刷新。通知核对、任务完成、材料准备、活动阶段独立。
- 收件箱四类计数；手机左滑露出删除，桌面行内、多选和 Delete；回收站可恢复，关联活动的通知受保护。
- Ctrl/Cmd+K 聚焦实时搜索，建议覆盖通知、任务和材料。统计可隐藏归档并保持下钻范围一致，日历支持 ICS，成果库可下载原附件。
- ZIP 备份包含七类数据、身份配置与实际附件；恢复先校验、生成快照，再覆盖当前空间。

## 三、使用方式

1. 在个人或演示空间填写基础身份。学生填写学历、学院和入学年份；原文未说明的资格仍需人工核对。
2. 三步引导可以跳过，在常驻使用说明和设置中可重开。体验或录制时选择「演示数据」，导入十条仿真样例。
3. 收集通知，定位原文并修正、排除候选，再确认创建活动。重新提取不覆盖人工修改和已确认任务。
4. 上传或关联材料，核对后点「标记已准备」。保存回执，主动调整阶段，完成后归档。
5. 设置中导出 ZIP；恢复时先查看校验数量，再在站内对话框确认覆盖。恢复前快照可再次导入。

首页、核对页和设置都有 AI 配置入口。配置 Key 不发送正文；调用前需同意发送当前标题和正文，附件不发送。默认 Key 在对应会话的服务内存中，新隐私窗口不会继承；勾选记住会写入服务端明文文件，不进入 Git、日志和备份。

线上入口需要授权班站账号。本地启动无需班站账号，核心流程无需 Key。来源自动更新要求服务运行；站内提醒要求页面打开，ICS 提醒由目标日历控制。

## 四、技术栈

React 19、TypeScript、React Router、Vite 8；Express 5、Node.js 24 内置 SQLite；Zod 校验，Cheerio 网页清理，Multer 上传，JSZip 备份，Lucide 图标。测试采用 Node 测试运行器及 Playwright。具体依赖版本由 package-lock.json 锁定。

前端通过同源 API 写入 SQLite，附件保存在磁盘。浏览器只保存阅读与引导偏好。

## 五、运行环境与启动步骤

需要 **Node.js 24 或更新版本、npm 和现代浏览器**，首次安装依赖需要联网。Windows 可双击「启动.bat」，或在仓库目录依次运行：

```shell
npm ci
npm run build
npm start
```

打开 [http://127.0.0.1:4317](http://127.0.0.1:4317)，Ctrl+C 停止。项目包含数据库、上传和恢复服务，不能通过静态文件服务器启动。

默认数据位于仓库同级的 `.fragment-box-data/`，分 real、demo 数据库、附件和恢复快照。PowerShell 可自定义目录与端口：

```powershell
$env:FRAGMENT_DATA_DIR = 'E:/fragment-box-data'
$env:PORT = '4317'
npm start
```

开发模式执行 `npm run dev`，访问 `http://127.0.0.1:5173`。`.env.example` 只是示例；如使用 `.env`，构建后以 `node --env-file=.env dist-server/server/index.js` 启动。

```shell
npm test
npm run build
npm run test:browser
npm run test:freeze
npm run test:experience
npm run test:inbox
npm run test:third-round
npm run test:submission
```

浏览器测试使用隔离临时数据，默认 Windows Edge。其他系统先执行 `npx playwright install chromium` 并设置 `BROWSER_CHANNEL=chromium`。测试不使用个人数据库。

当前 state 接口返回空间全量数据，分页与正文懒加载是后续优化。单附件上限 50 MB，备份压缩前后上限 150 MB；大视频建议存外链。来源可用性受网络和校园权限影响。OCR、系统后台推送和多人独立云空间尚未实现。

## 六、第三方资源来源与许可证声明

自有源码采用 [MIT](LICENSE)。版本与许可证见 [第三方资源说明](docs/third-party.md)，第三方包保留发行许可。Lucide 为 ISC，TypeScript 和 Playwright 为 Apache-2.0，JSZip 按 MIT 选项使用，测试依赖 ical.js 为 MPL-2.0。

Logo 和视觉参考由参赛者提供，素材保留原权利人权利；系统字体不打包。原站通知归原权利人，仓库提供仿真样例及来源配置。视频采用本机中文语音合成，并注明配音方式。

## 七、AI 工具使用声明

使用 **Codex（GPT-6 系列编码代理）**辅助实现、调试、测试、浏览器检查和文档整理。参赛者负责目标、需求取舍、视觉参考、修复优先级、实际验收与最终提交，详见 [带日期的开发过程](docs/development.md)。

运行时可选 **DeepSeek** 增强摘要、标签和候选。本地要点标注为本地结果；AI 候选检查结构、日期和逐字依据，仍需人工确认。无 Key、网络失败、余额不足或格式异常保留本地流程。

真实 AI 联调与视频状态按完成情况记录在 [AI 使用声明](docs/ai-usage.md)，模拟响应仅用于测试。密钥由使用者配置，不随源码或备份分发。
