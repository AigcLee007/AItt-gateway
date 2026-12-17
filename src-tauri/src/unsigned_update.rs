use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, time::Duration};
use tauri::{AppHandle, Manager};

const ORIGIN: &str = "https://apiapi.work";
const FEED: &str = "https://apiapi.work/aittcoway/latest.json";
const MAX_DOWNLOAD: usize = 512 * 1024 * 1024;

#[derive(Clone, Deserialize)]
pub struct Package {
    pub url: String,
    #[serde(default)]
    pub sha256: String,
    #[serde(default)]
    pub size: u64,
}
#[derive(Deserialize)]
struct Manifest {
    version: String,
    notes: Option<String>,
    pub_date: Option<String>,
    platforms: HashMap<String, Package>,
}
#[derive(Clone)]
pub struct Update {
    pub version: String,
    pub body: Option<String>,
    pub date: Option<String>,
    package: Package,
}
pub struct Updater {
    current: String,
}
fn version_parts(value: &str) -> Result<[u64; 3], String> {
    let parts = value
        .split('.')
        .map(str::parse::<u64>)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| "无效版本号")?;
    parts.try_into().map_err(|_| "无效版本号".into())
}
fn platform_key_for(os: &str, arch: &str) -> String {
    let os = if os == "macos" { "darwin" } else { os };
    format!("{os}-{arch}")
}
pub fn platform_key() -> String {
    platform_key_for(std::env::consts::OS, std::env::consts::ARCH)
}
fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())
}
fn select_update(
    manifest: Manifest,
    current: &str,
    platform: &str,
) -> Result<Option<Update>, String> {
    if version_parts(&manifest.version)? <= version_parts(current)? {
        return Ok(None);
    }
    let Some(package) = manifest.platforms.get(platform) else {
        return Ok(None);
    };
    let url = url::Url::parse(&package.url).map_err(|_| "更新地址无效")?;
    let expected_path = format!("/aittcoway/releases/{}/", manifest.version);
    if url.origin().ascii_serialization() != ORIGIN
        || !url.username().is_empty()
        || url.password().is_some()
        || !url.path().starts_with(&expected_path)
        || url.query().is_some()
        || url.fragment().is_some()
        || package.sha256.len() != 64
        || !package.sha256.bytes().all(|b| b.is_ascii_hexdigit())
        || package.size == 0
        || package.size > MAX_DOWNLOAD as u64
    {
        return Err("更新元数据校验失败".into());
    }
    let extension = if platform.starts_with("darwin-") {
        ".app.tar.gz"
    } else {
        "-setup.exe"
    };
    if !url.path().ends_with(extension) {
        return Err("更新安装包与系统不匹配".into());
    }
    Ok(Some(Update {
        version: manifest.version,
        body: manifest.notes,
        date: manifest.pub_date,
        package: package.clone(),
    }))
}
impl Updater {
    pub fn new(app: &AppHandle) -> Self {
        Self {
            current: app.package_info().version.to_string(),
        }
    }
    pub async fn check(&self) -> Result<Option<Update>, String> {
        let response = http()?
            .get(FEED)
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        let mut response = response;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
            if bytes.len() + chunk.len() > 1024 * 1024 {
                return Err("更新清单过大".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        let manifest: Manifest =
            serde_json::from_slice(&bytes).map_err(|_| "更新清单格式不正确")?;
        select_update(manifest, &self.current, &platform_key())
    }
}
impl Update {
    fn verify(&self, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() as u64 != self.package.size
            || format!("{:x}", Sha256::digest(bytes)) != self.package.sha256.to_lowercase()
        {
            return Err("更新包完整性校验失败，请重新下载".into());
        }
        Ok(())
    }
    pub async fn download<F, G>(&self, mut progress: F, finish: G) -> Result<Vec<u8>, String>
    where
        F: FnMut(usize, Option<u64>),
        G: FnOnce(),
    {
        let mut response = http()?
            .get(&self.package.url)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
            if bytes.len() + chunk.len() > self.package.size as usize {
                return Err("更新包大小异常".into());
            }
            progress(chunk.len(), Some(self.package.size));
            bytes.extend_from_slice(&chunk);
        }
        self.verify(&bytes)?;
        finish();
        Ok(bytes)
    }
    pub async fn install(&self, app: &AppHandle, bytes: Vec<u8>) -> Result<(), String> {
        self.verify(&bytes)?;
        let folder = app
            .path()
            .app_cache_dir()
            .map_err(|e| e.to_string())?
            .join("updates")
            .join(&self.version);
        std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        #[cfg(target_os = "windows")]
        {
            let installer = folder.join("Aittcoway-setup.exe");
            std::fs::write(&installer, &bytes).map_err(|e| e.to_string())?;
            let mut command = std::process::Command::new(installer);
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
            command
                .args(["/P", "/UPDATE"])
                .spawn()
                .map_err(|e| e.to_string())?;
            app.exit(0);
            Ok(())
        }
        #[cfg(target_os = "macos")]
        {
            let archive = folder.join("Aittcoway.app.tar.gz");
            std::fs::write(&archive, &bytes).map_err(|e| e.to_string())?;
            let executable = std::env::current_exe().map_err(|e| e.to_string())?;
            let bundle = executable
                .ancestors()
                .find(|path| path.extension().and_then(|part| part.to_str()) == Some("app"))
                .ok_or("无法确定应用目录")?;
            if bundle.extension().and_then(|s| s.to_str()) != Some("app") {
                return Err("请从 Applications 中启动安装版".into());
            }
            let script = folder.join("install.sh");
            std::fs::write(&script, include_str!("update-macos.sh")).map_err(|e| e.to_string())?;
            let mut command = tokio::process::Command::new("/bin/bash");
            let prepared = folder.join("prepared");
            command
                .arg(&script)
                .args(["prepare"])
                .arg(&archive)
                .arg(bundle)
                .arg(std::process::id().to_string())
                .arg(&prepared)
                .env("AW_VERSION", &self.version)
                .env(
                    "AW_ARCH",
                    if cfg!(target_arch = "aarch64") {
                        "arm64"
                    } else {
                        "x86_64"
                    },
                );
            let output = command.output().await.map_err(|e| e.to_string())?;
            if !output.status.success() {
                return Err("无法准备更新，请检查应用目录权限与安装包".into());
            }
            // The helper waits for this process to exit before replacing the bundle.
            std::process::Command::new("/usr/bin/nohup")
                .arg("/bin/bash")
                .arg(&script)
                .arg("replace")
                .arg(archive)
                .arg(bundle)
                .arg(std::process::id().to_string())
                .arg(prepared)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .map_err(|e| e.to_string())?;
            app.exit(0);
            Ok(())
        }
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        {
            let _ = (app, bytes);
            Err("当前系统不支持自动安装".into())
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    current_version: String,
    available_version: String,
    notes: Option<String>,
    pub_date: Option<String>,
}
#[tauri::command]
pub async fn check_app_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    Ok(Updater::new(&app).check().await?.map(|update| UpdateInfo {
        current_version: app.package_info().version.to_string(),
        available_version: update.version,
        notes: update.body,
        pub_date: update.date,
    }))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn maps_release_targets_to_manifest_platforms() {
        assert_eq!(platform_key_for("windows", "x86_64"), "windows-x86_64");
        assert_eq!(platform_key_for("macos", "aarch64"), "darwin-aarch64");
        assert_eq!(platform_key_for("macos", "x86_64"), "darwin-x86_64");
    }
    fn manifest() -> Manifest {
        serde_json::from_value(serde_json::json!({"version":"0.4.3","notes":null,"pub_date":null,"platforms":{
            "darwin-aarch64":{"url":"https://apiapi.work/aittcoway/releases/0.4.3/Aittcoway_aarch64.app.tar.gz","sha256":"a".repeat(64),"size":10}
        }})).unwrap()
    }
    #[test]
    fn selects_architecture_and_refuses_downgrades() {
        assert!(select_update(manifest(), "0.4.2", "darwin-aarch64")
            .unwrap()
            .is_some());
        assert!(select_update(manifest(), "0.4.2", "windows-x86_64")
            .unwrap()
            .is_none());
        assert!(select_update(manifest(), "0.4.4", "darwin-aarch64")
            .unwrap()
            .is_none());
    }
    #[test]
    fn refuses_foreign_update_origin_and_corrupt_bytes() {
        let mut value = manifest();
        value.platforms.get_mut("darwin-aarch64").unwrap().url =
            "https://example.com/aittcoway/releases/0.4.3/a.app.tar.gz".into();
        assert!(select_update(value, "0.4.2", "darwin-aarch64").is_err());
        let update = select_update(manifest(), "0.4.2", "darwin-aarch64")
            .unwrap()
            .unwrap();
        assert!(update.verify(b"corrupt").is_err());
    }
}
