# Aittcoway 首版设计

用户已确定基于 CC Switch 深度二次开发、使用官方 New API 和品牌 Aittcoway，并授权持续实施。

首屏提供专用 AITTCO 工作台，固定 API 地址，输入一个 Key 后获取真实模型列表。四个连接卡片分别选择 Codex、Claude Code、Claude Desktop 和 Gemini CLI 模型。保存供应商不激活配置，用户在对应卡片点击连接后才调用现有切换接口。模型不按名称猜测协议能力，选择由用户确认。Claude Desktop 映射三个角色到所选模型，不声明未经确认的上下文能力。

复用现有 Rust 转发、备份、供应商存储、模型获取和恢复功能。密钥输入只存在 React 内存，保存后沿用现有供应商存储，首版不宣称加密。日志不记录 Key。浏览器只展示界面，明确说明原生能力不可用，不用伪造成功数据。

品牌数据目录采用 .aittcoway，不回退到已有 .cc-switch 数据。调试启动设置 CC_SWITCH_TEST_HOME 为项目内 sandbox-home，防止自动导入和初始化改动当前真实客户端配置。Tauri app id、Claude Desktop profile id 和代理默认端口独立。保留上游许可证。

Windows 构建需要 Rust MSVC 与 Visual Studio C++ SDK。安装与编译独立进行，不向现有客户端注入凭据。真实 API 与端到端验收需要用户在本地桌面客户端输入测试 Key。余额和真实扣费后续按 New API 版本接口接入，首版不显示虚构余额。
