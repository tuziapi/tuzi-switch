import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { TuziAccountIcon } from "@/components/icons/TuziAccountIcon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { TuziSidebar, type TuziSidebarProps } from "./TuziSidebar";

/** Account startup keeps the sidebar; workspace account visits keep the top navigation. */
export function TuziNavigation({
  websiteNavigation,
  accountFullWorkspace = false,
  ...props
}: TuziSidebarProps & {
  accountFullWorkspace?: boolean;
  websiteNavigation?: { open: boolean; onOpenChange: (open: boolean) => void };
}) {
  const [open, setOpen] = useState(false);
  if (
    !["creative", "direct", "shop"].includes(props.currentView) &&
    !(props.currentView === "account" && accountFullWorkspace)
  )
    return <TuziSidebar {...props} />;

  if (websiteNavigation)
    return (
      <button
        type="button"
        aria-label="兔子助手导航"
        aria-expanded={websiteNavigation.open}
        aria-controls="website-navigation-panel"
        className="tuzi-creative-navigation mr-3 flex h-8 shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
        onClick={() => websiteNavigation.onOpenChange(!websiteNavigation.open)}
      >
        <TuziAccountIcon size={22} className="tuzi-navigation-icon" />
        <span className="tuzi-navigation-label">兔子助手</span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={websiteNavigation.open ? "rotate-180" : ""}
        />
      </button>
    );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="兔子助手导航"
          className="tuzi-creative-navigation tuzi-top-navigation-arrival mr-3 flex h-8 shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
        >
          <TuziAccountIcon size={22} className="tuzi-navigation-icon" />
          <span className="tuzi-navigation-label">兔子助手</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={open ? "rotate-180" : ""}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="兔子助手导航"
        side="bottom"
        align="start"
        sideOffset={10}
        className="flex h-[min(680px,var(--radix-popover-content-available-height))] w-[260px] flex-col overflow-hidden rounded-xl p-0 shadow-xl"
      >
        <TuziSidebar
          {...props}
          presentation="menu"
          collapsed={false}
          onToggleCollapsed={() => setOpen(false)}
          onNavigate={(view) => {
            setOpen(false);
            props.onNavigate(view);
          }}
          onOpenSettings={() => {
            setOpen(false);
            props.onOpenSettings();
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** A normal layout region: native websites occupy only the adjacent free area. */
export function WebsiteNavigationPanel({
  onClose,
  ...props
}: TuziSidebarProps & {
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);
  const close = () => {
    onClose();
    document
      .querySelector<HTMLButtonElement>(
        '[aria-controls="website-navigation-panel"]',
      )
      ?.focus();
  };
  return (
    <div
      id="website-navigation-panel"
      ref={panel}
      className="tuzi-website-navigation"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <TuziSidebar
        {...props}
        presentation="menu"
        collapsed={false}
        onToggleCollapsed={close}
        onNavigate={(view) => {
          close();
          props.onNavigate(view);
        }}
        onOpenSettings={() => {
          close();
          props.onOpenSettings();
        }}
      />
    </div>
  );
}
