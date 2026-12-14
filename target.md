# Git 命令实验室 · PR/MR 流程迭代总纲

> 本文为唯一活动台账总纲，遵循用户级全局规范 `~/.codex/AGENTS.md`、[项目协作规范](AGENTS.md)（`version=2.2.0`）与 [自动台账协作流程](docs/agents-workflow.md)（`version=2.2.0`）。大任务状态仅在下文总览表中维护；总纲不记录子任务详细流水。

## 1. 台账登记与运行基线

| 登记项 | 当前有效值 |
|---|---|
| 启用日期 | 2026-12-14 |
| 唯一台账根目录 | `D:\Dev\AiCode\Github-Operate` |
| 总纲路径 | `D:\Dev\AiCode\Github-Operate\target.md` |
| 滚动计划路径 | `D:\Dev\AiCode\Github-Operate\plan.md` |
| 实施工作树与分支 | 复用当前工作树 `D:\Dev\AiCode\Github-Operate`，分支 `main` |
| 固定开发基线 SHA | `3e325e5d196e1c1f1ef7f25866358263071ced13` |
| 规则版本核对 | `AGENTS.md`（`2.2.0`）与 `docs/agents-workflow.md`（`2.2.0`）一致；已完整加载 `~/.codex/AGENTS.md` |
| 当前授权边界 | 用户于 2026-12-14 明确授权按 `docs/agents-workflow.md`（`2.2.0`）实施当前大任务 `M1`（档位 2：开发 → 验证 → 独立 A 审核与必要返修直至 `M1` 关闭）；`M2`–`M5` 仍保持暂缓，未授权展开 |

### 委派配置核验（`docs/agents-workflow.md` 第 3 节）

已通过 `orchestrator_capabilities` 核验以下全部角色配置可用，后续默认沿用已登记实例：

| 职责 | 驱动 | 实例（`providerInstanceId`） | `target.model` | `target.options` | 核验状态 |
|---|---|---|---|---|---|
| 主会话（开发、核验、常规返修、调度） | `antigravity` | `antigravity_cf26b6ba` | `gemini-4-neon` | `{"thought_level":"xhigh"}` | 可用 |
| A（独立审核、补证、复议、复验） | `codex` | `codex` | `gpt-6.3-astra` | `{"reasoningEffort":"xhigh"}` | 可用 |
| B1（一级修复） | `codex` | `codex` | `gpt-6.3-astra` | `{"reasoningEffort":"medium"}` | 可用 |
| B2（二级修复） | `codex` | `codex` | `gpt-6.3-astra` | `{"reasoningEffort":"high"}` | 可用 |

## 2. 大任务总览表

