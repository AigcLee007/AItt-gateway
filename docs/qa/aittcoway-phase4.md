# Aittcoway v0.5 Codex 与 Claude Desktop 联调记录

核查日期为 2026-12-16。按用户最新要求，本阶段只验收 Codex Desktop 与 Claude Desktop。其他客户端不纳入此次实机验收。已执行隔离配置回归与本机安装状态检查。

## 本机安装状态

| 客户端         | 检测结果                             | 官方账号及真实对话 |
| -------------- | ------------------------------------ | ------------------ |
| Codex Desktop  | MSIX 26.1212.2500.0 已安装并运行     | CLI 状态为未登录   |
| Claude Desktop | MSIX 3.1623.3.0 已安装，进程响应正常 | 未验证             |

配置目录存在不作为账号登录或客户端安装的证据。检查没有读取密钥、令牌或客户端配置正文，也没有修改真实客户端配置。

## 隔离配置回归

使用此前已构建的 Rust 测试二进制执行配置模块测试，输出保存在 `D:/Aittcoway-build-1215/phase4-config-regressions.log`。

| 模块           | 通过 | 失败 | 说明                                                                 |
| -------------- | ---: | ---: | -------------------------------------------------------------------- |
| Claude Desktop |   41 |    0 | profile 写入、回滚、官方模式恢复及路由映射                           |
| Codex          |  127 |    0 | 跳过 1 项符号链接逃逸测试，该项在当前 Windows 权限下无法创建符号链接 |

这些结果仅证明隔离配置逻辑通过，不代表客户端实机或官方账号路径通过。

## 实机联调状态

Codex Desktop 已运行于当前工作环境。调用其附带 CLI 执行 `codex login status` 返回 `Not logged in`。在独立 `CODEX_HOME` 中写入虚构 key 和 Aittcoway Responses provider 后，`codex debug models` 成功解析配置。用虚构 key 发送请求返回 HTTP 401 `Invalid token`，没有使用真实密钥。

Claude Desktop 已通过 MSIX 可执行文件启动，进程持续响应。Claude Desktop 登录状态没有可供本机只读核验的凭据文件。Windows 应用自动化运行时无法初始化，因此没有操作登录界面。没有写入真实客户端配置，也没有发送第四阶段真实客户端会话。

第三阶段线上记录显示 Claude Messages 与 Chat Completions 真实流式调用通过，Codex Responses 与 Gemini 原生调用返回 HTTP 401，详情见 `docs/qa/aittcoway-phase3.md`。

## 两端后续验收

- Codex Desktop 先完成 ChatGPT 官方登录，再在隔离配置中验证自定义 Responses provider，记录真实对话和原配置恢复。
- Claude Desktop 完成 Claude 官方登录，再验证 Aittcoway 本地 Anthropic 路由的真实对话、退出重启和官方模式恢复。
- 每端检查配置快照、切换、重启、真实回复与恢复，并确认另一端配置未变化。
- Codex 中转站接口当前对 `gpt-5.4` 返回 HTTP 401，不能将中转站路径记为通过。Claude Messages 端点在线上协议测试已收到首段文本，但尚未通过 Claude Desktop 本体验证。

因此，两端隔离配置回归已完成。Codex 与 Claude Desktop 官方账号和客户端内真实对话路径仍未通过验收。
