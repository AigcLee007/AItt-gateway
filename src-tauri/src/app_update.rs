//! 后台检查、预下载并校验，用户确认后才安装。

use crate::sync_utils::MutexExt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use crate::unsigned_update::{Update, Updater};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// 待安装的版本变了就发给前端：载荷是 `Option<ReadyUpdate>`，`null` 表示缓存作废了
/// （版本被撤回），提示要收起。
pub const UPDATE_READY_EVENT: &str = "app-update-ready";
pub const UPDATE_AVAILABLE_EVENT: &str = "app-update-available";
static AVAILABLE: Mutex<Option<ReadyUpdate>> = Mutex::new(None);

/// 启动后第一次检查的延迟：避开启动时的接管、导入等重活。
const FIRST_CHECK_DELAY: Duration = Duration::from_secs(60);
/// Aittcoway 常驻托盘，一挂就是几天；只在启动时查一次，这个开关就形同虚设。
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

struct PendingUpdate {
    update: Update,
    bytes: Vec<u8>,
}

static PENDING: Mutex<Option<PendingUpdate>> = Mutex::new(None);
static DOWNLOADING: AtomicBool = AtomicBool::new(false);
/// 弹窗、关于页、托盘三个入口共用：同一时间只能有一次安装（安装会替换应用、做退出清理）。
static INSTALLING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReadyUpdate {
    pub version: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoUpdateStatus {
    /// 这台机器能不能自动安装（便携版、Linux 非 AppImage 不行）。
    pub supported: bool,
    /// 是否启用后台更新检查。
    pub enabled: bool,
    pub downloading: bool,
    /// 用户请求后已下载、待安装的版本。
    pub ready: Option<ReadyUpdate>,
    pub available: Option<ReadyUpdate>,
    /// 有应用在用路由服务：重启会切断进行中的请求，安装提示里要写明。
    pub routing_in_use: bool,
}

/// 便携版：可执行文件旁边有 `portable.ini`。便携版没有安装器，只能去下载页手动换。
pub fn is_portable() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("portable.ini").is_file()))
        .unwrap_or(false)
}

/// Tauri updater 在 Linux 上只会替换 AppImage；deb / rpm 装的版本由系统包管理器管。
#[cfg(target_os = "linux")]
fn platform_supports_self_install() -> bool {
    false
}

#[cfg(not(target_os = "linux"))]
fn platform_supports_self_install() -> bool {
    cfg!(any(target_os = "windows", target_os = "macos"))
}

const UPDATE_FEED_CONFIGURED: bool = true;

pub fn auto_install_supported() -> bool {
    !is_portable() && platform_supports_self_install() && UPDATE_FEED_CONFIGURED
}

fn pending_guard() -> std::sync::MutexGuard<'static, Option<PendingUpdate>> {
    PENDING.lock_recover()
}

/// 已下载、待安装的版本。
pub fn ready() -> Option<ReadyUpdate> {
    pending_guard().as_ref().map(|pending| ReadyUpdate {
        version: pending.update.version.clone(),
        notes: pending.update.body.clone(),
    })
}

pub fn status(routing_in_use: bool) -> AutoUpdateStatus {
    AutoUpdateStatus {
        supported: auto_install_supported(),
        enabled: crate::settings::get_settings().background_download_enabled,
        downloading: DOWNLOADING.load(Ordering::SeqCst),
        ready: ready(),
        available: AVAILABLE.lock_recover().clone(),
        routing_in_use,
    }
}

/// 缓存里这个版本的安装包（复制一份）。不从缓存取走：安装失败时还能再装，离线也能重试；
/// 安装成功进程就退出了，缓存不用清。
pub fn pending_bytes_for(version: &str) -> Option<Vec<u8>> {
    pending_guard()
        .as_ref()
        .filter(|pending| pending.update.version == version)
        .map(|pending| pending.bytes.clone())
}

/// 离线时的退路：检查不了更新，就装已经下好的那个版本（同样只复制、不取走）。
pub fn any_pending() -> Option<(Update, Vec<u8>)> {
    pending_guard()
        .as_ref()
        .map(|pending| (pending.update.clone(), pending.bytes.clone()))
}

/// 缓存作废（服务器上已经没有这个版本了）：清掉，并让前端提示和托盘入口一起收起。
pub fn discard_pending(app: &AppHandle) {
    if pending_guard().take().is_some() {
        log::info!("已下载的应用更新不再可用，已丢弃");
        let _ = app.emit(UPDATE_READY_EVENT, None::<ReadyUpdate>);
        crate::tray::refresh_tray_menu(app);
    }
}

