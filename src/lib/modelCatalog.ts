import type { FetchedModel } from "@/lib/api/model-fetch";
import { supportsTuziProtocol } from "@/lib/tuziEndpointCompatibility";
import type { TuziProtocol } from "@/lib/tuziToolCompatibility";

export const isKnownNonChatModel = (id: string) =>
  /(?:^|[/_-])(?:image|embedding|embeddings|rerank|reranker|tts|whisper|dall-e|stable-diffusion|flux|sora|veo)(?:$|[/_.-])/i.test(
    id.trim(),
  );

export type ModelProtocol = TuziProtocol;
const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const preview = /(?:^|[-_/])(preview|experimental|exp|alpha|beta)(?:$|[-_\d])/i;

/** Versions are integer tuples, never decimals. Only compare within a family. */
export function modelVersion(id: string) {
  const name = id.toLowerCase().split("/").pop()!;
  let match = name.match(/^(gpt|gemini)-(\d+(?:\.\d+)*)(.*)$/);
  if (match) {
    // Keep the full specification (flash-lite, codex-mini, custom suffixes).
    // Only known release labels/dates are interchangeable within that spec.
    const variant = match[3].replace(
      /-(?:(?:preview|experimental|exp|alpha|beta)(?:-\d{2}-\d{2}|-\d{4}-\d{2}-\d{2}|-\d{8})?|latest|\d{4}-\d{2}-\d{2}|\d{8})$/,
      "",
    );
    return {
      family: `${match[1]}${variant}`,
      version: match[2].split(".").map(Number),
    };
  }
  match = name.match(
    /^claude-(opus|sonnet|haiku)-(\d+)(?:[.-](\d{1,2})(?=-|$))?/,
  );
  if (match)
    return {
      family: `claude-${match[1]}`,
      version: [Number(match[2]), Number(match[3] ?? 0)],
    };
  match = name.match(/^claude-(\d+)(?:[.-](\d{1,2}))?-(opus|sonnet|haiku)/);
  if (match)
    return {
      family: `claude-${match[3]}`,
      version: [Number(match[1]), Number(match[2] ?? 0)],
    };
  return null;
}

export function modelCompatibility(
  model: FetchedModel,
  protocol?: ModelProtocol,
): "supported" | "unknown" | "unsupported" {
  if (isKnownNonChatModel(model.id)) return "unsupported";
  if (!protocol || !model.supportedEndpointTypes?.length) return "unknown";
  return supportsTuziProtocol(
    {
      supported_endpoint_types: model.supportedEndpointTypes,
      endpoints: model.endpoints,
    },
    protocol,
  )
    ? "supported"
    : "unsupported";
}

export function sortModels(
  models: FetchedModel[],
  preferredModel = "",
): FetchedModel[] {
  const unique = new Map<string, FetchedModel>();
  for (const model of models) {
    const id = model.id.trim();
    if (id && !unique.has(id)) unique.set(id, { ...model, id });
  }
  const preferred = modelVersion(preferredModel)?.family;
  return [...unique.values()].sort((a, b) => {
    const av = modelVersion(a.id),
      bv = modelVersion(b.id);
    if (preferred) {
      const priority =
        Number(bv?.family === preferred) - Number(av?.family === preferred);
      if (priority) return priority;
    }
    const ag = av?.family ?? `${a.ownedBy ?? ""}/${a.id.split(/[-\d]/)[0]}`;
    const bg = bv?.family ?? `${b.ownedBy ?? ""}/${b.id.split(/[-\d]/)[0]}`;
    const group = natural.compare(ag, bg);
    if (group) return group;
    if (av && bv && av.family === bv.family) {
      for (let i = 0; i < Math.max(av.version.length, bv.version.length); i++) {
        const diff = (bv.version[i] ?? 0) - (av.version[i] ?? 0);
        if (diff) return diff;
      }
      const stable = Number(preview.test(a.id)) - Number(preview.test(b.id));
      if (stable) return stable;
    }
    // Catalog timestamps are only a tie breaker, not proof of release dates.
    const time = (value?: number) =>
      Number.isFinite(value) && value! > 0 && value! < Date.now() / 1000 + 86400
        ? value!
        : 0;
    return (
      time(b.createdAt) - time(a.createdAt) ||
      (av && bv ? natural.compare(b.id, a.id) : natural.compare(a.id, b.id))
    );
  });
}

export function recommendedModel(
  models: FetchedModel[],
  current: string,
  protocol?: ModelProtocol,
): FetchedModel | undefined {
  const family = modelVersion(current)?.family;
  const compatible = sortModels(models).filter(
    (m) =>
      modelCompatibility(m, protocol) !== "unsupported" && !preview.test(m.id),
  );
  // A newer version in the same family is a recommendation, not a claim about capability.
  if (family)
    return compatible.find((m) => modelVersion(m.id)?.family === family);
  const known = compatible.filter((m) => modelVersion(m.id));
  const families = new Set(known.map((m) => modelVersion(m.id)!.family));
  return families.size === 1 ? known[0] : undefined;
}
