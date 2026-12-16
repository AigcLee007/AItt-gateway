# Aittcoway v0.4.0 New API 验收记录

## 接入行为

- 工作台通过原有模型发现服务访问 AITTCO 的 `GET /v1/models`。界面对模型 ID 去重并排序，换密钥会清除上次的目录和调用结果。目录成功、成功但为空、认证失败、权限不足、限流、超时和网络故障分别反馈。
- 客户端卡片中的「测试调用」需要单独确认，使用工作台当前填写的密钥和模型发送一次短提示词。最大输出预算为 16 token。收到对应协议的首段文本后显示耗时。测试不读写客户端配置，也不保留服务端回复文本。
- 原生测试请求最多等待 25 秒，不跟随重定向。用户取消后关闭本地请求，服务端已经处理的部分仍可能计费。客户端完整登录与对话状态单独显示。
- 密钥管理与充值通过站点控制台打开。错误面板只显示归类后的模型列表错误，原生生成测试丢弃上游错误正文。

| 客户端                      | 协议和路径                                                      | 鉴权                               |
| --------------------------- | --------------------------------------------------------------- | ---------------------------------- |
| Codex                       | Responses `POST /v1/responses`                                  | Bearer                             |
| Claude Code、Claude Desktop | Messages `POST /v1/messages`                                    | `x-api-key` 和 `anthropic-version` |
| Gemini CLI                  | Gemini `POST /v1beta/models/{id}:streamGenerateContent?alt=sse` | `x-goog-api-key`                   |
| WorkBuddy                   | Chat Completions `POST /v1/chat/completions`                    | Bearer                             |

## 站点实测

- 站点公开响应头报告 New API v1.0.0-rc.52。官网、密钥管理和充值页面均返回 HTTP 200。已部署前端将旧控制台 URL 分别映射到 `/keys` 与 `/wallet`。[官网](https://api.aittco.com) · [密钥管理](https://api.aittco.com/console/token) · [充值](https://api.aittco.com/console/topup)
- 专用模型调用密钥读取模型目录成功，服务端返回 41 条原始目录记录。返回清单中的协议声明用于选模参考，模型调用以流式实测为准。
- 用同一测试密钥读取 `GET /api/usage/token/` 成功。该响应中的 `total_available` 是令牌剩余额度。站点公开配置的 `quota_per_unit` 为 500,000，`usd_exchange_rate` 为 7.3。令牌的原始额度单位按此配置换算，仅作为费用核查依据。查询须使用末尾斜杠与 Bearer 鉴权，省略斜杠会收到 HTTP 301，部分客户端跟随重定向后丢失鉴权。 [站点状态](https://api.aittco.com/api/status) · [New API 令牌查询实现](https://github.com/QuantumNous/new-api/blob/v1.0.0-rc.52/controller/token.go)
- 普通测试密钥请求账户接口 `/api/user/self` 与模型定价接口 `/api/pricing` 均返回 HTTP 401。程序通过官网控制台提供余额与充值入口，未使用管理员权限，也未把令牌额度显示成账户余额。
- 2026-12-16 用户明确授权“测试不限制额度，继续完成第三阶段”，取消此前人民币 2 元的本轮测试上限。继续使用本地 `key.txt`，按应用的短提示词和最小输出预算执行线上测试。
- 本轮真实请求前的额度基线为 `unlimited_quota=false`、`total_available=1000000`、`total_used=300000`、`total_granted=1300000`。费用变化按请求结束后的同一令牌查询结果核对。
- 线上协议实测结果：Claude Code、Claude Desktop 通过 Messages `POST /v1/messages` 收到首段文本，WorkBuddy 通过 Chat Completions `POST /v1/chat/completions` 收到首段文本。各使用 `claude-haiku-4-5` 和 16 token 最大输出预算。
- Codex 的 Responses `POST /v1/responses` 使用目录中的 `gpt-5.4`，Bearer 与 `x-api-key` 两种鉴权均返回 HTTP 401。再以同一模型请求 Chat Completions 也返回 HTTP 401 “Invalid API key”，表明暂未能通过此令牌完成 GPT 调用。Gemini 原生流式路径使用 `gemini-3-flash-preview`，`x-goog-api-key` 与 Bearer 鉴权均返回 HTTP 401。错误响应为“Invalid API key”或“Invalid token”，未记录密钥或完整上游正文。两者的模型 ID 均来自目录并声明支持相应协议，故当前为线上接口或令牌兼容性失败，未标记为通过。
- 后续核对 New API v1.0.0-rc.52 的公开认证源码，确认 Gemini 路由接受 `x-goog-api-key` 或 URL `key` 参数。本机改用 `?key=` 重试 Gemini 原生请求仍返回 HTTP 401 `Invalid token`。这表明当前 key 或站点 token/路由配置尚不接受该请求，不能归因于仅缺少 Gemini 鉴权头。
- Codex CLI 使用隔离 `CODEX_HOME` 和虚构密钥载入相同 Responses provider 配置后能解析配置，但线上返回 HTTP 401 `Invalid token`。真实专用 key 的 Responses 和 Chat Completions 调用也都返回 HTTP 401。未将真实密钥用于反复试验。
- 测试后同一令牌查询为 `total_available=999460`、`total_used=300540`。额度共减少 540 单位，按站点汇率折合约人民币 0.007884 元。该变化包含已返回首段文本的请求及上游可能计费的失败或重试请求，不能据此拆分单请求成本。
- 线下隔离协议测试仍覆盖四种协议格式，前端 87 项定向测试、TypeScript 类型检查及 70 个 renderer 文件品牌扫描均通过。线上验收中 Claude Messages 与 Chat Completions 通过，Responses 与 Gemini 原生调用未通过。

## 自动化验证

本机隔离服务覆盖四种协议的请求路径、鉴权、正文、首段流式回复与取消。模型目录覆盖成功、空列表、重复项、401、403、429、请求超时及服务不可用。前端覆盖费用确认、成功状态、换密钥后的状态失效和取消后的迟到响应。日志位于 `D:/Aittcoway-build-1215`。

前端 87 项定向测试通过，TypeScript 类型检查、变更文件格式检查及生产界面的 70 项资源品牌扫描通过。

交接后已核读完整日志，`phase3-rust-final.log` 记录模型目录相关 41 项通过，`phase3-call-final.log` 记录原生协议相关 7 项通过。较早的 `phase3-model-fetch-rust-test.log` 有一次失败，修复后的服务不可用用例通过隔离 HTTP 503 验证，最终 41 项日志包含该用例。另一次为增加线上 Rust 测试入口的 release 测试编译因本机内存不足退出，该临时测试代码已移除，线上协议调用通过独立 PowerShell 客户端逐个执行，结果记录在 `D:/Aittcoway-build-1215/phase3-live-requests.log` 与 `phase3-live-diagnostics2.log`。

## Windows 内测包

- 安装包位于 `C:/Users/Lee Aigc/Desktop/jimumao/Aittcoway/Aittcoway_0.4.0_x64-setup.exe`。
- SHA-256 为 `BFDA99E6C7DF78AA83AF7383A26F710929C0CF8F116A7A9D46A2493E2639E746`。
- 测试主程序的 Windows 产品版本为 0.4.0，在独立目录中成功启动并显示主窗口。安装包未签名，自动更新关闭。干净机器安装升级留待发布阶段。
- 交接后再次核对安装包 SHA-256 一致，签名状态为 `NotSigned`。独立目录的测试进程仍在响应，日志记录主页面加载完成并显示主窗口。
