# nevis 工具集

以认知驱动工程（CDE）组织真实结果交付，另含项目复盘与个人知识行动技能。

本仓库同时是 **Claude Code 插件市场（marketplace）** 和其中第一个插件的源码仓库：

- 市场标识：`nevis-plugins`
- 首个插件：`nevis-toolkit`
- 插件内技能：`cde`、`project-retrospective`、`personal-knowledge-action-system`；旧 `solution-delivery-loop` 保留显式兼容入口
- [CDE V1.6 方法论](methodology/cde.md)：解释方法、原则与产物结构；
- [CDE 插件技能](plugins/nevis-toolkit/skills/cde/SKILL.md)：可直接安装的执行内容；同一插件下另有 [personal-knowledge-action-system](plugins/nevis-toolkit/skills/personal-knowledge-action-system/SKILL.md)。

## 工作法能解决什么

适用于新功能、系统改造、技术方案、方案审计、工作规划、任务开工和交付复核，重点改善：

- 需求与方案在讨论中反复漂移；
- 重要结论只留在会话里；
- 外部能力未核验就被写成承诺；
- 工作拆解过细、依赖不清或把规划误当授权；
- 执行偏差没有回到正确的事实源；
- 测试通过被误认为业务目标已经达成。

CDE 主线：目标与差距 → 最小有效行动 → 真实验证 → 交付和续接。各活动按需进入，不是审批阶段。

首次使用或更换平台，请阅读 [初始化与宿主适配](plugins/nevis-toolkit/skills/cde/references/06-team-initialization.md) 与 [宿主机制指南](plugins/nevis-toolkit/skills/cde/references/host-adaptation.md)，按实际能力选择单会话、主子会话或团队。不会仅因安装而自动建立团队。

## Agent Plugins 1.0 兼容

标准插件根目录是 `plugins/nevis-toolkit/`，不是市场仓库根。根 `plugin.json` 声明 Agent Plugins 1.0.0 schema，公共能力在 `skills/`。当前包含 cde、project-retrospective、personal-knowledge-action-system 及旧版 solution-delivery-loop 四个技能。旧方法不再由 Hook 默认注入；有明确旧方法需求时显式调用。

Claude 专用 Hook、审计 agent 和评测移至 `io.github.helix-nevis.claude-code/`，扩展配置由该命名空间维护；标准客户端可忽略未实现的扩展。Hook、角色工具限制、CLAUDE_ENV_FILE 与评测不是标准的跨客户端能力。

源码额外保留 `.claude-plugin/plugin.json` 作为现有 Claude Code 的兼容桥，并校验其公共元数据与标准清单一致。它不是规范 §8 的命名空间文件，因此源码兼容目录不宣称严格满足全部文件布局要求。需要严格分发入口时，使用导出工具排除该旧入口：

```bash
node plugins/nevis-toolkit/scripts/export-portable.mjs /absolute/new-output-directory
```

导出到新目录，不覆盖源文件；标准包仍保留命名空间扩展，客户端只有显式实现该扩展才会启用它。未声明任何 MCP 服务，因此不创建空 mcp.json。规范不规定市场或安装命令，下面的市场安装方式仅适用于 Claude Code。

本地校验：

```bash
node plugins/nevis-toolkit/scripts/validate-portable.mjs
```

该检查覆盖本仓库的清单字段、技能必填元数据、路径包含性与兼容桥一致性，不是通用客户端一致性认证，也不证明其他客户端的实际运行行为。

