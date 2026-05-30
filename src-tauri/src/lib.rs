use std::sync::Mutex;

use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_positioner::{Position, WindowExt};

struct AppState {
    long_phase_active: Mutex<bool>,
    tray_popup_open: Mutex<bool>,
}

fn close_tray_popup(app: &AppHandle, state: &AppState) {
    if let Some(win) = app.get_webview_window("tray-popup") {
        let _ = win.close();
    }
    *state.tray_popup_open.lock().unwrap() = false;
}

fn open_tray_popup(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
    let win = if let Some(existing) = app.get_webview_window("tray-popup") {
        existing
    } else {
        WebviewWindowBuilder::new(app, "tray-popup", WebviewUrl::App("index.html".into()))
            .title("habits")
            .inner_size(350.0, 540.0)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()?
    };

    let _ = win.move_window(Position::TrayBottomCenter);
    let _ = win.show();
    let _ = win.set_focus();
    *state.tray_popup_open.lock().unwrap() = true;
    let _ = app.emit("tray-popup-opened", ());
    Ok(())
}

fn toggle_tray_popup(app: &AppHandle, state: &AppState) {
    let is_open = *state.tray_popup_open.lock().unwrap();
    if is_open {
        close_tray_popup(app, state);
    } else if open_tray_popup(app, state).is_err() {
        *state.tray_popup_open.lock().unwrap() = false;
    }
}

fn close_break_warning(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("break-warning") {
        let _ = win.close();
    }
}

fn open_settings_window(app: &AppHandle) -> tauri::Result<()> {
    let win = if let Some(existing) = app.get_webview_window("settings") {
        existing
    } else {
        WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html".into()))
            .title("Settings")
            .inner_size(420.0, 320.0)
            .resizable(true)
            .always_on_top(true)
            .visible(false)
            .build()?
    };

    let _ = win.set_always_on_top(true);
    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}

fn sync_break_warning(app: &AppHandle, visible: bool, remaining_seconds: i32) -> tauri::Result<()> {
    if !visible {
        close_break_warning(app);
        return Ok(());
    }

    let win = if let Some(existing) = app.get_webview_window("break-warning") {
        existing
    } else {
        WebviewWindowBuilder::new(app, "break-warning", WebviewUrl::App("index.html".into()))
            .title("Break warning")
            .inner_size(480.0, 64.0)
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()?
    };

    if !win.is_visible().unwrap_or(false) {
        let _ = app.emit_to("break-warning", "break-warning-update", remaining_seconds);
        let _ = win.move_window(Position::TopCenter);
        let _ = win.show();
    } else {
        let _ = app.emit_to("break-warning", "break-warning-update", remaining_seconds);
    }
    Ok(())
}

#[tauri::command]
fn set_long_phase_active(app: AppHandle, state: State<'_, AppState>, active: bool) {
    *state.long_phase_active.lock().unwrap() = active;
    if !active {
        close_tray_popup(&app, &state);
        close_break_warning(&app);
    }
}

#[tauri::command]
fn sync_break_warning_command(app: AppHandle, visible: bool, remaining_seconds: i32) {
    let _ = sync_break_warning(&app, visible, remaining_seconds);
}

#[tauri::command]
fn open_settings_window_command(app: AppHandle) {
    let _ = open_settings_window(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState {
            long_phase_active: Mutex::new(true),
            tray_popup_open: Mutex::new(false),
        })
        .on_window_event(|window, event| {
            match event {
                WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                WindowEvent::Destroyed if window.label() == "tray-popup" => {
                    let app = window.app_handle();
                    *app.state::<AppState>().tray_popup_open.lock().unwrap() = false;
                }
                _ => {}
            }
        })
        .setup(|app| {
            #[cfg(desktop)]
            {
                TrayIconBuilder::new()
                    .icon(app.default_window_icon().unwrap().clone())
                    .tooltip("habits")
                    .on_tray_icon_event(|tray, event| {
                        tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);

                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let handle = tray.app_handle();
                            let long_active = *handle
                                .state::<AppState>()
                                .long_phase_active
                                .lock()
                                .unwrap();

                            if !long_active {
                                return;
                            }

                            toggle_tray_popup(handle, &*handle.state::<AppState>());
                        }
                    })
                    .build(app)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_long_phase_active,
            sync_break_warning_command,
            open_settings_window_command
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app_handle, event| {
            match event {
                // Show the main window again when the Dock icon is clicked after hiding
                #[cfg(target_os = "macos")]
                RunEvent::Reopen { .. } => {
                    if let Some(window) = app_handle.get_webview_window("main") {
                        if !window.is_visible().unwrap_or(false) {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                }
                // Quit on Cmd+Q (exit code set); keep running when the main window is closed
                RunEvent::ExitRequested { api, code, .. } => {
                    if code.is_none() {
                        api.prevent_exit();
                    }
                }
                _ => {}
            }
        });
}
