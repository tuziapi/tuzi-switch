use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tuzi_switch_lib::Prompt;
use tuzi_switch_lib::{update_settings, AppSettings, AppState, Database};
use tuzi_switch_lib::{AppType, PromptService};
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
fn template(enabled: bool) -> Prompt {
    Prompt {
        id: "market-template:synthetic".into(),
        name: "Synthetic template alias".into(),
        content: "Template {{input}}".into(),
        description: Some("Synthetic".into()),
        enabled,
        created_at: Some(1),
        updated_at: Some(1),
    }
}
#[test]
fn save_edit_delete_templates_never_touch_existing_rules() {
    let _guard = test_mutex().lock().unwrap();
    reset_test_fs();
    let state = create_test_state().unwrap();
    let path = ensure_test_home().join(".claude/CLAUDE.md");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, "USER_EXISTING_RULES").unwrap();
    PromptService::upsert_prompt(
        &state,
        AppType::Claude,
        "market-template:synthetic",
        template(false),
    )
    .unwrap();
    let mut changed = template(false);
    changed.name = "Renamed alias".into();
    changed.content = "Edited template".into();
    PromptService::upsert_prompt(&state, AppType::Claude, &changed.id.clone(), changed).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "USER_EXISTING_RULES");
    let saved = state.db.get_prompts("claude").unwrap();
    assert_eq!(saved["market-template:synthetic"].name, "Renamed alias");
    assert!(!saved["market-template:synthetic"].enabled);
    PromptService::delete_prompt(&state, AppType::Claude, "market-template:synthetic").unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "USER_EXISTING_RULES");
}
#[test]
fn both_enable_paths_reject_templates_before_any_file_or_db_change() {
    let _guard = test_mutex().lock().unwrap();
    reset_test_fs();
    let state = create_test_state().unwrap();
    let path = ensure_test_home().join(".claude/CLAUDE.md");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, "EXISTING").unwrap();
    assert!(PromptService::upsert_prompt(
        &state,
        AppType::Claude,
        "market-template:synthetic",
        template(true)
    )
    .is_err());
    assert!(
        PromptService::enable_prompt(&state, AppType::Claude, "market-template:synthetic").is_err()
    );
    assert!(state.db.get_prompts("claude").unwrap().is_empty());
    assert_eq!(fs::read_to_string(&path).unwrap(), "EXISTING");
}

#[test]
fn curated_skills_refuse_unmanaged_target_files() {
    use tuzi_switch_lib::{DiscoverableSkill, SkillService};
    let _guard = test_mutex().lock().unwrap();
    reset_test_fs();
    let state = create_test_state().unwrap();
    let target = SkillService::get_app_skills_dir(&AppType::Codex)
        .unwrap()
        .join("pptx");
    fs::create_dir_all(&target).unwrap();
    fs::write(target.join("SKILL.md"), "USER_FILE").unwrap();
    let candidate = DiscoverableSkill {
        key: "pptx:synthetic:skills".into(),
        name: "PPT".into(),
        description: "Synthetic".into(),
        directory: "skills/pptx".into(),
        repo_owner: "synthetic".into(),
        repo_name: "skills".into(),
        repo_branch: "a".repeat(40),
        readme_url: None,
    };
    assert!(
        SkillService::validate_curated_destination(&state.db, &candidate, &AppType::Codex).is_err()
    );
    assert_eq!(
        fs::read_to_string(target.join("SKILL.md")).unwrap(),
        "USER_FILE"
    );
    assert!(state.db.get_all_installed_skills().unwrap().is_empty());
}