规范：[Agent Plugins 1.0](https://agent-plugins.org/specification)、[Agent Skills](https://agentskills.io/specification)。

## 安装

### 通过市场安装（推荐）

在 Claude Code 会话外执行：

```bash
claude plugin marketplace add helix-nevis/nevis-plugins
```

```bash
claude plugin install nevis-toolkit@nevis-plugins
```

或在会话内使用 `/plugin marketplace add helix-nevis/nevis-plugins`，再从 `/plugin` 面板安装。

安装后技能命令为 `/nevis-toolkit:cde`。命令由“插件名:技能名”组成，以后往这个插件里增加别的技能时，只需在 `skills/` 下新增目录，安装命令和插件标识都不用变。

本地开发时，可直接加载工作副本而不安装：

```bash
claude --plugin-dir ./plugins/nevis-toolkit
```

自定义市场默认不自动更新。需要跟随更新时，在 `/plugin` 的 **Marketplaces** 中开启 **Enable auto-update**，或手动执行 `claude plugin update nevis-toolkit@nevis-plugins`。

### 直接复制技能目录

如果不需要插件机制，也可以只复制技能目录：

```bash
cp -R plugins/nevis-toolkit/skills/cde \
  /path/to/project/.claude/skills/
```

Windows PowerShell：

```powershell
Copy-Item -Recurse -Force `
  plugins/nevis-toolkit/skills/cde `
  <目标项目>/.claude/skills/
```

复制后命令为 `/cde`，不带前缀。其他宿主将整个 `cde/` 放入其实际支持的 Skill 目录；如只支持项目指令或文件加载，从 `SKILL.md` 入口读取。不要默认使用 Claude 专用命令或 Hook。

个人知识与行动体系技能同样可以独立复制，捕获脚本随技能目录一起带走：

```bash
cp -R plugins/nevis-toolkit/skills/personal-knowledge-action-system \
  /path/to/project/.claude/skills/
```

复制后命令为 `/personal-knowledge-action-system`。数据根与平台接线不在复制范围内，需要按技能里的接线说明自行建立。

### 版本提示

插件清单固定了 `version`。维护者每次发布必须同时更新插件清单中的版本号并打 Git 标签，否则已安装的用户不会收到更新。

## 使用示例

首次启动或接管项目：

```text
/nevis-toolkit:cde
使用 CDE 接管当前项目。确认当前宿主真正可用的执行、委派和回传机制，
继承项目有效资料与成果，选择最小协作方式，并推进当前已授权的真实交付目标。
```

只梳理需求，不进入开发：

```text
/nevis-toolkit:cde
请使用这套工作法，先盘点影响当前判断的现有资产，
再帮助我收敛本次需求。本轮只讨论需求，不进入开发。
```

审计已有方案：

```text
/nevis-toolkit:cde
请审计 docs/ 下的当前方案，重点检查需求覆盖、状态一致性、
外部能力证据和阻断实施的问题。不要自行修改核心范围。
```

规划当前批次：

```text
/nevis-toolkit:cde
请将已确认方案拆成规划级工作项，明确当前批次、依赖、验收和授权事项，
不提前细化未来批次，也不要开始编码。
```

处理收件箱或查询行动（个人知识与行动体系技能）：

```text
/nevis-toolkit:personal-knowledge-action-system
收件箱有什么
```

## 仓库结构

```text
├── .claude-plugin/
│   └── marketplace.json          # 市场清单：列出插件及来源
├── plugins/
│   └── nevis-toolkit/            # 插件根
│       ├── plugin.json           # Agent Plugins 1.0 标准清单
│       ├── io.github.helix-nevis.claude-code/ # 客户端扩展
│       ├── .claude-plugin/
│       │   └── plugin.json       # 插件清单：名称、版本、元数据
│       └── skills/
│           ├── cde/
│           │   ├── SKILL.md      # 执行主干、硬约束与细则导航
│           │   └── references/   # 按需读取的完整操作细则
│           ├── solution-delivery-loop/ # 旧版兼容
│           ├── project-retrospective/
│           └── personal-knowledge-action-system/
│               ├── SKILL.md
│               ├── references/
│               └── scripts/capture.mjs
├── methodology/                  # 方法论完整说明
├── README.md                     # 项目与安装入口
├── CHANGELOG.md                  # 版本变化
├── CLAUDE.md                     # 仓库维护约定
└── .github/workflows/            # 结构与清单校验
```

## 维护与版本

1. 直接修改 `plugins/nevis-toolkit/skills/<skill>/` 下的 `SKILL.md` 与 `references/`。
2. 方法论负责完整解释，插件技能负责执行；所有影响行为的规则必须进入技能本体或其 references。
3. 修改核心方法时逐条审阅正文与技能，不依赖关键词检查证明语义一致。
4. 发布新版本时同时更新 `CHANGELOG.md`、插件清单的 `version` 和 Git 标签。
5. 讨论执行步骤不等于获得付费调用、真实写入、迁移或部署授权。

历史 `v0.1.0` 使用旧的构建发布结构，`v0.2.0` 起改为直接维护，`v0.3.0` 起改为插件市场结构。

## License

[MIT](LICENSE)
