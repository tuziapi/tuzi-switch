use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tuzi_switch_lib::AppType;
use tuzi_switch_lib::{update_settings, AppSettings, AppState, Database};
fn test_mutex() -> &'static Mutex<()> {
    static LOCK: Mutex<()> = Mutex::new(());
    &LOCK
}
fn ensure_test_home() -> &'static Path {
    static TEST_HOME: OnceLock<PathBuf> = OnceLock::new();
    TEST_HOME
        .get_or_init(|| {
            let path = std::env::temp_dir()
                .join(format!("tuzi-marketplace-native-{}", std::process::id()));
            fs::create_dir_all(&path).unwrap();
            std::env::set_var("CC_SWITCH_TEST_HOME", &path);
            path
        })
        .as_path()
}
fn reset_test_fs() {
    let home = ensure_test_home();
    for sub in [".claude", ".codex", ".tuzi-switch", ".config", ".agents"] {
        let path = home.join(sub);
        if path.exists() {
            fs::remove_dir_all(path).unwrap();
        }
    }
    update_settings(AppSettings::default()).unwrap();
    assert!(tuzi_switch_lib::SkillService::get_ssot_dir()
        .unwrap()
        .starts_with(home));
    assert!(
        tuzi_switch_lib::SkillService::get_app_skills_dir(&AppType::Codex)
            .unwrap()
            .starts_with(home)
    );
}
fn create_test_state() -> Result<AppState, Box<dyn std::error::Error>> {
    Ok(AppState::new(Arc::new(Database::init()?)))
}

#[tokio::test]
#[ignore = "downloads a public pinned Skill archive"]
async fn failed_curated_install_can_retry_after_target_is_repaired() {
    use tuzi_switch_lib::{DiscoverableSkill, SkillService};
    let _guard = test_mutex().lock().unwrap();
    reset_test_fs();
    let state = create_test_state().unwrap();
    let catalog: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../../src/config/marketplace/catalog.json")).unwrap();
    let entry = catalog
        .iter()
        .find(|e| e["skill"]["directory"] == "skills/pptx")
        .unwrap();
    let spec = &entry["skill"];
    let (owner, repo) = spec["repo"].as_str().unwrap().split_once('/').unwrap();
    let candidate = DiscoverableSkill {
        key: "pptx:synthetic-recovery-probe".into(),
        name: "Synthetic failure recovery".into(),
        description: "Isolated failure recovery probe".into(),
        directory: "skills/pptx".into(),
        repo_owner: owner.into(),
        repo_name: repo.into(),
        repo_branch: spec["revision"].as_str().unwrap().into(),
        readme_url: None,
    };
    let blocker = ensure_test_home().join(".codex");
    fs::write(&blocker, "SYNTHETIC_DIRECTORY_BLOCKER").unwrap();
    let service = SkillService::new();
    let first = service
        .install(&state.db, &candidate, &AppType::Codex)
        .await;
    assert!(first.is_err(), "blocked target must fail");
    eprintln!("FIRST_ERROR={}", first.unwrap_err());
    assert!(state.db.get_all_installed_skills().unwrap().is_empty());
    assert!(!SkillService::get_ssot_dir().unwrap().join("pptx").exists());
    assert_eq!(
        fs::read_to_string(&blocker).unwrap(),
        "SYNTHETIC_DIRECTORY_BLOCKER"
    );
    fs::remove_file(blocker).unwrap();
    let retry = service
        .install(&state.db, &candidate, &AppType::Codex)
        .await;
    assert!(
        retry.is_ok(),
        "retry after fixing target failed: {:?}",
        retry.err()
    );
    let mut existing = retry.unwrap();
    existing.name = "Preserved user alias".into();
    state.db.save_skill(&existing).unwrap();
    let gemini_blocker = ensure_test_home().join(".gemini");
    fs::write(&gemini_blocker, "SYNTHETIC_SECOND_TARGET_BLOCKER").unwrap();
    assert!(service
        .install(&state.db, &candidate, &AppType::Gemini)
        .await
        .is_err());
    let saved = state.db.get_all_installed_skills().unwrap();
    assert_eq!(saved[&existing.id].name, existing.name);
    assert!(!saved[&existing.id].apps.gemini);
    assert!(SkillService::get_ssot_dir()
        .unwrap()
        .join("pptx/SKILL.md")
        .is_file());
    fs::remove_file(gemini_blocker).unwrap();
    let enabled = service
        .install(&state.db, &candidate, &AppType::Gemini)
        .await
        .unwrap();
    assert_eq!(enabled.name, existing.name);
    assert_eq!(enabled.repo_branch, existing.repo_branch);
    assert!(enabled.apps.codex && enabled.apps.gemini);
}
