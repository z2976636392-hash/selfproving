# selfproving 项目记忆档案（新对话快速接手指南）

> 本文档保存在项目根目录 `d:\1\PROJECT_MEMORY.md`，新开对话时先阅读此文件即可 100% 恢复全部背景、偏好、最新进度与已踩坑记录，不会失忆。
> 每完成一次关键修改，均记入到 `PROJECT_MEMORY.md` 里面。
> **最后更新**：2026-12-10 21:19 (UTC+8)

## 1. 用户与产品核心设定
- **应用名称**：`selfproving`（包名 `com.xjtu.kaoyan.mech`）
- **目标院校与专业（个人自用版 App 内保留）**：西安交通大学 · 机械工程（专硕）
  - **对外宣传视频/演示偏好**：对外展示视频中**禁止出现西安交大 / 西交大 / 802 等院校字样**，统一定位为「专为数二、英二、机械工程专硕备考打造」，片头写「我用 Antigravity 制作了...」，画面底部小字写「此视频由 Antigravity 生成」。
- **初试日期**：`2027-12-19`
- **备考科目**：数学二（高数 + 线代）、英语二、机械设计基础（机械原理 + 机械设计）、思想政治理论（通用统考模板，支持在设置页自由增删与显隐）
- **架构原则**：离线优先（Offline-First），无自建后端、无需账号登录；所有学习数据、错题图片、聊天记录与 API Key 仅存于手机本地 IndexedDB（Dexie.js），支持全量 JSON 备份导入导出。**电脑关机后手机端所有离线功能、AI 对话（直连中转站）及云端热更新均可完全独立运行。**
- **AI 接口偏好**：默认全部留空（不硬编码默认服务商），由用户在「我的 → AI 助教接口配置」自行填写 OpenAI 兼容接口（实测已连通 `https://api1.feiyuapi.top`）、API Key 与模型。

## 2. 本机环境与构建约束
- **操作系统**：Windows（PowerShell 5.1 默认禁止 `.ps1` 脚本，所有命令必须用 `npm.cmd` / `npx.cmd`）。
- **已装工具**：Node.js v26、Python 3.13（含 `PIL` / `cv2` / `numpy` / `playwright`，Playwright 需用 `channel="msedge"` 启动本机 Edge）、`ffmpeg` / `ffprobe`、**Git (MinGit v2.56) + GitHub CLI `gh` v2.106**（已登录 `z2976636392-hash` 并配置好 `gh auth setup-git`，`d:\1` 已绑定远端 `origin/main`）；未装本地 Android SDK / Android Studio。
  - **网络代理注意**：本机 Windows Internet Settings 开启了系统代理 `http://127.0.0.1:65532`，`git` / `gh` 直连 GitHub 可能遇到 `Connection was reset`，执行推送或查询时需附带 `-c http.proxy=http://127.0.0.1:65532 -c https.proxy=http://127.0.0.1:65532`（或设置 `$env:HTTPS_PROXY`）。
- **打包与发布路径**：本地 `d:\1` 改完通过 `npm.cmd run test && npm.cmd run build` 后，直接一条 `git add -A && git commit && git push origin main` 一次性推送至 GitHub 仓库 `z2976636392-hash/selfproving`，触发 `.github/workflows/build-apk.yml` 云端构建（`.gitignore` 已屏蔽 `*.mp4`、`android/`、`node_modules/`、`dist/`）：
  - `publish-ota`：约 25–30 秒自动执行 `npm ci && npm run build`，打包 `dist.zip` + 带小写 SHA-256 `checksum` 的 `version.json` 发布到滚动 Release `ota-latest`。
  - `build-apk`：自动执行 `npx cap add android && npx cap sync android && ./gradlew assembleDebug` 产出 `selfproving-debug.apk`（若偶发 Maven Central `429 Too Many Requests` 限流不影响 `publish-ota`，重跑即可）。
- **更新方式**：手机已安装带 `@capgo/capacitor-updater` 的底座 APK（`v1.0.8`），并已通过 `publish-ota` 推送最新考纲极简杂志风重构热更新包（`f96a42a`）。以后改动前端代码只需上传修改的 `src/`（如改了依赖需同步上传 `package.json` + `package-lock.json`）到 GitHub，手机内点击「立即热更」即可免重装 APK 升级。

