# Aittcoway 多平台发布

源码仓库为 AigcLee007/AItt-gateway。下载页为 https://apiapi.work/aittcoway/ ，更新清单为 https://apiapi.work/aittcoway/latest.json 。

## v0.4.3 官方账号切换

Windows 和 macOS 都从「连接工作台 → 客户端」进入。请先保存正在进行的工作，切换配置时客户端可能重启。

- Codex 进入「官方账号」，到授权中心分别登录 A 和 B。回到工作台，选择目标账号的「切换并启动」。如需区分用途，可以添加备注或置顶。额度按账号单独查询。失效的授权需在授权中心重新登录，也可以在那里移除账号。
- Codex 自动切换要求客户端使用文件保存登录。系统钥匙串或临时登录模式下，请在客户端内切换。切换前检查目标授权，启动前核对本地登录配置，核对失败会尝试恢复原配置。最终以客户端显示的实际登录为准。
- Claude Desktop 在「官方账号」下添加邮箱和可选工作区，选择「引导切换」。同一邮箱下选择目标工作区，换邮箱时先在 Claude 中退出再重新登录。确认客户端显示正确后，回到工作台点击「我已核对并切换」。手动确认仅在本次使用中显示。移除本地记录不会注销官方账号。
- 备注、排序和 Claude 邮箱保存在本机 WebView 存储。Aittcoway 不接管 Claude Desktop 的密码或会话。Codex 托管账号库首次读取旧版有效数据后自动加密，Windows 使用当前用户的 DPAPI，macOS 使用钥匙串保存加密密钥。此保护仅适用于托管账号库，客户端自己的登录文件仍由客户端管理。切换系统用户、换机或降级至 0.4.2 时可能需要重新授权。存储无法解锁时请恢复系统账户或钥匙串访问并重启应用，保留原文件。

### 实机验收

在 Windows x64、Apple Silicon 和 Intel Mac 上分别测试 Codex A → B → A、API Key → B、过期授权、拒绝退出和启动失败后的恢复。每次启动后核对客户端显示的账号。Claude Desktop 分别验收同邮箱换工作区、不同邮箱重新登录、取消确认、移除记录。不要用工作台的手动确认代替客户端登录验证。

## 构建与发布

同步 package.json、src-tauri/Cargo.toml、src-tauri/Cargo.lock 和 tauri.conf.json 中的版本，推送 main 后自动构建 Windows x64、macOS Apple Silicon 和 macOS Intel。每个平台输出独立构建产物，三个平台都成功后汇总 complete-release。

正式发布使用版本标签，例如 v0.4.2。一个标签生成同一版本的 EXE、两种架构的 DMG、两份 macOS 应用更新压缩包和 SHA256SUMS。所有构建通过后部署服务器，校验公网清单，再把相同文件上传到同一个 GitHub Release。

服务器部署使用 DEPLOY_HOST、DEPLOY_PORT、DEPLOY_USER、DEPLOY_PRIVATE_KEY、DEPLOY_KNOWN_HOSTS，以及可选 DEPLOY_ROOT。默认目录 /www/aittcoway。这里的 SSH 密钥只用于服务器连接。

相同版本禁止替换为不同内容。修复已发布版本应提升版本号。重试失败的部署使用原构建产物。

## 签名与首次安装

Aittcoway 不配置开发者代码签名证书、Apple 公证或 Tauri 更新包签名。Windows 安装器可能显示未知发布者。macOS 首次打开可能需要在系统设置的隐私与安全性中允许打开。Apple Silicon 的 Mach-O 可执行文件包含工具链运行所需的本地 ad-hoc 签名，不使用开发者证书。

v0.4.1 及之前的更新协议需要签名，迁移到新版时手动下载安装一次。已分发的旧安装包和客户端配置保持原有行为。

## 自动更新

安装版启动一分钟后检查更新，之后每六小时检查。后端按照操作系统和程序架构选择更新条目，Windows 下载 EXE，macOS 下载对应的 app.tar.gz。更新只在用户确认后安装。

下载通过 HTTPS，校验 SHA-256 和文件大小。哈希用于检查文件完整性，不提供发布者签名认证。便携版和 Linux 使用手动安装。

macOS 更新会先验证应用包名、版本及架构，在安装目录准备新应用，等待当前应用退出后替换并重新启动。安装目录需要当前用户可写。更新前保存正在进行的路由任务。

## 外部客户端

Codex 和 Claude Desktop 从镜像直接下载。macOS 使用 DMG，按系统架构选择 Codex 包，Claude 使用通用包。安装到 /Applications，权限不足时使用 ~/Applications。原厂安装包保留供应商签名，应用身份与架构会在安装前检查。API Key 仅用于 AITTCO 和本地客户端配置，不发送给镜像站。

两个系统都通过相同的配置服务切换官方账号与中转站。点击切换启动前备份配置，先尝试正常退出客户端，启动失败时尝试恢复原连接。官方账号仍由对应客户端登录。Claude Desktop 网关使用期间保持 Aittcoway 运行。
