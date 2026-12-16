# 第一阶段能力与恢复验收

核查日期为 2026-12-16。基线安装包为 Aittcoway 0.1.1，SHA-256 为 FC7920E1AAC607C50C33DF6BC2AFD4A140BAD21D30D1151F3D3073C24ADB3F52。

使用独立临时目录及 CC_SWITCH_TEST_HOME 执行自动化测试。以进程级隔离代替创建新的 Windows 用户。用户真实客户端配置仅核查文件存在性，备份恢复测试全部使用虚构密钥和临时文件。

## 客户端能力清单

| 客户端 | 本机安装核查 | 中转站方式 | 官方方式 | 限制及配置 |
| --- | --- | --- | --- | --- |
| WorkBuddy | 注册表 5.8.2，所登记 exe 文件已缺失 | models.json 自定义 OpenAI Chat Completions 模型 | 客户端原生账号 | 添加模型后在客户端模型菜单选择。国内版 ~/.workbuddy/models.json，国际版 ~/.workbuddy-ai/models.json，可有覆盖目录。支持热加载 |
| Claude Desktop | MSIX 3.1623.3.0 | 项目使用第三方 profile 和本地 Anthropic 路由 | 客户端原生账号 | 第三方 profile 缺乏公开官方兼容保证，需实机验证。适配 LOCALAPPDATA/Claude 与 Claude-3p，MSIX 可能重定向 LocalCache，完整退出重启 |
| Codex | Desktop 26.1212.2500.0，内置 CLI 0.178.0-alpha.5 | config.toml 的 custom provider，Responses | ChatGPT 登录 | ~/.codex/config.toml，认证可能在 auth.json 或系统 keyring。切换后重启或新建会话，检查历史会话 |
| Claude Code | PATH 和已查常见目录未发现可执行文件 | ANTHROPIC_BASE_URL 及认证环境变量 | 支持的 Claude 订阅账号 | ~/.claude/settings.json，外部环境变量可能优先。使用新终端复核，订阅资格以官方页面为准 |
| Gemini CLI | PATH 及 npm shim 未发现可执行文件 | Gemini API Key 与原生 API | Google 登录 | ~/.gemini/settings.json 与 .env，项目配置可能覆盖用户配置。使用新进程，账号与模型资格以官方文档为准 |

已存在的配置文件不能证明客户端已安装或账号已登录。WorkBuddy 的安装登记必须结合可执行文件存在性判断。尚未进行五客户端真实账号登录和计费请求。

## 官方资料

- WorkBuddy 官方自定义模型说明 https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Model
- Claude Desktop 官方下载及计划说明 https://claude.com/download
- Codex 认证 https://developers.openai.com/codex/auth.md
- Claude Code 认证 https://code.claude.com/docs/en/authentication.md
- Claude Code 自定义端点 https://code.claude.com/docs/en/third-party-integrations
- Gemini CLI 认证 https://geminicli.com/docs/get-started/authentication/

文档核查记录中 Gemini CLI 页面含免费及 Google One 用户迁移提示，其当前政策和具体模型兼容性需在正式联调时重新确认。

## 本次修复

1. 五个配置生成器统一校验空白输入、trim、嵌入控制字符与不支持的 runtime 客户端。避免换行破坏 dotenv 或控制字符生成不可解析的 TOML。
2. WorkBuddy 写入前记录原始字节，发布前重新比较，发现客户端并发修改即提示冲突。失败时删除临时文件。
3. WorkBuddy 纳入首写原文件备份，备份失败则终止发布。更新和删除保留用户模型及未知顶层字段。
4. WorkBuddy 测试备份目录与临时客户端文件同处隔离目录。
5. 其余客户端复用现有写入事务、故障恢复和三方编辑冲突对话框。编辑冲突可选择保留编辑内容或外部内容。并发文件冲突会拒绝写入并要求重试。

发布前重读与文件替换之间存在外部进程写入的短暂窗口。当前文件系统机制采用乐观检测，测试报告保留此限制。

## 验证记录

- 前端定向测试共 86 项通过，含五客户端配置生成 13、相关回归 41、编辑冲突及桌面配置 32。
- TypeScript 类型检查通过。
- Rust 定向测试共 98 项通过，含 WorkBuddy 20、多文件恢复 18、Claude Desktop 41、Gemini 配置 15、底层备份引擎 4。
- 用户已确认备有专用测试账号和有限额度密钥，真实登录及计费调用尚待联调。
- 用户确认签名证书与更新托管稍后准备。当前安装包未签名，自动更新关闭，发布阶段落实。

阶段交付为配置与恢复开发基线、能力清单及自动化验证。真实登录与请求验收依计划在第四阶段执行。


## 构建与执行命令

前端构建及 70 个界面资源的品牌检查通过。本轮交付包含源码修复与验收报告，桌面发布目录中的 0.1.1 安装包为此前基线版本。

Rust 测试曾遇到内存不足和编译器线程栈溢出，采用单任务、关闭链接优化及设置 RUST_MIN_STACK 后完成。复现命令如下。

```powershell
$env:Path="$HOME/.cargo/bin;$env:Path"
$env:CARGO_TARGET_DIR='D:/Aittcoway-build-1215/target'
$env:CC_SWITCH_TEST_HOME='C:/Users/Lee Aigc/Desktop/jimumao/.phase1-sandbox'
$env:RUST_MIN_STACK='33554432'
cargo test --manifest-path src-tauri/Cargo.toml --release --lib --config 'profile.release.lto=false' --config 'profile.release.package.aittcoway.opt-level=0' --config 'profile.release.package.aittcoway.codegen-units=256' -j 1 workbuddy_config::tests -- --test-threads=1
```

编译完成后直接运行同一测试二进制，以 mode::operation::tests、claude_desktop_config::tests、gemini_config::tests、live::engine::tests 为过滤条件，均退出 0。前端测试使用 --maxWorkers=1 --minWorkers=1，类型检查执行 pnpm typecheck，界面构建执行 pnpm build:renderer。