/// 安装期间持有；安装失败返回时随 drop 释放，成功时进程直接退出 / 重启。
pub struct InstallGuard;

impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALLING.store(false, Ordering::SeqCst);
    }
}

pub fn is_installing() -> bool {
    INSTALLING.load(Ordering::SeqCst)
}

/// 拿到安装权；已经有一次安装在跑就返回 `None`。
pub fn begin_install() -> Option<InstallGuard> {
    // 不能写 `then_some(InstallGuard)`：守卫会先构造出来，拿不到安装权时随即 drop，
    // 反而把别人持有的锁清掉。
    if INSTALLING.swap(true, Ordering::SeqCst) {
        None
    } else {
        Some(InstallGuard)
    }
}

pub fn build_updater(app: &AppHandle) -> Result<Updater, String> {
    Ok(Updater::new(app))
}

static TRANSFER: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static PREFERENCE_CHANGED: tokio::sync::Notify = tokio::sync::Notify::const_new();

pub async fn transfer_lock() -> tokio::sync::MutexGuard<'static, ()> {
    TRANSFER.lock().await
}

pub fn download_preference_changed(app: &AppHandle) {
    PREFERENCE_CHANGED.notify_one();
    if !crate::settings::get_settings().background_download_enabled {
        discard_pending(app);
    }
}

struct DownloadingFlag<'a>(&'a AppHandle);
impl Drop for DownloadingFlag<'_> {
    fn drop(&mut self) {
        DOWNLOADING.store(false, Ordering::SeqCst);
        let _ = self.0.emit("app-update-downloading", false);
    }
}

pub async fn download_latest(app: &AppHandle) -> Result<Option<ReadyUpdate>, String> {
    refresh(app, true).await
}

async fn refresh(app: &AppHandle, manual: bool) -> Result<Option<ReadyUpdate>, String> {
    let _transfer = transfer_lock().await;
    if is_installing() {
        return Ok(ready());
    }
    let update = build_updater(app)?.check().await?;
    let available = update.as_ref().map(|u| ReadyUpdate {
        version: u.version.clone(),
        notes: u.body.clone(),
    });
    if ready() != available {
        discard_pending(app);
    }
    let download = update.is_some()
        && ready().is_none()
        && (manual || crate::settings::get_settings().background_download_enabled);
    let _flag = download.then(|| {
        DOWNLOADING.store(true, Ordering::SeqCst);
        let _ = app.emit("app-update-downloading", true);
        DownloadingFlag(app)
    });
    *AVAILABLE.lock_recover() = available.clone();
    let _ = app.emit(UPDATE_AVAILABLE_EVENT, available);
    let Some(update) = update.filter(|_| download) else {
        return Ok(ready());
    };
    let bytes = update.download(|_, _| {}, || {}).await?;
    let ready_update = ReadyUpdate {
        version: update.version.clone(),
        notes: update.body.clone(),
    };
    {
        let mut pending = pending_guard();
        if !manual && !crate::settings::get_settings().background_download_enabled {
            return Ok(None);
        }
        *pending = Some(PendingUpdate { update, bytes });
    }
    let _ = app.emit(UPDATE_READY_EVENT, Some(&ready_update));
    crate::tray::refresh_tray_menu(app);
    Ok(Some(ready_update))
}

/// Changing the preference also cancels an in-flight background transfer.
pub fn spawn_background_loop(app: AppHandle) {
    if !auto_install_supported() || cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let mut delay = FIRST_CHECK_DELAY;
        loop {
            tokio::select! {
                _ = tokio::time::sleep(delay) => {},
                _ = PREFERENCE_CHANGED.notified() => {},
            }
            delay = CHECK_INTERVAL;
            tokio::select! {
                result = refresh(&app, false) => {
                    if let Err(e) = result {
                        log::warn!("后台更新失败: {e}");
                        delay = Duration::from_secs(15 * 60);
                    }
                }
                _ = PREFERENCE_CHANGED.notified() => {
                    delay = Duration::ZERO;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_install_runs_at_a_time_and_failure_releases_it() {
        let first = begin_install().expect("first install gets the slot");
        assert!(is_installing());
        assert!(begin_install().is_none(), "second entry point is refused");
        // 被拒的那次不能顺手把锁放掉，第三个入口照样要被拒
        assert!(is_installing());
        assert!(
            begin_install().is_none(),
            "third entry point is refused too"
        );
        drop(first); // 安装失败返回
        assert!(!is_installing());
        let again = begin_install();
        assert!(again.is_some());
    }
}
