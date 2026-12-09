# 涉农信贷风控系统 · 竞赛前端（fore-end）

> 发布目标：`assess.feichuan.ltd`，由 `race-fore-end` Worker 承载静态资源与同源 API 网关。`main` 的 CI 仅准备候选，不自动上线；预览和生产提升须另行授权。此说明描述仓库合同，不证明线上已更新。详见 [部署手册](cloudflare/DEPLOYMENT.md)。

> "挑战杯"全国大学生课外学术科技作品竞赛
> 面向用户的演示前端：数据录入 → 信用评估 → 结果展示，配套数据看板与团队介绍
> 版本：Demo v1.9

## 技术栈

Vue 3.5（`<script setup>` SFC）+ TypeScript 6 + Vite 8 + Element Plus + Pinia + Vue Router（Hash 路由）+ ECharts + Axios + Sass

## 功能页面

| 路由 | 页面 | 说明 | 权限 |
|---|---|---|---|
| `/home` | 项目介绍 | 系统与「分层动态指标体系 + 专家引擎」体系介绍 | 公开 |
| `/login` | 登录 | 邀约制登录（无注册，账号由后台管理平台开通）+ go-captcha 行为验证码 | 公开 |
| `/input` | 数据录入 | 勾选具体营业类型自动加载指标体系（基本项 + 大类→中类→小类→具体营业类型），信贷员快速完成录入 | 需登录 |
| `/result` | 评估结果 | 信用评分仪表盘（0-1000）· 风险等级 · 违约概率 · 授信建议 · 各指标贡献 · 前三项扣分原因 · 历史评估记录 · 打印报告 | 需登录 |
| `/dashboard` | 数据看板 | 评分分布 / 评估趋势 / 行业分布等统计图表 | 需登录 |
| `/team` | 团队介绍 | 团队成员展示 | 公开 |

所有页面均做了移动端适配（<768px 抽屉菜单、表单标签置顶、图表横向滑动等）。

## 项目结构

```
fore-end/
├── src/
│   ├── api/          # 接口封装（auth / captcha / risk / indicator / dashboard / index）
│   │   └── index.ts  # axios 实例：API 基址、JWT、响应解包、401 统一处理
│   ├── components/   # 动态字段、混合经营占比、风险弹窗、数据透明度与图表组件
│   ├── layouts/      # 应用布局（AppLayout：侧边栏 + 抽屉 + 顶栏）
│   ├── router/       # 路由（懒加载 + chunk 失效自动刷新 + 登录守卫 + 导航菜单 NAV_MENUS）
│   ├── stores/       # Pinia（auth 登录态 / risk 评估结果与表单）
│   ├── utils/        # 工具（validateIndicator 指标校验）
│   ├── views/        # 页面（Home / Login / DataInput / Result / Dashboard / Team）
│   ├── constants.ts  # 全局常量（应用名 / 版本号 / 存储键，统一维护）
│   ├── styles/       # 全局样式（Element Plus 主题色覆盖 + 通用类）
│   └── main.ts       # 入口：恢复会话后再挂载路由
├── docs/             # 业务与模型文档（见下表）
├── cloudflare/       # API 网关 Worker 源码存档
└── public/           # 静态资源
```

架构说明见 `docs/前端架构说明.md`。

## 本地启动

```bash
cd fore-end
npm install
npm run dev        # http://localhost:5175，/api 代理到 localhost:18001
```

环境变量：

| 文件 | 值 | 说明 |
|---|---|---|
| `.env.development` | `VITE_API_BASE_URL=/api/v1` | 开发走 Vite 代理（vite.config.ts 默认代理到 :18001，可通过 VITE_DEV_PROXY 覆盖） |
| `.env.production` | （可选） | 生产默认请求同域 `/api/v1`。需要使用其他 API 地址时，在构建前设置 `VITE_API_BASE_URL` |

## 与后端契约

- 接口封装：`src/api/`（`auth.ts` 登录、`risk.ts` 动态评估与历史记录、`indicator.ts` 指标树、`types.ts` 类型契约）
- 动态指标体系：勾选具体营业类型后由后端 `/indicators/tree` 加载（基本项 + 大类→中类→小类→具体营业类型）
- 区域元数据：适用范围为「全国通用 / 区域可配置 / 示例：东北」，另以 `region_tags` 维护省份与农业区。
- 评估解释：即时结果与历史记录均支持 `riskAlerts`、`transparency`、指标定位及历史补录；有效覆盖率衡量数据充分程度，不表示预测准确率。
- 登录态：`src/stores/auth.ts`（token 存 `race_token`，401 自动清理并跳登录）
- 评估表单状态：`src/stores/risk.ts`
- 路由守卫：`src/router/index.ts`（`/input` `/result` `/dashboard` 需登录；懒加载 chunk 失效自动刷新）

