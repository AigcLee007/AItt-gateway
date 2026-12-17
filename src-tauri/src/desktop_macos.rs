use serde_json::Value;
use std::{path::Path, time::Duration};
pub async fn run(client: &str, action: &str, file: Option<&Path>) -> Result<Value, String> {
    let work = tempfile::tempdir().map_err(|_| "无法创建安装临时目录")?;
    let mut command = tokio::process::Command::new("/bin/bash");
    command
        .args(["-c", include_str!("desktop-macos.sh")])
        .env("AW_APP", client)
        .env("AW_ACTION", action)
        .env("AW_RESULT", work.path().join("status.plist"))
        .env(
            "AW_ARCH",
            if cfg!(target_arch = "aarch64") {
                "arm64"
            } else {
                "x86_64"
            },
        )
        .kill_on_drop(true);
    if let Some(file) = file {
        command.env("AW_FILE", file);
    }
    let output = tokio::time::timeout(
        Duration::from_secs(if file.is_some() { 600 } else { 45 }),
        command.output(),
    )
    .await
    .map_err(|_| "操作超时，请重新检测客户端")?
    .map_err(|_| "无法调用 macOS 应用安装服务")?;
    if !output.status.success() {
        return Err(
            if String::from_utf8_lossy(&output.stderr).contains("client-running") {
                "客户端仍在运行，请保存工作并完全退出后重试"
            } else if action == "install" {
                "安装失败，请检查镜像包、可用空间和 Applications 目录权限"
            } else {
                "无法操作客户端，请检查 Applications 目录中的应用"
            }
            .into(),
        );
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "无法读取 macOS 客户端状态".into())
}
