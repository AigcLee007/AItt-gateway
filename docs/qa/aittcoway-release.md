# Aittcoway 发布准备检查

检查日期为 2026-12-16。当前交付仍为 v0.4.0 Windows x64 内测包，不是正式候选版。

用户确认目前没有签名证书，按无证书内部测试版继续。本轮将已构建安装包复制到 `C:/Users/Lee Aigc/Desktop/jimumao/Aittcoway/Aittcoway_0.4.0_x64-setup.exe`。自动更新保持关闭。

## 本机发布检查

| 检查项             | 结果   | 证据                                                                                                                                                                   |
| ------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 版本号             | 通过   | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 均为 0.4.0。主程序文件版本与产品版本为 0.4.0。                                                     |
| 启动栈             | 通过   | 构建配置指定 `/STACK:16777216`，主程序 PE 头的 Stack Reserve 为 16,777,216 字节。                                                                                      |
| 冷启动             | 通过   | 在独立的 `CC_SWITCH_TEST_HOME`、APPDATA、LOCALAPPDATA 和 WebView 数据目录下冷启动 10 次，10 次主窗口均响应。                                                           |
| 单实例             | 通过   | 首次启动期间再次启动，第二进程退出且首进程保持响应。                                                                                                                   |
| 安装包哈希         | 通过   | `Aittcoway_0.4.0_x64-setup.exe` SHA-256 为 `BFDA99E6C7DF78AA83AF7383A26F710929C0CF8F116A7A9D46A2493E2639E746`。                                                        |
| 安装包签名         | 未通过 | Authenticode 状态为 `NotSigned`。当前用户证书库未检测到代码签名证书。                                                                                                  |
| 自动更新           | 禁用   | Tauri updater 的 endpoints 为空，`createUpdaterArtifacts=false`，运行时 `UPDATE_FEED_CONFIGURED=false`。配置中的 updater 公钥必须在 Aittcoway 自有签名密钥就绪后替换。 |
| 干净环境升级       | 未验证 | 未在干净 Windows 环境安装，也未测试 0.1.1 手动升级、更新取消、断网、签名拒绝、回退及卸载。                                                                             |
| 第四阶段十条主路径 | 未通过 | 五客户端实机和官方账号验收未完成，见 `docs/qa/aittcoway-phase4.md`。                                                                                                   |

十次冷启动测试使用 `D:/Aittcoway-build-1215/target/release/aittcoway.exe`。每次运行设置独立配置与 WebView 数据目录，未读取或修改用户的真实客户端配置。测试后结束了这些测试进程。

## 发布条件

- 取得 Aittcoway 自有 Windows 代码签名证书，并对主程序和安装包签名验证。
- 准备自有 updater minisign 私钥、公钥和 HTTPS 更新托管，替换当前配置公钥，生成并验证更新清单及签名产物。
- 完成第四阶段五客户端真实切换与恢复验收，解决 Codex Responses 和 Gemini 原生调用的线上 HTTP 401。
- 在干净 Windows 10/11 x64 环境完成安装升级、回退、卸载和用户数据保留验证。
- 完成候选版观察后再生成正式发布包，并复核签名、哈希、更新来源和主路径。

现阶段保持自动更新关闭。v0.4.0 安装包仅适合内部测试，不应作为正式公开发行版。

本轮重新复制构建产物后，SHA-256 与此前记录一致，Authenticode 状态仍为 `NotSigned`。隔离主程序的十次冷启动和单实例接管检查通过。安装程序尚未在干净 Windows 环境实际安装，因此构建产物不等于安装验收通过。
