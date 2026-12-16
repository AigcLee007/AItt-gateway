# Aittcoway v1.0.0 开发与验收计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Windows x64 用户在五个指定 Agent 中使用 Aittcoway 密钥或客户端官方账号，能验证当前连接、切换并恢复原配置。

**Architecture:** React 统一呈现五个客户端及连接状态，TypeScript 负责能力清单和配置生成，Tauri/Rust 负责本地配置读写、备份和恢复。复用原版 New API 公开支持的接口，官方授权交给对应客户端或官方授权页面完成。

**Tech Stack:** React、TypeScript、Tauri 2、Rust、SQLite、Vitest、NSIS。

---

## 排期与范围

以 v0.1.1 为起点，接替 12 月 15 日的四客户端原型计划。按一名全职开发者、每周五个工作日估算，合计 20–30 个开发工作日，约 4–6 周。账号开通、证书签发、外部接口变更及公测等待另计。每版在前一版验收后进入下一版。

| 版本           | 开发日 | 交付物                     | 验收条件                                 |
| -------------- | -----: | -------------------------- | ---------------------------------------- |
| v0.2           |    2–3 | 支持范围清单、恢复基线     | 五个客户端均有双模式可行性记录           |
| v0.3           |    4–6 | 新界面和独立测试包         | 五个入口统一，旧供应商无法从常用路径启用 |
| v0.4           |    3–5 | New API 接入测试包         | 能分别判断模型列表与实际调用状态         |
| v0.5           |    6–9 | 五客户端联调版             | 十条主路径及切换恢复全部有实测证据       |
| v0.9 RC → v1.0 |    5–7 | 签名安装包、升级与回退说明 | 候选版通过发布清单，正式包复验           |

现有基础包括密钥与模型配置生成、手动拉取模型、官方账号入口、品牌扫描和可启动安装包。此前 48 项定向测试和启动检查只作为基线。首版暂不扩展更多客户端、其他中转站、跨平台安装包或自建账号系统。

## 1. v0.2 先确认支持范围与恢复能力

涉及 `src/config/aittcowayProduct.ts`、`src/lib/aittcoway.ts`、`src-tauri/src/config.rs`、`tests/config/aittcoway.test.ts`。新增 `docs/qa/aittcoway-matrix.md` 记录下表结果。

- [x] 使用独立进程配置目录保存 v0.1.1 安装包哈希、各 Agent 版本及测试结果，测试原配置采用虚构数据。真实配置仅检查存在性。
- [x] 已查对官方文档与已安装版本，记录支持的登录方式、订阅资格来源、配置位置、重启要求和限制。实际账号调用在第四阶段验收。
- [x] 用非真实测试数据检查五个客户端的配置生成、空密钥、空模型及特殊字符。补充当前测试缺少的 WorkBuddy 配置断言。
- [x] 已在隔离配置中验证写入失败、并发修改、首写备份、官方模式恢复和编辑冲突选择，98 项 Rust 与 21 项编辑对话框测试通过。
- [x] 用户已确认测试账号与有限额度密钥具备，签名证书和自有更新托管按用户安排在发布阶段准备。

| Agent          | 中转站实测目标               | 官方实测目标   | 特别检查                             |
| -------------- | ---------------------------- | -------------- | ------------------------------------ |
| WorkBuddy      | 验证自定义模型入口与真实回复 | 客户端原生登录 | 未登录不误报，确认实际可用的功能范围 |
| Claude Desktop | 本地路由与模型映射           | 客户端原生登录 | 端口占用、退出后恢复、订阅限制       |
| Codex          | Responses 请求               | ChatGPT 登录   | 切换后会话可见，其他配置不变         |
| Claude Code    | Anthropic Messages 请求      | 官方订阅登录   | 环境变量优先级、终端重启             |
| Gemini CLI     | Gemini 原生请求              | Google 登录    | 项目选择、配额和授权取消             |

