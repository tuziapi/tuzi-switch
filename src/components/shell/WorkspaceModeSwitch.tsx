import { BriefcaseBusiness, Palette } from "lucide-react";
import { useTranslation } from "react-i18next";
import "./workspace-mode-switch.css";

export type WorkspaceMode = "work" | "creative";

export function WorkspaceModeSwitch({
  mode,
  onChange,
}: {
  mode: WorkspaceMode;
  onChange: (mode: WorkspaceMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="workspace-mode-switch no-drag"
      role="group"
      aria-label={t("navigation.workspaceMode", {
        defaultValue: "工作模式与创作模式",
      })}
    >
      {(
        [
          {
            id: "work",
            label: t("navigation.workMode", { defaultValue: "工作" }),
            Icon: BriefcaseBusiness,
          },
          {
            id: "creative",
            label: t("navigation.creativeMode", { defaultValue: "创作" }),
            Icon: Palette,
          },
        ] as const
      ).map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={mode === id}
          title={label}
          onClick={() => {
            if (mode !== id) onChange(id);
          }}
        >
          <Icon size={14} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
