use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    io::Write,
    path::Path,
    sync::atomic::{AtomicU8, Ordering},
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

static DOWNLOAD: AtomicU8 = AtomicU8::new(0);
struct Reset;
impl Drop for Reset {
    fn drop(&mut self) {
        DOWNLOAD.store(0, Ordering::SeqCst);
    }
}
fn source(client: &str) -> Result<&'static str, String> {
    match client {
        "codex" => Ok("codexapp"),
        "claude-desktop" => Ok("claudeapp"),
        _ => Err("不支持此客户端".into()),
    }
}
fn arch() -> Result<&'static str, String> {
    if cfg!(target_os = "macos") {
        return Ok(if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        });
    }
    let cpu = std::env::var("PROCESSOR_ARCHITEW6432")
        .or_else(|_| std::env::var("PROCESSOR_ARCHITECTURE"))
        .unwrap_or_default();
    match cpu.to_ascii_lowercase().as_str() {
        "arm64" => Ok("arm64"),
        "amd64" => Ok("x64"),
        _ => Err("仅支持 Windows x64 和 ARM64".into()),
    }
}
async fn run(client: &str, action: &str, file: Option<&Path>) -> Result<Value, String> {
    source(client)?;
    if cfg!(target_os = "macos") {
        return crate::desktop_macos::run(client, action, file).await;
    }
    if !cfg!(windows) {
        return Err("仅支持 Windows 和 macOS 桌面版".into());
    }
    let script = STANDARD.encode(
        include_str!("desktop.ps1")
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect::<Vec<_>>(),
    );
    let mut cmd = tokio::process::Command::new(
        std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("找不到 Windows")?)
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe"),
    );
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &script])
        .env("AW_APP", client)
        .env("AW_ACTION", action)
        .env("AW_ARCH", arch()?)
        .kill_on_drop(true);
    if let Some(path) = file {
        cmd.env("AW_FILE", path);
    }
    let out = tokio::time::timeout(
        Duration::from_secs(if file.is_some() { 600 } else { 45 }),
        cmd.output(),
    )
    .await
    .map_err(|_| "操作超时，请重新检测客户端")?
    .map_err(|_| "无法调用 Windows PowerShell")?;
    if !out.status.success() {
        let text = String::from_utf8_lossy(&out.stderr);
        return Err(
            if text.contains("throw 'running'") || text.contains("0x80073D02") {
                "客户端仍在运行，请从托盘完全退出后重试"
            } else if text.contains("throw 'signature'") || text.contains("throw 'identity'") {
                "安装包签名、发布者或架构校验失败，已阻止安装"
            } else if action == "launch" {
                "未检测到客户端启动，请检查 Windows 应用状态"
            } else if action == "install" {
                "Windows 无法安装，请检查可用空间、系统版本及应用安装权限"
            } else {
                "无法操作客户端，请确认已安装 Windows MSIX 版本"
            }
            .into(),
        );
    }
    serde_json::from_slice(&out.stdout).map_err(|_| "无法读取 Windows 应用状态".into())
}