每格记录客户端版本、前置条件、步骤、预期、实测结果、脱敏证据及复测日期。初始状态均为未验证。如官方客户端不支持目标方式，记录限制并重新评估发布范围，禁止把“已打开登录页”计为通过。

第一阶段执行记录见 docs/qa/aittcoway-matrix.md。测试以进程级独立目录隔离，真实账号与安装缺口按记录复验。证书及更新托管在正式发布阶段落实。

## 2. v0.3 产品精简与界面重做

涉及 `src/App.tsx`、`src/components/aittcoway/GatewayPage.tsx`、`src/components/aittcoway/gateway.css`、`src/components/settings/AboutSection.tsx`、`scripts/check-branding.mjs`。新增 `tests/components/AittcowayGateway.test.tsx`。

- [x] 先补页面测试，检查首页仅显示五个 Agent，连接方式仅含中转站与对应官方账号。覆盖迁移来的第三方配置。
- [x] 首页展示安装检测、当前模式、当前模型、最近验证结果和主操作。清楚区分“已保存”“已启用”“调用成功”。
- [x] 重做账号、模型、设置页面。密钥默认遮盖，官方模式隐藏中转站输入框，切换前展示将修改的配置与恢复入口。
- [x] 查主导航、搜索、托盘、导入、深链、旧配置和新增供应商入口。裁剪未使用预设与推广依赖，保留 MIT 声明、迁移读取及用户原有数据。
- [x] 已在浏览器隔离组件预览按 900×650 和 1180×820 可用宽度检查浅色、深色及 125% CSS 缩放。确认无横向溢出，页面测试验证保存前不会改写客户端配置。完整原生窗口与系统级 DPI 范围见验收记录。

执行记录见 `docs/qa/aittcoway-phase2.md`。本阶段版本统一为 v0.3.0。真实登录与计费调用依第三、第四阶段执行。完整原生设置与关于页、应用内 125% 缩放及首次引导均已验证。系统级 DPI 留待发布阶段。

## 3. v0.4 完善原版 New API 接入

涉及 `src/lib/api/model-fetch.ts`、`src/lib/aittcoway.ts`、`src/components/aittcoway/GatewayPage.tsx`。新增 `tests/config/aittcowayConnection.test.ts`。

- [x] 复用 https://api.aittco.com/v1/models 的现有拉取逻辑。测试成功、空列表、重复项、401、403、429、超时及服务不可用，切换密钥后清除旧结果。
- [x] 提供可选的最小调用测试，提前提示可能计费。用隔离服务验证 Responses、Messages、Gemini 原生和 Chat Completions 的流式回复及取消。
- [ ] 用专用测试密钥验证 AITTCO 各协议的线上流式回复。待测试费用能核验在 2 元上限内后执行。
- [x] 用站点实际部署核对密钥管理、充值和官网链接。已验证调用密钥可读令牌剩余额度，站点账户接口对该密钥返回 401，界面提供控制台入口。模型列表错误和生成测试错误经过脱敏检查。

第三阶段记录见 `docs/qa/aittcoway-phase3.md`。

## 4. v0.5 Codex Desktop 与 Claude Desktop 联调

涉及 `src-tauri/src/workbuddy_config.rs`、`src-tauri/src/claude_desktop_config.rs`、`src-tauri/src/codex_config.rs`、`src-tauri/src/config.rs`、`src-tauri/src/gemini_config.rs` 和第一阶段验收表。

- [ ] Codex Desktop 验证中转站 Responses 请求、ChatGPT 官方登录和真实对话，检查重启后的配置和历史会话。
- [ ] Claude Desktop 验证中转站本地路由、Claude 官方登录和真实对话、完整退出重启及官方模式恢复。
- [ ] 两端分别按“原配置快照 → 中转站实际回复 → 官方登录并实际回复 → 切回中转站 → 重启 → 恢复原配置”执行，核对请求来源及另一客户端配置未受影响。另测网络中断、写入失败和账号失效。
- [ ] 汇总四条主路径。官方账号未登录或真实调用失败时如实记录，不能宣称双端验收通过。

