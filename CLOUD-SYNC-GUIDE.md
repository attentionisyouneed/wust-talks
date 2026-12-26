# 云端自动同步部署指南（完全免费平替 Muse）

本项目已内置**双通道免 Muse 自动更新架构**，即使不部署云端，手机 APK 本身也已具备原生 `HttpsURLConnection` 秒级直连与每 2 小时开屏静默刷新能力；如果你还希望获得一个 **24 小时云端无人值守更新的网页网址 + 云端 JSON 数据源**（完全替代遗失的 Muse 账号），只需花 2 分钟推送到免费 GitHub 仓库即可。

---

## 一、两套自动同步机制说明

1. **手机 APK 内置直连（开箱即用，零配置）**
   - 安卓客户端通过 Java 原生 `HttpsURLConnection` 直接请求武科大就业网移动端静态页并内置 `zlib + Base64` 公告解码器。
   - **自动更新**：每次打开 App 时，若距离上次同步超过 2 小时，后台自动静默刷新最新排期。
   - **手动更新**：下拉页面或点击右上角「同步官网」，约 **1 秒**即可拉取官网最新宣讲会、双选会与取消状态。

2. **GitHub Actions + GitHub Pages 免费云端定时任务（替代 Muse 云端持续运行）**
   - 仓库内已配置好工作流 [`.github/workflows/sync-wust-official.yml`](./.github/workflows/sync-wust-official.yml) 与零依赖抓取脚本 [`scripts/sync-official-json.mjs`](./scripts/sync-official-json.mjs)。
   - 每 **2 小时**（`15 */2 * * *`）自动在 GitHub 免费云主机上抓取 `https://wust.91wllm.cn` 最新排期、职位与取消原因，自动提交更新 `live-data.json` 并发布最新网页到 GitHub Pages。

---

## 二、3 步开启 GitHub 云端无人值守更新

### 第 1 步：在 GitHub 新建公开仓库并推送代码

在 `D:\Antigravity workspace\wust-talks-android` 目录下打开终端运行：

```powershell
cd "D:\Antigravity workspace\wust-talks-android"
git init
git add .
git commit -m "feat: WUST campus talks Apple HIG app + auto sync"
git branch -M main
git remote add origin https://github.com/<你的GitHub用户名>/wust-talks.git
git push -u origin main
```

### 第 2 步：开启 GitHub Pages（仅需点一次）

1. 打开你的 GitHub 仓库页面 → 点击顶部 **Settings** → 左侧 **Pages**。
2. 在 **Build and deployment → Source** 下拉框中选择 **`GitHub Actions`**。
3. 切回顶部 **Actions** 标签页，点击左侧 `Sync WUST Official Talks & Deploy Pages` → 点击右侧 **`Run workflow`** 立即触发首次云端抓取与发布。

完成后你将直接获得：
- **永久自动更新的在线网页地址**：`https://<你的GitHub用户名>.github.io/wust-talks/`
- **云端实时 JSON 接口地址**：`https://<你的GitHub用户名>.github.io/wust-talks/live-data.json`

### 第 3 步（可选）：将云端 JSON 绑定到手机 App

打开手机 App → 底部「我的」→「云端自动源（替代 Muse）」→ 点击「配置」，填入上面的 `live-data.json` 地址并保存，即可实现云端定时源与手机原生直连双重保障。

---

## 三、2026-12-22 后官网策略变更与国内一键推送（重要）

2026 年 12 月 22 日起，`wust.91wllm.cn` 同时调整了两项安全策略：
1. **列表页与详情页开启学生登录墙**：`/teachin/index`、`/jobfair/index` 与 `/teachin/view/id/*` 会 `302` 跳转到 `/user/login`。现已切换为免登录公开接口 `POST /default/date`（就业日历 JSON）与公开首页 `GET /`。
2. **湖北省政务云（楚天云）对海外 IP 拦截**：GitHub Actions 美国云主机直连 `58.49.203.143` 可能超时。抓取脚本现已内置**安全熔断机制**（海外无法连通时保留既有排期、仅更新过期状态并正常退出 `0`，不再报红发邮件）。

如需在国内网络下**自动同步并推送到 GitHub Pages**（无需安装 `git`），可使用 [`scripts/push-to-github.mjs`](./scripts/push-to-github.mjs)：

```powershell
# 仅同步数据并推送（需在 GitHub Settings -> Developer settings 生成含 repo 权限的 Token）
$env:GITHUB_TOKEN="ghp_你的Token"
node scripts/push-to-github.mjs

# 首次连同脚本与 workflow 一并推送
node scripts/push-to-github.mjs --all
```

也可配合 Windows「任务计划程序」每 2 小时执行上述命令，实现 100% 国内稳定自动更新与 GitHub Pages 发布。