#[tokio::test]
#[ignore = "Downloads fixed public skill archives; run explicitly for catalog acceptance"]
async fn curated_catalog_installs_into_isolated_codex_directory() {
    use tuzi_switch_lib::{DiscoverableSkill, SkillService};
    let _guard = test_mutex().lock().unwrap();
    reset_test_fs();
    let state = create_test_state().unwrap();
    let catalog: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../../src/config/marketplace/catalog.json")).unwrap();
    let service = SkillService::new();
    let video_only = std::env::var("TUZI_MARKETPLACE_TEST_VIDEO_ONLY").as_deref() == Ok("1");
    let selected_id = std::env::var("TUZI_MARKETPLACE_TEST_ID").ok();
    let entries: Vec<_> = catalog.iter().filter(|e| e["kind"] == "skill" && (!video_only || e["video"].is_object()) && selected_id.as_ref().is_none_or(|id| e["id"].as_str() == Some(id.as_str()))).collect();
    assert!(!entries.is_empty());
    let expected = entries.len();
    let mut count = 0;
    for entry in entries {
        let spec = &entry["skill"];
        let repo = spec["repo"].as_str().unwrap();
        let (owner, name) = repo.split_once('/').unwrap();
        let directory = spec["directory"].as_str().unwrap();
        let candidate = DiscoverableSkill {
            key: format!(
                "{}:{}:{}",
                directory.rsplit('/').next().unwrap(),
                owner.to_lowercase(),
                name.to_lowercase()
            ),
            name: format!("Synthetic alias {}", count),
            description: "Synthetic catalog acceptance".into(),
            directory: directory.into(),
            repo_owner: owner.into(),
            repo_name: name.into(),
            repo_branch: spec["revision"].as_str().unwrap().into(),
            readme_url: Some(entry["source"].as_str().unwrap().into()),
        };
        let installed = service
            .install(&state.db, &candidate, &AppType::Codex)
            .await
            .unwrap_or_else(|e| panic!("{}: {}", entry["id"], e));
        assert_eq!(
            installed.repo_branch.as_deref(),
            Some(candidate.repo_branch.as_str())
        );
        assert_eq!(installed.name, candidate.name);
        let target = SkillService::get_app_skills_dir(&AppType::Codex)
            .unwrap()
            .join(&installed.directory);
        assert!(target.join("SKILL.md").is_file());
        use sha2::{Digest, Sha256};
        assert_eq!(
            format!(
                "{:x}",
                Sha256::digest(fs::read(target.join("SKILL.md")).unwrap())
            ),
            spec["sha256"].as_str().unwrap()
        );
        assert!(
            state
                .db
                .get_installed_skill(&installed.id)
                .unwrap()
                .unwrap()
                .apps
                .codex
        );
        count += 1;
        eprintln!("CATALOG_INSTALL_OK {}", entry["id"]);
    }
    assert_eq!(count, expected);
}

#[test]
fn personalization_drafts_preserve_live_rules_until_explicit_enable() {
    let _guard = test_mutex().lock().unwrap();
    reset_test_fs();
    let state = create_test_state().unwrap();
    let path = ensure_test_home().join(".claude/CLAUDE.md");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, "UNMANAGED_USER_RULES").unwrap();
    let mut draft = template(false);
    draft.id = "market-rule:synthetic-personal".into();
    draft.content = "SYNTHETIC_PERSONAL_PREFERENCES".into();
    PromptService::upsert_prompt(&state, AppType::Claude, &draft.id, draft.clone()).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "UNMANAGED_USER_RULES");
    draft.content = "EDITED_PERSONAL_PREFERENCES".into();
    PromptService::upsert_prompt(&state, AppType::Claude, &draft.id, draft.clone()).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "UNMANAGED_USER_RULES");
    assert!(!state.db.get_prompts("claude").unwrap()[&draft.id].enabled);
    PromptService::enable_prompt(&state, AppType::Claude, &draft.id).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "EDITED_PERSONAL_PREFERENCES");
    let records = state.db.get_prompts("claude").unwrap();
    assert!(records[&draft.id].enabled);
    assert!(records.values().any(|p| p.content == "UNMANAGED_USER_RULES" && !p.enabled));
    // Explicit disabling still has the same behavior as other active tool rules.
    PromptService::upsert_prompt(&state, AppType::Claude, &draft.id, draft.clone()).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "");
    PromptService::delete_prompt(&state, AppType::Claude, &draft.id).unwrap();
}

#[test]
fn saving_personalization_draft_does_not_create_a_live_rule_file() {
    let _guard = test_mutex().lock().unwrap();
    reset_test_fs();
    let state = create_test_state().unwrap();
    let path = ensure_test_home().join(".claude/CLAUDE.md");
    let mut draft = template(false);
    draft.id = "market-rule:synthetic-new".into();
    PromptService::upsert_prompt(&state, AppType::Claude, &draft.id, draft.clone()).unwrap();
    assert!(!path.exists());
    let codex_path = ensure_test_home().join(".codex/AGENTS.md");
    PromptService::upsert_prompt(&state, AppType::Codex, &draft.id, draft.clone()).unwrap();
    assert!(!codex_path.exists());
    fs::create_dir_all(codex_path.parent().unwrap()).unwrap();
    fs::write(&codex_path, "EXISTING_CODEX_RULES").unwrap();
    draft.content = "CHANGED_DRAFT".into();
    PromptService::upsert_prompt(&state, AppType::Codex, &draft.id, draft.clone()).unwrap();
    assert_eq!(fs::read_to_string(&codex_path).unwrap(), "EXISTING_CODEX_RULES");
}
