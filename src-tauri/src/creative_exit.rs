//! Native quit protection: WebView beforeunload does not intercept Cmd-Q.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

static ACTIVE: AtomicBool = AtomicBool::new(false);
static CONFIRMING: AtomicBool = AtomicBool::new(false);
static APPROVED: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "macos")]
pub fn install_menu(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    let menu = Menu::default(app)?;
    if let Some(application) = menu
        .items()?
        .first()
        .and_then(|item| item.as_submenu())
        .cloned()
    {
        let count = application.items()?.len();
        // Replace the native terminate: item with the same Cmd-Q accelerator
        // routed through the existing tray menu dispatcher and ExitRequested.
        // Share the existing dispatcher rather than registering a second quit path.
        application.remove_at(count - 1)?;
        application.append(&MenuItem::with_id(
            app,
            "quit",
            "退出兔子助手",
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

#[tauri::command]
pub fn creative_photo_activity(active: bool) {
    ACTIVE.store(active, Ordering::SeqCst);
    log::debug!("ID-photo native activity: {active}");
}

pub fn confirm_exit(app: &tauri::AppHandle, code: i32) -> bool {
    if APPROVED.swap(false, Ordering::SeqCst) || !ACTIVE.load(Ordering::SeqCst) {
        return false;
    }
    if !CONFIRMING.swap(true, Ordering::SeqCst) {
        let app = app.clone();
        let callback_app = app.clone();
        let mut dialog = app.dialog()
            .message("证件照仍在生成或保存。退出会中断等待，已提交的请求仍可能计费，重启后不会自动重发。确定退出吗？")
            .title("证件照任务尚未完成")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("退出应用".into(), "继续等待".into()));
        if let Some(window) = app.get_window("main") {
            let _ = window.show();
            let _ = window.set_focus();
            dialog = dialog.parent(&window);
        }
        log::info!("Showing pending ID-photo exit confirmation");
        dialog.show(move |confirmed| {
            CONFIRMING.store(false, Ordering::SeqCst);
            if confirmed {
                APPROVED.store(true, Ordering::SeqCst);
                callback_app.exit(code);
            }
        });
    }
    true
}
