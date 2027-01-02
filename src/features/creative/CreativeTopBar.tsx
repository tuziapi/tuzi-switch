import type { ReactNode } from "react";
import {
  ContactRound,
  LayoutGrid,
  MousePointer2,
  Package,
  Rabbit,
  Settings2,
} from "lucide-react";
import type { CreativePage } from "@tuzi/creative-workspace";
import { ModeToggle } from "@/components/mode-toggle";
import { DRAG_REGION_ATTR, DRAG_REGION_STYLE } from "@/lib/platform";
import { cn } from "@/lib/utils";
import "./creative-top-bar.css";

const pages = [
  { id: "projects", label: "我的项目", icon: LayoutGrid },
  { id: "ecommerce", label: "电商创作", icon: Package },
  { id: "canvas", label: "自由画布", icon: MousePointer2 },
  { id: "id-photo", label: "证件照", icon: ContactRound },
] as const;

export function CreativeNavigation({
  page,
  onPageChange,
  onOpenSettings,
}: {
  page: CreativePage;
  onPageChange: (page: CreativePage) => void;
  onOpenSettings: () => void;
}) {
  return (
    <aside className="creative-studio-sidebar">
      <span className="creative-studio-sidebar__label">创作空间</span>
      <nav aria-label="创作导航">
        {pages.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={
              id === "id-photo"
                ? "creative-studio-sidebar__secondary"
                : undefined
            }
            onClick={() => onPageChange(id)}
            aria-current={page === id ? "page" : undefined}
            aria-label={label}
            title={label}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <button
        type="button"
        className="creative-studio-sidebar__settings"
        onClick={onOpenSettings}
        aria-label="创作配置"
        title="创作配置"
      >
        <Settings2 size={17} aria-hidden="true" />
        <span>创作配置</span>
      </button>
    </aside>
  );
}

export function CreativeTopBar({
  navigation,
  modeSwitch,
  reserveMacControls = false,
  reserveWindowControls = false,
}: {
  navigation?: ReactNode;
  modeSwitch?: ReactNode;
  reserveMacControls?: boolean;
  reserveWindowControls?: boolean;
}) {
  return (
    <header
      className={cn(
        "creative-top-bar",
        reserveMacControls && "creative-top-bar--mac",
        reserveWindowControls && "creative-top-bar--window-controls",
      )}
      aria-label="创作工具栏"
      {...DRAG_REGION_ATTR}
      style={DRAG_REGION_STYLE}
    >
      <div className="creative-top-bar__identity no-drag">
        <div className="creative-top-bar__brand">
          {navigation || (
            <span className="creative-top-bar__fallback-brand">
              <Rabbit size={22} />
              兔子助手
            </span>
          )}
        </div>
        {modeSwitch}
      </div>
      <div
        className="creative-top-bar__drag"
        aria-hidden="true"
        {...DRAG_REGION_ATTR}
        style={DRAG_REGION_STYLE}
      />
      <div className="creative-top-bar__actions no-drag">
        <div id="creative-chat-entry" />
        <ModeToggle />
      </div>
    </header>
  );
}
