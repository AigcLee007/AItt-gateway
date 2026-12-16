# Aittcoway Windows 发布

源码仓库为 `AigcLee007/AItt-gateway`。下载页为 https://apiapi.work/aittcoway/ ，更新清单为 https://apiapi.work/aittcoway/latest.json 。

## 日常更新

1. 修改功能并同步 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 中本项目版本和 `src-tauri/tauri.conf.json` 的版本。
2. 提交并推送 `main`。GitHub Actions 自动测试并构建 Windows x64 安装包，构建产物可在 Actions 下载。
3. 准备正式发布时创建同版本标签，例如 `git tag v0.4.2`，再运行 `git push origin v0.4.2`。
4. 标签构建通过后先上传服务器并原子替换更新清单，公网清单校验通过后，再用同一份构建产物发布 GitHub Release。下载页自动显示最新版。

普通代码推送产生构建产物。版本标签触发面向用户的正式发布。

## 客户端更新

安装版启动一分钟后检查更新，之后每六小时检查一次。用户点击“更新并重启”后，客户端下载、验证更新包签名、安装并重新启动。用户可点击“稍后”，同一版本的提示会被记住，在关于页面仍可手动检查更新。升级前会提示当前路由请求可能中断。

旧的 0.4.0 安装包没有启用本次更新源，需要手动安装首个接入更新的版本。便携版需手动安装新版本。

目前使用 Tauri 更新包签名。Windows Authenticode 证书尚未配置，安装器可能显示未知发布者。

## 发布配置

GitHub 仓库 Secrets 保存 `TAURI_SIGNING_PRIVATE_KEY`、`DEPLOY_HOST`、`DEPLOY_PORT`、`DEPLOY_USER`、`DEPLOY_PRIVATE_KEY` 和 `DEPLOY_KNOWN_HOSTS`。当前签名密钥密码为空。如以后更改密码，需要配置 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。

部署根目录默认 `/www/aittcoway`，可用仓库变量 `DEPLOY_ROOT` 覆盖。部署账号为 `aittcoway-deploy`，独立 SSH 密钥用于上传，无 sudo 权限。Nginx 配置位于 `/www/server/panel/vhost/nginx/extension/admin.gptimage.work/aittcoway.conf`。域名复用现有宝塔站点和 HTTPS 证书，请维持其自动续期。

服务器按版本保存安装包及签名。相同版本号禁止替换成不同文件，旧版本清单禁止覆盖较新版本。修复已发布版本时应增加版本号。发布失败可在 GitHub Actions 重新运行失败的任务。

更新私钥保存在开发机用户目录 `.aittcoway-release` 内，应单独备份。后续更新需继续使用相同签名密钥，与应用内公钥配对。
