import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { FetchedModel } from "@/lib/api/model-fetch";
import {
  modelCompatibility,
  sortModels,
  type ModelProtocol,
} from "@/lib/modelCatalog";
import { Check, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

export function ModelDropdown({
  models,
  onSelect,
  value = "",
  protocol,
}: {
  models: FetchedModel[];
  onSelect: (id: string) => void;
  value?: string;
  protocol?: ModelProtocol;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const grouped = useMemo(() => {
    const groups = new Map<string, FetchedModel[]>();
    let visible = 0;
    for (const model of sortModels(models, value)) {
      if (
        !`${model.id} ${model.ownedBy ?? ""}`
          .toLowerCase()
          .includes(search.toLowerCase().trim())
      )
        continue;
      if (visible++ >= 150) break;
      const vendor = model.ownedBy || t("providerWorkspace.otherModels");
      const group = groups.get(vendor) ?? [];
      group.push(model);
      groups.set(vendor, group);
    }
    return groups;
  }, [models, search, value, t]);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="shrink-0 gap-1.5 rounded-xl"
          aria-label={t("providerWorkspace.chooseModel")}
        >
          <span className="hidden sm:inline">
            {t("providerWorkspace.chooseModel")}
          </span>
          <ChevronDown className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="z-[200] w-[min(440px,calc(100vw-32px))] overflow-hidden rounded-2xl p-1 shadow-xl"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t("providerWorkspace.searchModels")}
            value={search}
            onValueChange={setSearch}
          />
          <p className="px-3 py-2 text-xs text-muted-foreground">
            {t("providerWorkspace.latestFirst")}
          </p>
          {models.length > 150 && (
            <p className="px-3 pb-2 text-xs text-muted-foreground">
              {t("providerWorkspace.catalogLimit")}
            </p>
          )}
          <CommandList className="max-h-72">
            <CommandEmpty>{t("providerWorkspace.noModels")}</CommandEmpty>
            {[...grouped].map(([vendor, entries]) => (
              <CommandGroup heading={vendor} key={vendor}>
                {entries.map((model) => {
                  const compatibility = modelCompatibility(model, protocol);
                  return (
                    <CommandItem
                      key={model.id}
                      value={model.id}
                      disabled={compatibility === "unsupported"}
                      className="rounded-xl px-3 py-2.5"
                      onSelect={() => {
                        onSelect(model.id);
                        setOpen(false);
                      }}
                    >
                      <span className="min-w-0 flex-1 break-all">
                        {model.id}
                      </span>
                      {model.id === value ? (
                        <Check
                          aria-label={t("providerWorkspace.currentModel")}
                        />
                      ) : (
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {t(
                            `providerWorkspace.compatibility.${compatibility}`,
                          )}
                        </span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
