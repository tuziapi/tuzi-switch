// A dedicated test binary keeps the process-wide settings cache and home isolated.
use serde_json::json;
use std::time::Instant;
use tuzi_switch_lib::{Database, Provider};

#[test]
fn startup_preserves_providers_and_endpoints() -> Result<(), Box<dyn std::error::Error>> {
    let home = tempfile::tempdir()?;
    std::env::set_var("CC_SWITCH_TEST_HOME", home.path());
    // Windows also checks HOME for legacy databases when the new file is absent.
    std::env::set_var("HOME", home.path());
    let start = Instant::now();
    let db = Database::init()?;
    println!("new database init: {:?}", start.elapsed());
    assert!(home.path().join(".tuzi-switch/tuzi-switch.db").is_file());

    let id = "synthetic-startup";
    let sources = ["claude", "codex"];
    let mut sizes = vec![];
    for app in sources {
        let before = db.get_all_providers(app)?;
        assert!(before.contains_key("tuzi-route"));
        sizes.push(before.len() + 1);
        let provider = Provider::with_id(id.into(), app.into(), json!({"fixture": app}), None);
        db.save_provider(app, &provider)?;
        db.add_custom_endpoint(app, id, &format!("https://{app}.invalid"))?;
        db.set_current_provider(app, id)?;
    }
    drop(db);

    for _ in 0..3 {
        let start = Instant::now();
        let db = Database::init()?;
        println!("existing database init: {:?}", start.elapsed());
        for (app, size) in sources.into_iter().zip(&sizes) {
            let rows = db.get_all_providers(app)?;
            assert_eq!(rows.len(), *size);
            assert!(rows.contains_key("tuzi-route"));
            assert_eq!(db.get_current_provider(app)?.as_deref(), Some(id));
            let row = &rows[id];
            assert_eq!(row.settings_config, json!({"fixture": app}));
            let endpoints = &row.meta.as_ref().unwrap().custom_endpoints;
            assert_eq!(endpoints.len(), 1);
            assert!(endpoints.contains_key(&format!("https://{app}.invalid")));
        }
    }
    Ok(())
}