2026-12-16 按用户要求将实机验收范围调整为 Codex Desktop 与 Claude Desktop，执行记录见 `docs/qa/aittcoway-phase4.md`。隔离配置回归通过 Claude Desktop 41、Codex 127 项，另跳过 1 项因 Windows 权限无法创建符号链接的测试。Codex CLI 显示未登录，Claude Desktop 虽已运行但官方会话未确认。客户端内真实请求和恢复路径均未验证。Codex Responses 线上 HTTP 401 仍为中转站联调阻塞，暂不将 v0.5 记为验收通过。

## 5. v0.9 RC 至 v1.0 发布

涉及 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json`、`src-tauri/tauri.windows.conf.json`、`src/contexts/UpdateContext.tsx`。新增 `docs/qa/aittcoway-release.md`。

- [x] 核对 `package.json`、Cargo、Tauri 配置和主程序均为 0.4.0。PE 头确认 16 MiB 启动栈，第二次启动由单实例接管，隔离目录冷启动十次均响应。内测包哈希见 `docs/qa/aittcoway-release.md`。正式候选版版本统一须在发布构建时复验。
- [ ] 对主程序和安装包进行 Windows 代码签名。独立配置 Aittcoway 自有更新签名与 HTTPS 更新清单，替换原上游公钥。签名或更新托管未就绪时保持自动更新关闭，仅交付内测版。
- [ ] 在干净的 Windows 10/11 x64 环境验证安装、从 v0.1.1 手动升级、候选版自动升级、取消、断网、无效签名拒绝、回退和卸载。检查配置恢复与用户文件保留。
- [ ] 候选版通过后安排小范围试用，建议观察 3 个自然日。出现闪退、错误计费来源、无法恢复、密钥泄露或升级损坏即停止发布，修复后重跑受影响路径。
- [ ] 对正式包复验签名、安装、启动和十条主路径，输出 SHA-256、支持版本表、已知限制、更新日志、回退说明及测试报告。对外发布另行授权。

## 每版执行与检查

从源码根目录运行。每项改动先用定向测试复现问题，再最小修改并复测。每版独立保存源码快照和测试报告。若已启用 Git，按任务提交，避免将构建目录或私人配置纳入版本管理。

```powershell
pnpm typecheck
pnpm exec vitest run tests/config/aittcoway.test.ts tests/config/appConfig.test.tsx tests/components/TokenPlusDescription.test.tsx src/utils/providerCapabilities.test.ts
pnpm build:renderer
```

上述命令均应退出 0，品牌检查应通过。新增测试建好后分别运行下列命令。发布前记录全量测试结果，区分既有上游失败和本次回归。

```powershell
pnpm exec vitest run tests/components/AittcowayGateway.test.tsx tests/config/aittcowayConnection.test.ts
pnpm test:unit
$env:Path="$HOME\.cargo\bin;$env:Path"
$env:CARGO_TARGET_DIR='D:\Aittcoway-build-1215\target'
cargo test --manifest-path src-tauri/Cargo.toml --lib
pnpm tauri build --bundles nsis
Get-ChildItem "$env:CARGO_TARGET_DIR/release/bundle/nsis" -Filter '*.exe' | Get-AuthenticodeSignature
```

正式包签名状态须为 Valid。构建日志中的文件占用、更新器写入失败和版本不一致均需解决并复验。没有签名或真实环境证据的项目在报告中单列，不以构建成功代替验收。

2026-12-16 发布准备记录见 `docs/qa/aittcoway-release.md`。签名证书、自有更新密钥与托管、干净环境升级测试及第四阶段十条主路径尚未完成。当前 0.4.0 包保持未签名内测状态，不启用自动更新。

用户确认暂时没有代码签名证书，继续交付未签名内部测试版。构建好的 `Aittcoway_0.4.0_x64-setup.exe` 已重新放置到桌面 `Aittcoway` 文件夹，哈希复核一致。安装器的干净环境安装升级仍需后续检查。