## 3. 五大底部栏目与核心功能（苹果极简杂志风全局布局）
> 2026-12-10 全局 UI 重构：采用暖石背景 `#F6F6F3` + 极细边框纯白卡片（`.apple-card`）+ 克制黑白/`#0F4C81` 单色视觉系统；底栏由 6 个精简为 **5 个主入口**（`今日 / 考纲 / AI / 复习 / 我的`，`src/components/BottomNav.tsx`），去掉冗余顶栏嵌套。2026-12-10 18:40 已进一步把**考纲页及四大子模块**全部移除渐变大横幅，统一为 `.apple-card` 紧凑进度头、一体化分组章节白卡、极简圆点语义评分按钮。2026-12-10 20:11 完成**全应用 UI 统一收尾与微动效升级**。2026-12-10 20:24 完成 **4 项高级质感升级**：① `.apple-card` 顶部内高光与双层暖灰弥散软阴影 + `JournalReader.tsx` 暖纸轻量纤维噪点纹理；② `BottomNav.tsx` 居中悬浮毛玻璃药丸 Dock + 各页面/AI 对话区安全距同步 + `DashboardPage.tsx` 衬线体大号倒计时与英文日期眉标；③ `DashboardPage.tsx` 新增专注计时**全屏禅模式（Zen Mode）**，支持暖石浅色 `#F6F6F3` / 暖炭深色 `#141413` 一键切换、呼吸圆环动效与安卓返回键退出；④ 接入 `@capacitor/haptics`（`src/utils/haptics.ts`）与 `@capacitor/status-bar`（`src/utils/statusBar.ts`）并生成极简杂志风桌面图标（`resources/icon.png` + `resources/android-res/`）接入 `build-apk.yml`（注：需安装新 APK 启用原生 Haptics / StatusBar / 新图标，旧底座 OTA 通过 `Capacitor.isPluginAvailable` 安全降级零报错）。2026-12-10 21:05 完成 **6 项 Apple Design Award 级质感升级（全量纯前端 OTA 生效，含修复 `VocabTrainer.tsx` Hook 顺序白屏问题）**：① 全局暖炭深色模式（`themeMode?: 'light' | 'dark' | 'system'` + `[data-theme="dark"]` `#141413` / `#1E1E1C` 视觉系统 + `syncStatusBarTheme` 联动）；② 闪卡跟手左右滑动手势（`src/utils/useSwipeCard.ts` 接入 `VocabTrainer.tsx` 与 `ReviewPage.tsx`）+ `DashboardPage.tsx` 任务弹性打勾与「ALL CLEAR」徽标；③ `JournalReader.tsx` 顶部 1.5px 阅读进度线、`Aa` 排版浮层（字号/行距/暖白·羊皮纸·暖炭纸色持久化）+ `src/utils/pronunciation.ts` Web Speech API 美音/英音安全朗读；④ `Math2Studio.tsx` 平滑三次贝塞尔面积渐变走势图（`src/utils/chartPath.ts`）+ `DashboardPage.tsx` 热力图深色气泡与周环比 + `SubjectsPage.tsx` 四科微圆环进度切换；⑤ `.skeleton-shimmer` 流光骨架屏替代词库/外刊加载转圈 + 杂志风细线衬线空状态；⑥ 纯前端 2x Canvas 杂志风备考打卡海报生成器（`src/utils/posterGenerator.ts`）。2026-12-10 21:14 完成 **5 项最终工艺级细节收官升级（全量纯前端 OTA 生效）**：① 灵动岛式全局毛玻璃 Toast（`src/utils/toastBus.ts` + `src/components/DynamicToast.tsx`）统一替换 `App.tsx` / `ReviewPage.tsx` / `JournalReader.tsx` / `AiTutorPage.tsx` / `AiExplainPage.tsx` 散落纯文本提示（保留 `AiExplainPage.tsx` 错因快捷修正条），并新增顶部安全区边缘羽化罩（`.top-edge-feather`）；② 全屏禅模式「离线白噪音氛围声景」（`src/utils/ambientAudio.ts` 纯 Web Audio API 实时合成 `rain` 细雨 / `library` 图书馆 / `warmth` 暖炉，250ms 平滑淡入淡出防爆音，退出禅模式自动释放）；③ AI 对话微打磨（`MarkdownMath.tsx` 围栏代码块右上角悬浮复制按钮、`AiExplainPage.tsx`/`AiTutorPage.tsx` 距底 >140px 圆形毛玻璃回底按钮与 `.streaming-cursor` 呼吸光标）及页面切换微过渡（`.animate-tab-enter` / `.animate-page-push`）；④ 错题照片沉浸看图器（`src/components/ImageLightbox.tsx` 支持双击 `1x/2.2x`、双指 Pinch `1x–4x`、放大拖拽平移、倍率显示与重置、`useBackHandler` 返回关闭）；⑤ 专注进度达标微光（`.animate-milestone-glow`）与红宝书今日词数递增弹性跳动（`.animate-num-pop`）。

