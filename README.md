# 武科大宣讲会 (WUST Campus Talks)

参考 Apple HIG & Liquid Glass 视觉规范重构的武汉科技大学宣讲会与双选会排期应用（Web + Android 双端）。

## 快速访问与下载

- **在线网页版（GitHub Pages）**：https://attentionisyouneed.github.io/wust-talks/
- **实时 JSON 数据源**：https://attentionisyouneed.github.io/wust-talks/live-data.json
- **安卓 APK 最新版（v1.2.3）**：[点击直接下载 wust-talks-v1.2.3.apk](https://github.com/attentionisyouneed/wust-talks/releases/download/v1.2.3/wust-talks-v1.2.3.apk)
- **历史版本发布页**：https://github.com/attentionisyouneed/wust-talks/releases

## v1.2.3 核心特性（2026-12-26）

- **Apple HIG & Liquid Glass 界面**：克制灰阶底色（浅色 `#F5F5F7` / 深色 `#000000`）+ 单一 Apple Blue 强调色 `#0071E3`，极细边框与毛玻璃导航层，支持自动/浅色/深色主题联动系统状态栏。
- **多通道免登录官方同步**：绕开 2026-12-22 官网 `/teachin/index` 与 `/jobfair/index` 新增的学生登录墙，主通道切换至公开就业日历接口 `POST https://wust.91wllm.cn/default/date`，辅以公开首页 `GET /` 兜底。
- **详情登录墙秒级跳过**：遇到 `/user/login` 重定向立即锁定跳过后续详情请求，安卓端下拉刷新 `< 1 秒` 完成。
- **海外节点安全熔断**：当 GitHub Actions 美国云主机被楚天云（`58.49.203.143`）拦截超时时，保留既有排期并仅更新 `today` 与过期状态，退出码保持 `0`，不再误报红叉。
- **零 Git 依赖国内一键推送**：附带 [`scripts/push-to-github.mjs`](./scripts/push-to-github.mjs)，在国内电脑配置 `GITHUB_TOKEN` 即可自动抓取并推送更新至 `main` 分支触发 Pages 重新发布。

## 目录说明

- `app/src/main/assets/www/`：Web 前端资源与离线/云端快照（`index.html`、`styles.css`、`app.js`、`live-data.json`、`demo-data.js`）
- `app/src/main/java/cn/edu/wust/talks/MainActivity.java`：Android 原生壳（WebView + SwipeRefresh + 直连官网同步 + 系统日历/分享/剪贴板桥接）
- `scripts/sync-official-json.mjs`：纯 Node.js 零依赖官网同步脚本
- `scripts/push-to-github.mjs`：国内零 `git` 依赖一键同步推送脚本
- `.github/workflows/sync-wust-official.yml`：定时同步与 GitHub Pages 部署工作流
- `.github/workflows/release-apk.yml`：自动构建并发布 Android Release APK 工作流

详细部署与国内定时推送说明见 [`CLOUD-SYNC-GUIDE.md`](./CLOUD-SYNC-GUIDE.md)。
