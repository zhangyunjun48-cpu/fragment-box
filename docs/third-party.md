# 第三方资源、许可与旧项目复用

本仓库自有代码采用 MIT 许可。第三方包保留各自许可证，实际安装版本由 package-lock.json 锁定；分发依赖时保留依赖自带 LICENSE/NOTICE。下面列出本次实际使用的直接依赖及许可，完整传递依赖见 lockfile 和安装包。

## 运行依赖

- React / React DOM 19.3.1 — MIT。
- React Router DOM 7.18.5 — MIT。
- Express 5.3.0 — MIT。
- Cheerio 1.2.0 — MIT，用于 HTML 正文清理和链接解析。
- Multer 2.5.0 — MIT，用于 multipart 文件上传。
- Zod 4.6.7 — MIT，用于业务与备份结构校验。
- JSZip 3.10.2 — MIT 或 GPL-3.0-or-later 双许可，本项目按 MIT 条款使用。
- Lucide React 0.577.0 — ISC，用于界面图标，未复制其他商业图标库。
- Node.js 24 内置 SQLite 接口；Node.js 和 SQLite 依其发行许可证使用，无额外原生 npm 数据库编译依赖。

## 开发与验证依赖

- Vite 8.3.8、@vitejs/plugin-react 6.3.0 — MIT。
- TypeScript 5.9.3 — Apache-2.0。
- tsx 4.23.15、concurrently 9.2.5、Prettier 3.10.1 — MIT。
- Playwright 1.65.1 — Apache-2.0；浏览器采用本机 Microsoft Edge，Edge 不打包进仓库。
- ical.js 2.2.1 — MPL-2.0，仅用于测试，独立解析生成的 ICS 文件；源码未修改，随 npm 包提供其许可。
- @types/node 24.19.2、@types/react / react-dom 19.3.0、@types/express 5.0.6、@types/multer 2.3.0 — MIT。

## 旧项目与素材边界

参考了用户已有三个项目：校园信息聚合（sdu-info-hub）、班级日程页面、综测工作流。参考内容包括正文清理和去重思路、时间与日程交互、活动阶段/材料登记/ICS 的流程。新仓库重新实现统一模型、多节点提取、确认事务、文件关联、备份恢复及七页前端，没有整包复制旧仓库，没有导入旧数据库、班级成员、私人成果材料、账号或 Key。现有旧项目的 24 项测试只是先前基线，本项目的测试计数单独记录。

界面方向来自用户已经提供的《新拟物强化 v3》三张示意图及载入动效说明。将其视觉规则转为 HTML/CSS/React，未把整张示意图当成可点击网页。产品 Logo 使用用户提供的“蝴蝶＋匣子＋碎片”图案，原图保存为 `public/product-logo.png`，未改动画面；导航通过 SVG 视口收拢外部留白，并用混合模式融入浅色底面。该资产保留原权利人的权利，不因源码 MIT 许可改变授权。`public/mark.svg` 为早期原型标记，已不用于产品导航或浏览器图标。界面图标使用 Lucide，没有引入外部摄影。系统中文字体不随仓库分发。按用户要求，开屏通过 CSS local() 使用本机已安装的 Franklin Gothic Medium Cond；该字体文件不复制、不打包，字体权利归原权利人。未安装时使用声明的系统后备字体。

README 截图来自实际运行应用中的仿真数据。10 条通知及 TXT 样例附件由 `server/demo.ts` 生成，明确标记仿真，不代表真实校园通知、成绩或获奖经历。联网来源验证只记录地址和正文长度，不把抓取到的完整第三方通知发布到仓库。原站正文及链接权利归其原权利人，应用保存的用户内容不因代码 MIT 许可而改换许可。

DeepSeek 是可选外部服务，不打包模型权重，不把其服务能力宣称为本地开发成果。API 使用仍受服务方条款约束。AI 协作范围另见 [AI 使用声明](ai-usage.md)。

演示视频中的人声由参赛者提供。后期在本机使用 faster-whisper／Whisper 生成字幕时码，FFmpeg 处理视频编码与音量；这些制作工具及模型权重不随应用源码分发，保留各自许可。