1. **今日**（`src/pages/DashboardPage.tsx`）：杂志风倒计时报头、极简专注条、外刊/红宝书首页直达胶囊、基于系统时间戳的防锁屏/切后台**番茄ToDo式不定时长正向计时器**（`src/utils/pomodoroStorage.ts`，支持随时暂停/继续、停止并记入记录、放弃清零与 `HH:MM:SS` 时长显示）、今日任务清单（含模板导入与跨天顺延）、12 周专注热力图与连续打卡统计。
2. **考纲**（`src/pages/SubjectsPage.tsx`）：两行紧凑顶栏切换学科与子栏目，大幅压缩无效高度：
   - **数二**（`src/components/Math2Studio.tsx`）：公式结论（45 张，来源 `d:\purge\kaoyan\考研数学二_公式概念速查大全.md` → `src/data/math2Handbook.json`）、套路方法（内置 10 套 + 自定义）、模考真题（180 分钟计时 + 分数走势 SVG + 失分模块排行）、考纲章节。
   - **英二**（`src/components/VocabTrainer.tsx` + `src/components/JournalReader.tsx`）：
     - 2027 考研英语红宝书全量 **6,551 词 / 59 单元** 懒加载离线库（`src/data/hongbaoshu.json`），支持闪卡速刷、四选一测验、全书搜索与生词本。
     - **外刊精读 25 篇**（来源 `d:\purge\考研英语二_外刊精读25篇_含重点词汇与长难句解析.md` → 懒加载分包 `src/data/englishJournals.json`）：含 25 篇原文、583 条词汇搭配、100 个长难句拆解、12 组写作高分句型与 12 个抽象名词；点开篇目进入**独立全屏沉浸阅读界面**（正文/词汇/难句/笔记内嵌切换 + 暖白护眼纸张 + 裸读/标注模式），**点按任意单词底部立即浮出查词弹窗**联动红宝书与本篇词表一键入抽背本，首页亦提供「外刊精读 (25)」直达入口。
   - **机械**（`src/components/MechStudio.tsx`）：机械原理 **26 卡** + 机械设计 **39 卡**（共 65 张知识点记忆卡，来源 `d:\runse\机械原理-知识点与公式记忆卡.md` & `d:\runse\机械设计-知识点与公式记忆卡.md` → `src/data/mechCards.json`）、考纲章节。
   - **政治**及自定义科目：章节知识树与掌握度打卡。