| 编号 | 档位 / 阶段 | 大任务名称 | 状态 | 范围摘要 | 依赖 | 验收门禁摘要 | 恢复条件 / 关闭证据 |
|---|---|---|---|---|---|---|---|
| M1 | 档位 2（Phase 1） | PR/MR 核心正确性缺陷修复与 GitLab 基础流程对齐 | 🛠️ 待修复 | 修复 S1、S2、P1–P5；全栈统一 `!N` 编号；新增轻量经办人；顶部紧凑「练习模拟栏」；列表两步创建流与终端 `git push` / 代码横幅直达；自动标题与 `Draft:` 联动；概览活动流去重与视图层提交倒序；同步 [README.md](README.md) | 无 | `node --test webui/tests/*.test.cjs` 及全部 `webui/tests/*-smoke.cjs` 全通过（含 `1366×768` 滚轮、`390×844` 零横向溢出、`service-smoke.cjs`、`startup-smoke.cjs`）；独立 A 整批审核通过 | 2026-12-14 独立 A 复验 `ab3a5d88fc999b3dac26a20e5d6dcbf75e8cb1d7`，网页回归 379/379 通过。首审意见关闭 8 条，重复前缀草稿状态仍会回弹（A1-06），新增多目标入口手机端裁剪（A2-01）。详见 [plan.md](plan.md) 第 5、6 节，交主会话核验，整批未关闭。 |
| M2 | 档位 3（Phase 2A） | 批量审核、待提交评论与重新请求审核 | ⏸️ 暂缓 | 变更页支持「立即评论」与「开始审核 → 待提交评论 → 你的审核 → 批量提交审核」；待审草稿版本绑定与撤销快照隔离；概览快捷批准提示待审条数；侧边栏支持「重新请求审核」 | M1 | 新增批量审核与复审单测、浏览器冒烟及撤销隔离回归通过；独立 A 审核通过 | 恢复条件：M1 关闭且用户后续明确指示恢复并授权；预授权恢复：否 |
| M3 | 档位 3（Phase 2B） | 草稿流水线、历史运行记录与自动触发 | ⏸️ 暂缓 | 解除草稿运行模拟流水线的硬限制；保留 `request.checks` 兼容现状并新增 `checkHistory` 展示多轮历史；创建 MR 与来源真实更新时附属于原操作自动触发结构检查（0 额外撤销步数，无变化 `sync()` 不误触发）；明确标注模拟 CI 教学属性 | M1 | 更新草稿检查与来源更新单测、新增多轮历史与撤销步数回归、全量网页回归通过；独立 A 审核通过 | 恢复条件：M1 关闭且用户后续明确指示恢复并授权；预授权恢复：否 |
| M4 | 档位 3（Phase 2C） | GitLab 项目级三合并方式与独立 Squash 提交图拓扑 | ⏸️ 暂缓 | 将合并策略收拢至项目设置，采用 GitLab 三种方式（`Merge commit` 默认且允许无冲突落后分支直接合并、`Semi-linear`、`Fast-forward`，均仅按 `isAncestor(base, head)` 判断快进，不误禁来源历史中的合并提交）+ 独立 `Squash` 开关；`Merge commit + Squash` 以 `mergeBase` + `objects[head].tree` 生成压缩提交 `S` 再建双亲 `M`；合并前预告节点变化并更新 [README.md](README.md) | M1 | 三种合并方式与 Squash 组合拓扑单测、SVG 提交图渲染及全量网页回归通过；独立 A 审核通过 | 恢复条件：M1 关闭且用户后续明确指示恢复并授权；预授权恢复：否 |
| M5 | 档位 3（可选 Phase 3） | 变更页推送版本间增量差异只读对比 | ⏸️ 暂缓 | 记录 MR 各次推送版本快照，在变更页复用 `GitGraphViewer.renderCommit(..., { compareBase })` 提供版本间增量差异只读对比（行内评论限定最新版本） | M1（建议 M2 后） | 版本切换只读 diff 单测与浏览器冒烟全通过；独立 A 审核通过 | 恢复条件：M1 关闭且用户后续明确指示恢复并授权；预授权恢复：否 |

## 3. 全局架构边界与已对齐共识约束

以下约束来自本仓库 [AGENTS.md](AGENTS.md) 与跨模型对等评审共识，所有大任务均须遵守：

1. **离线沙盒与架构边界**：保持现有 `webui/` 纯原生零框架架构、统一代码仓库 `<dialog id="repository-browser">` 宿主与 `--git-pr-ui` 降级挂载机制；练习状态仅存页面内存，绝不向系统终端执行练习命令或读写开发仓库/真实远程；不新增静态资源文件（若未来新增或改名须同步更新页面引用、[scripts/GitPlayground.ps1](scripts/GitPlayground.ps1)、[package.json](package.json) 与 [scripts/export-release-site.cjs](scripts/export-release-site.cjs)）。
2. **明确不纳入范围（防范围蔓延）**：不拆为脱离主工作台的独立多页站点；不实现账号登录、真实 CI Runner、邮件/站内通知、标签、里程碑、MR 模板系统、Auto-merge（MWPS）、无 Markdown 引擎支撑的纯文本“编写/预览”切换、以及重量级多维搜索过滤条。
3. **同来源多目标语义（P6 撤回结论）**：保留平台层按 `(source, target)` 判重及多条开放 MR 共用来源分支时安全跳过自动删分支的既有能力，仅通过 UI 入口引导降低误建风险；在实现“修改目标分支”能力前，提示文案不引导用户执行未提供操作。
4. **安全渲染与验证隔离**：用户输入全程只通过文本节点（`textContent`）渲染，不引入 HTML/Markdown 解析器；所有临时文件、浏览器缓存和验证产物必须集中在 `target/webui-validation/`（执行前核实未重定向到项目外）；不得降低断言或篡改模拟检查作项目测试证据。
5. **工作区保护与分离提交**：保护用户现有未提交改动及未跟踪文件（如 `command.md` 等）；规则、台账与业务实现分别本地提交，未经用户明确要求不推送远程、不重写历史、不发布成品。
