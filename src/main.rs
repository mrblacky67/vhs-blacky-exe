//! VHS Blacky: one window around the page in ui/. The page does all the work on the graphics card;
//! this side hands it its files, asks where to save, and writes the result to disk.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{borrow::Cow, cell::RefCell, path::PathBuf, process::Command, rc::Rc};
use winit::{
    application::ApplicationHandler,
    dpi::LogicalSize,
    event::WindowEvent,
    event_loop::{ActiveEventLoop, EventLoop, EventLoopProxy},
    platform::windows::IconExtWindows,
    window::{Icon, Window, WindowId},
};
use wry::{http::Response, WebContext, WebView, WebViewBuilder};

const PAGE: &[(&str, &str, &[u8])] = &[
    ("", "text/html; charset=utf-8", include_bytes!("../ui/index.html")),
    ("tape-data.js", "text/javascript", include_bytes!("../ui/tape-data.js")),
    ("tape-gl.js", "text/javascript", include_bytes!("../ui/tape-gl.js")),
    ("mp4.js", "text/javascript", include_bytes!("../ui/mp4.js")),
    ("plan.js", "text/javascript", include_bytes!("../ui/plan.js")),
    ("app.js", "text/javascript", include_bytes!("../ui/app.js")),
];

enum Said {
    Page(String),
    Written(bool),
}

struct App {
    said: EventLoopProxy<Said>,
    given: Option<PathBuf>,
    /// where the next finished video goes
    target: Rc<RefCell<Option<PathBuf>>>,
    last: Option<PathBuf>,
    // the view has to go before the window it sits in
    view: Option<WebView>,
    window: Option<Window>,
    context: Option<WebContext>,
}

fn trouble(text: &str) -> ! {
    rfd::MessageDialog::new().set_level(rfd::MessageLevel::Error).set_title("VHS Blacky").set_description(text).show();
    std::process::exit(1)
}

impl ApplicationHandler<Said> for App {
    fn resumed(&mut self, el: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let look = Window::default_attributes().with_title("VHS Blacky").with_inner_size(LogicalSize::new(1240.0, 820.0)).with_min_inner_size(LogicalSize::new(960.0, 660.0)).with_window_icon(Icon::from_resource(1, None).ok());
        let window = el.create_window(look).unwrap_or_else(|e| trouble(&format!("Jendela nggak bisa dibuka / The window could not be opened: {e}")));
        let home = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir).join("VHS Blacky");
        self.context = Some(WebContext::new(Some(home)));

        let given = self.given.clone();
        let (page, done, target) = (self.said.clone(), self.said.clone(), self.target.clone());
        let name = given.as_ref().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().replace(['"', '\\'], "")).unwrap_or_default();
        let built = WebViewBuilder::new_with_web_context(self.context.as_mut().unwrap())
            .with_custom_protocol("vhsin".into(), move |_, ask| {
                let path = ask.uri().path().trim_start_matches('/');
                if path == "given" {
                    if let Some(bytes) = given.as_ref().and_then(|p| std::fs::read(p).ok()) {
                        return Response::builder().header("Content-Type", "application/octet-stream").body(Cow::from(bytes)).unwrap();
                    }
                }
                match PAGE.iter().find(|p| p.0 == path) {
                    Some((_, kind, bytes)) => Response::builder().header("Content-Type", *kind).body(Cow::from(*bytes)).unwrap(),
                    None => Response::builder().status(404).body(Cow::from(&b""[..])).unwrap(),
                }
            })
            .with_initialization_script(format!("window.vhsinGiven = \"{name}\";"))
            .with_ipc_handler(move |m| {
                let _ = page.send_event(Said::Page(m.into_body()));
            })
            .with_download_started_handler(move |_, to| match target.borrow_mut().take() {
                Some(p) => {
                    *to = p;
                    true
                }
                None => false,
            })
            .with_download_completed_handler(move |_, _, ok| {
                let _ = done.send_event(Said::Written(ok));
            })
            .with_background_color((198, 192, 180, 255))
            .with_autoplay(true)
            .with_url("vhsin://localhost/")
            .build(&window);
        match built {
            Ok(v) => self.view = Some(v),
            Err(e) => trouble(&format!("WebView2 belum ada di Windows ini. Pasang \"WebView2 Runtime\" dari Microsoft, lalu buka lagi.\n\nThis Windows has no WebView2. Install Microsoft's \"WebView2 Runtime\" and start again.\n\n{e}")),
        }
        self.window = Some(window);
    }

    fn user_event(&mut self, _: &ActiveEventLoop, said: Said) {
        let Some(view) = &self.view else { return };
        match said {
            Said::Page(m) => {
                if let Some((title, name)) = m.strip_prefix("save:").and_then(|s| s.split_once('\n')) {
                    // VHS_OUT: a folder to save into without asking, for scripts
                    let to = match std::env::var_os("VHS_OUT") {
                        Some(dir) => Some(PathBuf::from(dir).join(name)),
                        None => {
                            let mut ask = rfd::FileDialog::new().set_title(title).add_filter("MP4", &["mp4"]).set_file_name(name);
                            if let Some(w) = &self.window {
                                ask = ask.set_parent(w);
                            }
                            if let Some(dir) = self.last.as_ref().or(self.given.as_ref()).and_then(|p| p.parent()) {
                                ask = ask.set_directory(dir);
                            }
                            ask.save_file()
                        }
                    };
                    let yes = to.is_some();
                    if let Some(p) = to {
                        self.last = Some(p.clone());
                        *self.target.borrow_mut() = Some(p);
                    }
                    let _ = view.evaluate_script(&format!("vhsinPlace({yes})"));
                } else if m == "show" {
                    if let Some(p) = &self.last {
                        use std::os::windows::process::CommandExt;
                        let _ = Command::new("explorer").raw_arg(format!("/select,\"{}\"", p.display())).spawn();
                    }
                }
            }
            Said::Written(ok) => {
                let _ = view.evaluate_script(&format!("vhsinSaved({ok})"));
            }
        }
    }

    fn window_event(&mut self, el: &ActiveEventLoop, _: WindowId, event: WindowEvent) {
        if let WindowEvent::CloseRequested = event {
            self.view = None;
            el.exit();
        }
    }
}

fn main() {
    let el = EventLoop::<Said>::with_user_event().build().unwrap_or_else(|e| trouble(&e.to_string()));
    let mut app = App { said: el.create_proxy(), given: std::env::args_os().nth(1).map(PathBuf::from).filter(|p| p.is_file()), target: Rc::default(), last: None, view: None, window: None, context: None };
    let _ = el.run_app(&mut app);
}