3. **AI**（`src/pages/AiWorkspacePage.tsx` 统一整合 `AiExplainPage.tsx` 与 `AiTutorPage.tsx`）：
   - 2026-12-10 19:12 改版为参考 Cherry Studio 移动端极简留白布局：**单行极简顶栏**（`src/components/ai/AiTopBar.tsx`，左侧双横杠唤起侧滑抽屉 + 标题下附 `模型(端口)` 快捷弹层 + 右侧模式切换/新对话虚线泡）、**左侧滑出抽屉**（`src/components/ai/AiChatDrawer.tsx`，顶部搜索话题与消息 + 拍题/四科助教快捷入口 + 可折叠话题分组 + 底部接口设置入口）、**大留白对话画布**与**全圆角底部输入盒**（左下角学科/模式芯片、思考强度灯泡 `AiEffortChip`、相机/文件图标，右下角 `+` 菜单与圆形 `↑` 发送按钮）；保留 Markdown 笔记导出、单条重答、多模态拍题/文档解析、错因微调与本地进度摘要联动。
   - 2026-12-10 20:33 完成 **AI 思考进度可视化与响应提速优化**：① `src/utils/aiClient.ts` 新增跨 SSE chunk 流式 `<think>...</think>` 拆解器（`createThinkTagParser` / `splitThinkTags`）与 `onStageChange` 阶段通知，并优化 `buildOpenAiMessages` 对早期轮次图片与 >600 字长文档附件做上下文瘦身；② 新增 `src/components/ai/ThinkingProgressCard.tsx`（实时 0.1s 秒表、阶段文案、呼吸微光圆点、思考区自动平滑滚底、正文输出后自动折叠为摘要条、历史消息统一可折叠卡片）；③ 新增 `src/components/ai/useThrottledAiStream.ts` 对高频 SSE 回调做 55ms 节流批处理并在流结束/中断前立即 flush，降低手机端 KaTeX 重排卡顿。
  - 2026-12-10 20:43 完成 **模型切换抽屉、滑块思考强度与安卓原生 NativeSse 真流式插件升级**：① `src/components/ai/AiTopBar.tsx` 改用底部半屏抽屉（`.animate-sheet-up` + `useBackHandler` + 顶栏 `ChevronDown`），取消二级 Tab，多端口时顶部横向胶囊直切、按端口独立保存常用模型星标置顶（`favoriteModels`）；② `src/components/AiModelControls.tsx` 将 `AiEffortChip` 及思考强度面板改为 4 档分段式滑动条（`0=默认/auto, 1=低/low, 2=中/medium, 3=高/high`，支持拖动/点击刻度与 `hapticSelection` 触感反馈）；③ 新增零依赖原生插件 `resources/android-src/com/xjtu/kaoyan/mech/NativeSsePlugin.java` 与 `MainActivity.java`，并在 `.github/workflows/build-apk.yml` 自动注入 `android/app/src/main/java/`，`src/utils/nativeSse.ts` + `src/utils/aiClient.ts` 在安卓原生端优先走 `NativeSse` 彻底绕过 WebView CORS 实现真流式吐字与实时思考进度（**注**：`NativeSse` 为原生插件，需安装云端 `build-apk` 新编出的 APK 后生效，旧底座通过 `isNativeSseAvailable()` 安全降级保持原有 `CapacitorHttp` 兜底零报错）。
4. **复习**（`src/pages/ReviewPage.tsx`）：错题本（拍照/选图压缩存本地、错因筛选、导出 `.md`、点**「讲解变式」**直接带图跳入 AI 讲解举一反三，或点「AI 助教」）+ **按需入队抽背本**（`src/utils/reviewQueue.ts`）。
   - **重要设计约定**：抽背本初始保持 0 条（不预填未学卡片制造 `99+` 焦虑）；只有用户在数二/机械/红宝书/外刊标为「没记住 / 模糊 / 收藏」、在 AI 聊天点「存为卡片」或手动新建卡片时才进入抽背本按艾宾浩斯曲线提醒。
5. **我的**（`src/pages/SettingsPage.tsx` + `src/components/settings/`）：采用 iOS 设置分组列表 + 独立子页面架构，首页仅保留极简个人报头、近 7 天专注投入柱状图与 2 组 4 项入口菜单（右侧带实时状态/版本/体积摘要），点入各自独立子页面（带返回栏）管理 **AI 多端口接口**（`AiConfigPanel.tsx`，保留 `focusAiSection` 自动直达）、**考研目标与科目**（`GoalSubjectsPanel.tsx`）、**云端热更新 OTA**（`OtaUpdatePanel.tsx`）与 **JSON 备份/图片瘦身**（`BackupStoragePanel.tsx`）。

