//! Puts the icon and the version text into the exe with the Windows SDK's own resource compiler.
use std::{env, fs, path::{Path, PathBuf}, process::Command};

fn compiler() -> Option<PathBuf> {
    let kits = Path::new(r"C:\Program Files (x86)\Windows Kits\10\bin");
    let mut found: Vec<PathBuf> = fs::read_dir(kits).ok()?.flatten().map(|d| d.path().join(r"x64\rc.exe")).filter(|p| p.exists()).collect();
    found.sort();
    found.pop()
}

fn main() {
    for f in ["ui", "assets/app.rc", "assets/icon.ico"] {
        println!("cargo:rerun-if-changed={f}");
    }
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("app.res");
    match compiler() {
        Some(ref rc) if Command::new(rc).current_dir("assets").arg("/nologo").arg(format!("/fo{}", out.display())).arg("app.rc").status().map(|s| s.success()).unwrap_or(false) => println!("cargo:rustc-link-arg-bins={}", out.display()),
        _ => println!("cargo:warning=no resource compiler, the exe gets no icon"),
    }
}
