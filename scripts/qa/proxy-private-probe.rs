// Compile directly with rustc; exercise the production Rust permission entry.
#[path = "../../src-tauri/src/proxy/private_access.rs"]
mod private_access;
fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    if args.len() != 2 {
        std::process::exit(2);
    }
    if private_access::restrict_access(std::path::Path::new(&args[0]), args[1] == "directory")
        .is_err()
    {
        std::process::exit(1);
    }
}