## 4. 已解决的关键技术坑（切勿回退）
- **KaTeX 版本必须锁定 `^0.16.47`**（`package.json`）：`rehype-katex@7.0.1` 依赖 `katex@^0.16.0`（输出 `.base` / `.strut`）；若升到 `katex@0.19.x` 会把 CSS 类名改为 `.katex-base` / `.katex-strut`，导致全应用公式样式错配失效。目前已统一去重为单一 `katex@0.16.47`。
- **全面数学公式预处理 `normalizeMathMarkdown()`**（`src/components/MarkdownMath.tsx`）：采用字符级扫描器，在严格保护围栏代码块、行内代码和已有 `$...$` 的前提下，自动规范单行/多行/行内嵌 `$$...$$`、`\[...\]`、`\(...\)`、粗体包裹公式以及裸 `\begin{aligned}...\end{aligned}` 等环境，且 `rehype-katex` 启用 `{ strict: false, throwOnError: false }`；配合消息气泡 `min-w-0 overflow-x-hidden` 与 `.katex-display` 手机端横向平滑滚动，彻底根治大模型输出 `\[...\]`/`\(...\)` 漏渲染或撑破气泡问题。
- **机械记忆卡排版修复**（`src/data/mechCards.json`）：已修复 `mech-p-16` 4 空格误触发代码块、`mech-p-18`/`mech-p-26` 表格 `<br>` 原样裸露、`mech-p-19` 加粗未闭合，并将 `mech-d-24`/`mech-d-25` 齿轮弯曲/接触超长公式升格为可横向滑动的块级公式。全量 65 张机械卡 + 45 张数二卡均已写入 `src/test/core.test.ts` 回归测试（0 报错、0 裸 `$`、0 溢出）。
- **Dexie 数据库版本**：当前为 `version(6)`（`src/db/database.ts`），含 15 张表（`v5` upgrade 清理早期旧卡片，`v6` 新增 `englishJournalProgress` 同步支持全量 JSON 备份恢复）。
- **安卓 WebView 防跨域**：中转站（如 `feiyuapi.top`）可能未配置 CORS；`src/utils/aiClient.ts` 在安卓原生环境自动对 `/models`、连通性测试及 `fetch` 失败时的对话走 `CapacitorHttp`，且裸域名自动补 `/v1`。
- **热更新强校验**：`@capgo/capacitor-updater@9.x` 强制要求 `download({ url, version, checksum })` 传入 `dist.zip` 的小写 SHA-256 校验码，且启动必须调用 `notifyAppReady()`；默认国内镜像 `https://ghfast.top/` 并带多镜像自动兜底（`src/utils/otaUpdater.ts`）。
- **GitHub Actions 环境**：Capacitor 9 要求 `node-version: '24'`，Gradle 构建使用 Java 21，且 `AndroidManifest.xml` 需保留 `android:usesCleartextTraffic="true"`。
- **安卓系统返回键防误退**：已安装原生插件 `@capacitor/app@^9.0.2` 并封装 LIFO 拦截栈 `src/utils/backHandler.ts`（`useBackHandler`）；在 `App.tsx` 中监听 `CapacitorApp.addListener('backButton')`（带 `Capacitor.isPluginAvailable('App')` 安全守卫兼容旧底座），按「最顶层弹层/阅读器/抽屉/设置子页 → 返回今日首页 → 2 秒内双击退出」分层处理。**注**：新增 `@capacitor/app` 属原生插件，需下载安装云端 `build-apk` 编译的新 APK 后才能在安卓端生效（纯 OTA 无法向旧底座注入原生插件）。
- **Markdown 表格内公式**：`MarkdownMath.tsx` 启用 `remark-gfm` + `remark-math` + `rehype-katex`，所有导入的 Markdown 表格里数学公式中的竖线 `|` 已统一转为 `\vert `，防止 GFM 误拆单元格。

## 5. 产品宣传视频成品（已完成）
- **成片路径**：`d:\1\selfproving_软件介绍_1080p.mp4`（1920×1080 / 30fps / 66.5 秒 / 8.42 MB / 124 BPM 纯轻快极简电子节拍，无语音旁白）。
- **风格与内容**：1:1 复刻用户指定的 Google/Antigravity 黑白高对比动效模板，包含：暗黑衬线荧光笔开场、纯白 4 模块选单、macOS 像素 Logo 终端与红绿代码 Diff、520 粒子真 3D 旋转星云 + 7 卫星轨道节点、浏览器 3 智能体拖拽拉框 + KPI 跳涨、横推镜头入 Antigravity 2×2 拖拽画布、2×2 工程动效四宫格（3D 蓝块 / CAD 蓝图 / 信号路由 / 5 色进度条）、10×5 四色马赛克转场、纯白贝塞尔架构图、15.4 秒 7 模块实机展示时间轴、LED 金色跑马灯四连大字、3D 等轴叠层玻璃片尾。
- **注意**：上传代码到 GitHub 时**不要上传 `*.mp4` 视频文件**。

## 6. 常用本地校验命令
```powershell
npm.cmd run test      # 运行 Vitest 单元测试（当前 35/35 通过，含 110 张公式卡、25 篇外刊与红宝书点词、AI 流式解析、防锁屏计时、白噪音与图片瘦身测试）
npm.cmd run build     # TypeScript 检查 + Vite 生产构建
npx.cmd cap sync android
```