## 资料文档（docs/）

核心业务数据源，随仓库版本管理：

| 文件 | 说明 |
|---|---|
| `docs/《农业及相关产业统计分类（2020）》.docx` | 官方分类表原始文件（大类/中类/小类 + 行业代码） |
| `docs/《农业及相关产业统计分类（2020）》.md` | 分类表纯文本版（403 行，与 docx 逐条一致） |
| `docs/农业及相关产业动态指标搜集体系.xlsx` | 全国通用与区域可配置指标体系（3023 条 × 15 列；保留原 3020 条，新增 3 条区域配置示例） |
| `docs/农业及相关产业动态指标搜集体系.md` | 指标体系文本版（与 xlsx 逐条一致） |
| `docs/涉农信贷风控模型说明.md` | 模型说明：指标判断、专家引擎、评分卡训练流程、评估指标、双引擎混合决策 |
| `docs/涉农信贷风控模型全流程说明.md` | 模型全流程说明（版本演进 + 数学公式，供数学组/答辩） |
| `docs/前端架构说明.md` | 前端架构：分层结构、请求链路、状态管理、路由与部署说明 |

> 一致性校验：docx ↔ 分类表 md、xlsx ↔ 指标体系 md 已全量核对一致（代码、名称、说明、行业代码、层级归属均无差异）。

旧版 14 列指标表、全国化中间版本及改造记录保存在同级后端仓库的 `docs_archive_20260920/` 和 `data/nationalize_*.csv`，仅供追溯；当前导入与前后端契约以本目录的 15 列版本为准。已有后端数据库应先执行 `scripts/migrate_202610_region_tags.py`；结构迁移不会自动更新指标内容，重跑指标导入前需备份人工维护的评分配置。

## 质量检查

```bash
npm run typecheck     # vue-tsc 类型检查
npm run lint          # eslint . --max-warnings=0
npm run format        # prettier --write（统一 LF 行尾）
npm run format:check  # prettier --check
npm run build         # vue-tsc + vite 构建验证
```

## 部署架构与发布

仓库目标是一个 Cloudflare Worker（非 Pages）；本分支整合尚未合并、预览或上线。

```mermaid
flowchart LR
    U[浏览器] --> F["前端 Worker race-fore-end<br/>assess.feichuan.ltd"]
    F -->|同源 API 与管理端| T["Cloudflare Tunnel<br/>assess-api.feichuan.ltd"]
    T --> B["FastAPI<br/>127.0.0.1:8000"]
```

- 浏览器默认访问同源 `/api/v1`。Worker 将 `/api/*`、`/admin`、`/admin/*` 转发至 `https://assess-api.feichuan.ltd`；API 与健康响应不缓存。
- `Frontend CI` 对一次构建的实际静态文件和 Worker 输入生成 `release-stamp.json`、manifest、逐文件哈希和不可变制品。来源包含完整 source SHA、CI run/attempt、workflow ref；PR 或 feature CI 的制品不能用于生产。
- `main` CI 成功后只校验候选，不自动上传。另获阶段授权后，由 `Deploy Cloudflare` 人工选择精确 run/attempt/artifact ID/archive digest/payload digest，先检查隔离预览回执，再提升同一 payload 到生产，不重新构建。
- 生产关闭版本预览 URL（`preview_urls: false`）；独立预览仅为源码合同，需要预先批准的独立 Worker、隔离后端和明确 URL。本分支不会创建该资源。
- 健康接口 `/healthz` 返回 `WORKER_VERSION` 绑定中的 `git-<完整 SHA>`，禁用缓存；请求参数不能提供 revision。健康成功不能代替后端业务验收。
- `npm run deploy` 会拒绝本地重建上传，避免旁路常规发布合同；`npm run build` / `npm run preview` 仍可用于本地检查。云管理员的外部权限不能由 YAML 或 npm 脚本隔离。
- 保留旧 provider 版本、不可变制品和绑定/域名快照作为回退材料。旧制品重放受 current-main 校验限制；实际回切或主线回退需要另行批准，数据库和外部资源不随代码恢复。
- 旧 `cloudflare/intellicore-worker/` 目录仅保留历史源码，不是当前目标入口。

精确输入、阶段 gate、预览验收与回滚边界见 [部署手册](cloudflare/DEPLOYMENT.md)。

## 许可证与源码

本仓库的项目自有代码按 [GNU Affero General Public License v3.0 only](LICENSE) 发布（`AGPL-3.0-only`）。第三方依赖和资料沿用各自的许可条款。

对应源码、构建配置和部署说明见 [GitHub 仓库](https://github.com/lizhengyi3003/race2-fore-end)。