#[tauri::command]
pub async fn desktop_action(client: String, action: String) -> Result<Value, String> {
    if !matches!(action.as_str(), "status" | "close" | "launch") {
        return Err("无效操作".into());
    }
    run(&client, &action, None).await
}
#[tauri::command]
pub fn desktop_cancel() -> bool {
    DOWNLOAD
        .compare_exchange(1, 2, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
}
fn retry_download(status: reqwest::StatusCode, at_entry: bool) -> bool {
    status != reqwest::StatusCode::TOO_MANY_REQUESTS
        && (at_entry || status.is_server_error() || status == reqwest::StatusCode::REQUEST_TIMEOUT)
}

#[test]
fn desktop_download_retry_policy() {
    use reqwest::StatusCode as S;
    assert!(retry_download(S::NOT_FOUND, true));
    assert!(retry_download(S::FOUND, true));
    assert!(retry_download(S::BAD_GATEWAY, false));
    assert!(retry_download(S::REQUEST_TIMEOUT, false));
    assert!(!retry_download(S::NOT_FOUND, false));
    assert!(!retry_download(S::FOUND, false));
    assert!(!retry_download(S::TOO_MANY_REQUESTS, true));
}

async fn fetch_package(
    http: &reqwest::Client,
    site: &str,
    platform: &str,
) -> Result<reqwest::Response, String> {
    let entry = format!("{site}.agentsmirror.com");
    let mirror = format!("{site}-r2.agentsmirror.com");
    let mut first_error = None;
    for host in [&entry, &mirror] {
        let (message, retry) = match http
            .get(format!("https://{host}/latest/{platform}"))
            .send()
            .await
        {
            Ok(res) if res.status() == reqwest::StatusCode::OK => return Ok(res),
            Ok(res) => {
                let actual = res.url().host_str().unwrap_or(host);
                let status = res.status();
                let reason = if status.is_redirection() {
                    "安装包重定向受限"
                } else if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
                    "请求过于频繁，请稍后重试"
                } else {
                    "下载服务不可用"
                };
                (
                    format!("{reason}（{actual}，HTTP {}）", status.as_u16()),
                    retry_download(status, actual == entry),
                )
            }
            Err(_) => (format!("连接下载服务失败（{host}），请检查网络"), true),
        };
        if let Some(first) = first_error {
            return Err(if first == message {
                message
            } else {
                format!("{first}；{message}")
            });
        }
        if !retry {
            return Err(message);
        }
        first_error = Some(message);
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    unreachable!("two download endpoints")
}

#[tauri::command]
pub async fn desktop_install(client: String, progress: Channel<Value>) -> Result<Value, String> {
    let site = source(&client)?;
    let cpu = arch()?;
    DOWNLOAD
        .compare_exchange(0, 1, Ordering::SeqCst, Ordering::SeqCst)
        .map_err(|_| "已有安装任务")?;
    let _reset = Reset;
    let dir = tempfile::tempdir().map_err(|_| "无法创建临时目录")?;
    let macos = cfg!(target_os = "macos");
    let path = dir
        .path()
        .join(if macos { "desktop.dmg" } else { "desktop.msix" });
    let platform = if macos {
        if client == "claude-desktop" {
            "mac".to_string()
        } else if cpu == "arm64" {
            "mac-arm64".to_string()
        } else {
            "mac-intel".to_string()
        }
    } else {
        format!("win-{cpu}")
    };
    let download = async {
        let http = reqwest::Client::builder()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::custom(move |r| {
                let host = r.url().host_str().unwrap_or_default();
                if r.previous().len() < 4
                    && r.url().scheme() == "https"
                    && (host == format!("{site}-r2.agentsmirror.com")
                        || host == format!("{site}.agentsmirror.com"))
                {
                    r.follow()
                } else {
                    r.stop()
                }
            }))
            .connect_timeout(Duration::from_secs(25))
            .read_timeout(Duration::from_secs(60))
            .build()
            .map_err(|_| "无法初始化下载")?;
        let mut res = fetch_package(&http, site, &platform).await?;
        let total = res.content_length().unwrap_or_default();
        const MAX: u64 = 2_147_483_648;
        if total > MAX {
            return Err("安装包超出大小限制".to_string());
        }
        let mut f = std::fs::File::create(&path).map_err(|_| "无法写入临时目录")?;
        let mut bytes = 0u64;
        let start = Instant::now();
        let mut last = start;
        while let Some(chunk) = res.chunk().await.map_err(|_| "下载中断，请重试")? {
            bytes += chunk.len() as u64;
            if bytes > MAX {
                return Err("安装包超出大小限制".to_string());
            }
            f.write_all(&chunk)
                .map_err(|_| "写入失败，请检查磁盘空间")?;
            if last.elapsed().as_millis() > 250 || total == bytes {
                progress.send(json!({"bytes":bytes,"total":total,"speed":bytes as f64/start.elapsed().as_secs_f64().max(0.01)})).map_err(|_|"下载已取消")?;
                last = Instant::now();
            }
        }
        if bytes == 0 || (total != 0 && total != bytes) {
            return Err("下载不完整，请重试".to_string());
        }
        Ok(())
    };
    tokio::select! {
        result=download=>result?,
        _=async {while DOWNLOAD.load(Ordering::SeqCst)==1 {tokio::time::sleep(Duration::from_millis(150)).await}}=>return Err("下载已取消".into())
    }
    DOWNLOAD
        .compare_exchange(1, 3, Ordering::SeqCst, Ordering::SeqCst)
        .map_err(|_| "下载已取消")?;
    progress
        .send(json!({"verifying":true}))
        .map_err(|_| "下载已取消")?;
    run(&client, "install", Some(&path)).await
}

#[tauri::command]
pub fn check_codex_desktop_store() -> Result<(), String> {
    use crate::codex_config::{
        codex_config_auth_store_mode, read_codex_config_text, CodexAuthStoreMode,
    };
    let config = read_codex_config_text().map_err(|_| "读取 Codex 配置失败")?;
    if !matches!(
        codex_config_auth_store_mode(&config),
        CodexAuthStoreMode::File
    ) {
        return Err(
            "当前 Codex 登录由系统钥匙串或临时会话管理，无法确认账号。请在客户端切换。".into(),
        );
    }
    Ok(())
}

#[tauri::command]
pub fn codex_login_matches(account_id: String) -> Result<bool, String> {
    check_codex_desktop_store()?;
    let path = crate::codex_config::get_codex_auth_path();
    if !path.exists() {
        return Ok(false);
    }
    let auth: Value =
        crate::config::read_json_file(&path).map_err(|_| "无法读取 Codex 登录状态")?;
    crate::codex_config::codex_auth_matches_recorded_managed_oauth(&auth, &account_id)
        .map_err(|_| "无法核对 Codex 登录身份".into())
}
