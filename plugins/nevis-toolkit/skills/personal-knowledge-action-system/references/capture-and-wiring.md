# 捕获与接线

脚本把一条消息写成一条条目文件：只写入和关联，不做判断、不转写、不归类、不回执。
本技能不安装任何 Hook；下面给出接线方式，配置与验证由用户在自己的平台上完成。

## 脚本

- 位置：`scripts/capture.mjs`，随技能目录一起复制。
- 依赖：Node.js 18 及以上，无第三方依赖。
- 数据根必须显式给出：`--root <目录>` 或环境变量 `CAPTURE_ROOT`。数据根不存在时脚本报错退出，不会自动创建；初始化数据根是单独一步。

### 命令行

```text
node scripts/capture.mjs --root <数据根> --text '内容' [--created ISO] [--source <通道>] [--form text|card|image|voice] [--asset 路径]... [--ref 出处] [--print]
node scripts/capture.mjs --root <数据根> --stdin [--only-session <id>] [--print]
node scripts/capture.mjs --help
```

默认不向 stdout 输出任何内容；需要回显时加 `--print`。

### 入站协议（`--stdin` 的 JSON）

| 字段 | 说明 |
| --- | --- |
| `text` | 消息原文 |
| `created` | 原始发送时间，ISO 8601，缺省当前时间 |
| `source` | 来源通道，缺省取环境变量 `CAPTURE_SOURCE`，再缺省 `unknown` |
| `form` | `text` / `card` / `image` / `voice`，缺省 `text` |
| `assets` | 附件原文件路径数组 |
| `ref` | 外部来源 |
| `session` | 会话标识，配合 `--only-session` 只捕获指定会话 |

平台字段是兼容别名，不是协议的一部分：`prompt` 当 `text` 用，`session_id` 当 `session` 用，`attachments` 里带 `file_path` 的条目当 `assets` 用；没有文本且附件含图片时按 `image` 处理。命令行显式给出的参数优先于入站 JSON。

## 三级捕获

| 级别 | 触发方式 | 模型不可用时 |
| --- | --- | --- |
| L1 事件级 | 平台在消息到达时触发脚本 | 照常入库 |
| L2 智能体触发 | 智能体收到消息后调用脚本 | 会丢，需要手动补录 |
| L3 手动或导入 | 命令行 `--text` 或批量投 stdin | 永远可用，兜底 |

- 同一时刻只开一个入口；能到 L1 就用 L1，只能到 L2 的平台必须让用户知道会丢消息。
- 三种触发方式写入的条目完全相同，脚本不关心消息从哪来。

### L1 示例（Claude Code）

插件已安装时，Hook 命令用 `${CLAUDE_PLUGIN_ROOT}` 指向随插件分发的脚本，数据根用 `${CLAUDE_PROJECT_DIR}/data`：

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": [
              "${CLAUDE_PLUGIN_ROOT}/skills/personal-knowledge-action-system/scripts/capture.mjs",
              "--stdin",
              "--root",
              "${CLAUDE_PROJECT_DIR}/data",
              "--source",
              "claude-code"
            ],
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

- 写成项目级设置而不是改插件自带的 Hook 清单，避免影响其他用户；本插件已注册的 `UserPromptSubmit` Hook 与它并行运行，互不覆盖。
- 只复制技能目录时没有 `${CLAUDE_PLUGIN_ROOT}`，把脚本路径换成实际路径。
- `UserPromptSubmit` 的纯文本 stdout 会进入模型上下文，所以脚本默认静默；不要为了调试把它改成常驻输出。
- 数据根不存在时脚本以非零码退出。Claude Code 默认不阻断提示词，但会记录错误；建议数据根就绪后再启用 Hook。
- 事件输入含 `prompt` 与公共字段（`session_id`、`cwd` 等）；Claude Code 2.1.348 及以后还带 `attachments`（图片或文档的 `file_path`），脚本按兼容别名处理。附件与多模态形态是否真的被 Hook 拿到，需要在目标版本上实测，未验证前不要声称支持。

### L2 做法

入口智能体收到消息后先调用脚本，再继续处理：

```text
node scripts/capture.mjs --root <数据根> --source <通道> --text '<用户原话>'
```

模型不可用期间的消息不会入库，恢复后按原始发送时间手动补录（`--created`）。

### L3 做法

手动补一条、批量导入历史记录都用命令行或 stdin；这是永远可用的兜底路径。

## 换入口工具

体系本体（数据、规则、脚本）不动，只重做接线：

1. 入口接入：这个平台怎么接消息。
2. 捕获接线：有没有消息到达事件；有就是 L1，没有就是 L2 或 L3。
3. 入口智能体：把平台中立职责写进新平台的智能体配置——判断记录还是提问、沉默是默认、转达结果与确认请求、先读数据根的 `RULES.md`。
4. 委派：平台怎么把活交给另一个智能体；没有委派能力就由入口智能体自己处理。
5. 权限：哪些操作会弹确认、怎么避免卡住入口流程。
6. 已知未验证项：没实测的地方逐条写清。

| 能力 | Claude Code | MiniMax Code | Mira |
| --- | --- | --- | --- |
| 入口 | 终端、IDE、桌面与会话 | 微信通道扫码连接 | 自带消息，没有微信通道 |
| 消息到达事件 | `UserPromptSubmit` | `UserPromptSubmit`，仅文本 | 未见；自动化按时间执行 |
| 捕获强度 | 可到 L1 | 目标 L1，未验证 | L2 或 L3 |

## 排查

- 报「缺少数据根目录」：补 `--root` 或 `CAPTURE_ROOT`。
- 报「数据根不存在」：先初始化数据根（目录、`RULES.md`、`categories.md`），不要让脚本猜路径。
- 重复条目没有出现：去重键是「时间戳 + 内容哈希」，重放同一条会被跳过。
- Hook 配好后仍没有条目：确认事件是否触发、命令能否在目标 shell 解析、`--only-session` 是否把入口会话过滤掉了。
