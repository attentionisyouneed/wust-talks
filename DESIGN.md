# DESIGN.md — Apple HIG · Liquid Glass · 21st.dev 视觉规范

本规范融合 `dickwu/apple-design-skill`（Apple Human Interface Guidelines + Liquid Glass 双层材质模型）、`ui-ux-pro-max` 反 AI 模板检查清单，以及 `21st.dev` 极简 Bento 组件美学，作为「武科大宣讲会」Web 与 Android 端的唯一前端设计准则。

---

## 1. 色彩与克制（Anti-AI Smell 核心）

- **严禁事项**：
  - 禁止紫蓝赛博渐变、粉橙霓虹渐变、彩虹企业头像（原 `GRADS` 六色渐变）、大面积发光投影。
  - 禁止五颜六色的图标底块（红橙绿蓝紫九宫格）与彩虹胶囊标签。
  - 禁止正文或元数据中混入廉价 Emoji（`📅`、`📍`、`✨`），统一使用 `1.75px` 单色线性矢量图标。
- **中性色阶（浅色 / 深色双模式）**：
  - **Light Mode**：画布主背景 `#F5F5F7`，一级卡片纯白 `#FFFFFF`，次级内嵌填充 `#F2F2F7`，主文字 `#1D1D1F`，次级文字 `#6E6E73`，弱辅助 `#86868B`。
  - **Dark Mode**：画布主背景纯黑 `#000000`，一级卡片 `#1C1C1E`，次级内嵌填充 `#2C2C2E`，主文字 `#F5F5F7`，次级文字 `#A1A1A6`，弱辅助 `#6E6E73`。
- **单一全局强调色**：
  - 全局唯一品牌强调色为 **Apple Blue `#0071E3`**（深色模式 `#0A84FF`），仅用于核心主按钮（Primary CTA）、当前激活态（Tab / 日期 / 筛选选中态）与关键交互文字链。
  - 语义状态色仅限极小面积的指示圆点或必要状态标签：进行中/今日绿 `#34C759`、已取消警示红 `#FF3B30`。

---

## 2. 双层材质纪律（Liquid Glass Layer Discipline）

遵循 Apple 2025–2026 Liquid Glass 双层架构：

1. **内容层（Content Layer）—— 严禁使用毛玻璃**：
   - 页面底色、Bento 概览卡、宣讲会卡片、日历面板、详情信息卡、设置分组全部采用不透明实体表面（`#FFFFFF` / `#1C1C1E`）。
   - 抛弃厚重阴影，统一使用 `1px solid rgba(0, 0, 0, 0.08)`（深色 `1px solid rgba(255, 255, 255, 0.12)`）极细边框勾勒边界，辅以极轻接触阴影 `0 1px 2px rgba(0, 0, 0, 0.03)`。
2. **功能悬浮层（Functional Layer）—— 唯一允许使用 Liquid Glass 的层级**：
   - 仅应用于：**顶部导航栏（`.appbar`）**、**底部悬浮胶囊导航（`.tabbar`）**、**详情页悬浮动作栏（`.d-bottom`）**、**底部抽屉弹窗（`.sheet`）** 与 **轻提示（`.toast`）**。
   - 材质参数：
     - 浅色：`background: rgba(255, 255, 255, 0.72); backdrop-filter: blur(20px) saturate(180%);` + 顶部微高光内边 `inset 0 0.5px 0 rgba(255, 255, 255, 0.75)`。
     - 深色：`background: rgba(28, 28, 30, 0.72); backdrop-filter: blur(20px) saturate(180%);` + 顶部微高光内边 `inset 0 0.5px 0 rgba(255, 255, 255, 0.14)`。
   - 无障碍降级：响应 `prefers-reduced-transparency: reduce` 与 `prefers-contrast: more` 自动回退为高对比不透明表面。

---

## 3. 同心圆角与呼吸感留白（Concentric Geometry & Whitespace）

- **同心圆角（Concentric Radii，$R_{\text{outer}} = R_{\text{inner}} + \text{padding}$）**：
  - 一级大卡片 / 面板圆角：`22px` ~ `24px`，标准内边距 `20px` ~ `24px`。
  - 内部头像、次级块、按钮与输入框圆角：`10px` ~ `12px`。
  - 内部轻量信息标签圆角：`8px` ~ `10px`。
- **低密度信息层级**：
  - 取消堆叠式渐变巨幅横幅，采用 Apple 大标题（Large Title）编辑式排版 + `21st.dev` 风格 Bento 双卡概览（左：下一场倒计时焦点卡；右：2×2 关键指标微网格）。
  - 单张宣讲会卡片聚焦「企业标识 + 宣讲标题 + 时间地点 + 最多 3 个克制灰阶标签」，杜绝信息过载。

---

## 4. 字体排印与弹簧物理交互（Typography & Spring Physics）

- **字体栈与字距**：
  - `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "HarmonyOS Sans SC", sans-serif`。
  - 大标题字重 `600`–`700`，字间距 `letter-spacing: -0.022em`；所有数字统计、日期与倒计时强制启用 `font-variant-numeric: tabular-nums`。
- **触感按压与曲线**：
  - 所有可点击控件具备物理按压缩放反馈 `transform: scale(0.97)`。
  - 常规过渡曲线统一采用 `cubic-bezier(0.25, 0.1, 0.25, 1)`，抽屉与页面切换采用 iOS 阻尼弹簧曲线 `cubic-bezier(0.32, 0.72, 0, 1)`，全局禁用机械 `linear` 过渡（加载旋转图标除外）。
