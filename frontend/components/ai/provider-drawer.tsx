"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, KeyRound, Loader2, Pencil, Plus, RefreshCw, Search, Star, Trash2, Zap } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import * as React from "react";
import { BreakerBadge, Switch } from "@/components/ai/common";
import { VendorAvatar } from "@/components/ai/provider-wizard";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/fields";
import { Input } from "@/components/ui/input";
import { AI_KEY, aiDelete, aiPatch, aiPost, useAi, useAiMutation } from "@/lib/ai-api";
import type { AiKey, AiModel, AiProvider } from "@/lib/ai-types";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Turn the router's technical failure ("ALL_STEPS_FAILED: X/model: error:auth") into one plain sentence. */
export function friendlyTestError(raw: string | null, t: (key: never) => string): string {
  const code = raw?.match(/error:([a-z_]+)/)?.[1];
  if (code && ["auth", "rate_limit", "timeout", "network", "server_error"].includes(code)) return t(`dr.err.${code}` as never);
  if (raw && /load or add a model|disabled/i.test(raw)) return raw;
  return raw ?? t("dr.err.unknown" as never);
}

export type ProviderState = "ready" | "needs_key" | "no_models" | "disabled" | "failing";

const KEYLESS = new Set(["ollama", "vllm"]);

/** One plain-language state per provider, so the list never makes the admin work out what is missing. */
export function providerState(p: AiProvider): ProviderState {
  const needsKey = p.kind !== "mock" && p.key_count === 0 && !(p.kind === "openai_compatible" && (!p.vendor || KEYLESS.has(p.vendor)));
  if (needsKey) return "needs_key";
  if (p.model_count === 0) return "no_models";
  if (p.status !== "enabled") return "disabled";
  if (p.last_error) return "failing";
  return "ready";
}

export function StateBadge({ state }: { state: ProviderState }) {
  const t = useTranslations("ai");
  const tone = { ready: "success", needs_key: "warning", no_models: "warning", disabled: "neutral", failing: "danger" } as const;
  const Icon = state === "ready" ? Check : state === "failing" ? CircleAlert : null;
  return (
    <Badge tone={tone[state]} className="gap-1">
      {Icon && <Icon className="size-3" aria-hidden="true" />}
      {t(`dr.state.${state}` as never)}
    </Badge>
  );
}

interface TestResult {
  ok: boolean;
  latency_ms: number;
  model: string | null;
  error: string | null;
}

/** Test the connection with the provider's default model (or a chosen one). Works before the provider is enabled. */
export function useProviderTest(onDone?: (r: TestResult) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, modelId }: { id: string; modelId?: string }) => aiPost<TestResult>(`/providers/${id}/test`, modelId ? { model_id: modelId } : {}),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: [AI_KEY] });
      onDone?.(r);
    },
  });
}

function KeysSection({ provider }: { provider: AiProvider }) {
  const t = useTranslations("ai");
  const g = useTranslations("ai");
  const keys = useAi<AiKey[]>(`/keys?provider_id=${provider.id}`);
  const [adding, setAdding] = React.useState(false);
  const [label, setLabel] = React.useState("Primary");
  const [secret, setSecret] = React.useState("");
  const [rotating, setRotating] = React.useState<string | null>(null);
  const [rotateTo, setRotateTo] = React.useState("");
  const done = () => {
    setAdding(false);
    setSecret("");
    setRotating(null);
    setRotateTo("");
  };
  const add = useAiMutation(() => aiPost("/keys", { provider_id: provider.id, label: label.trim() || "Primary", api_key: secret.trim() }), {
    success: t("dr.keyAdded"),
    onSuccess: done,
  });
  const rotate = useAiMutation((id: string) => aiPost(`/keys/${id}/rotate`, { api_key: rotateTo.trim() }), { success: t("dr.keyRotated"), onSuccess: done });
  const toggle = useAiMutation((k: AiKey) => aiPatch(`/keys/${k.id}`, { status: k.status === "active" ? "disabled" : "active" }));
  const del = useAiMutation((k: AiKey) => aiDelete(`/keys/${k.id}`), { success: g("g.deleted") });
  const list = keys.data ?? [];

  return (
    <section aria-labelledby="dr-keys" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 id="dr-keys" className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="size-4 text-muted" aria-hidden="true" />
          {t("dr.keys")}
        </h3>
        {!adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" aria-hidden="true" />
            {t("dr.addKey")}
          </Button>
        )}
      </div>
      {list.length === 0 && !adding && <p className="rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted">{t("dr.noKeys")}</p>}
      <ul className="space-y-2">
        {list.map((k) => (
          <li key={k.id} className="rounded-lg border border-border px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{k.label}</span>
              <span className="font-mono text-xs text-muted">••••{k.key_last4}</span>
              <Badge tone={k.status === "active" ? "success" : k.status === "failed" ? "danger" : "neutral"}>{t(`dr.keyStatus.${k.status}` as never)}</Badge>
              <span className="ml-auto flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" onClick={() => (setRotating(rotating === k.id ? null : k.id), setRotateTo(""))}>
                  {t("dr.rotate")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => toggle.mutate(k)}>
                  {k.status === "active" ? t("dr.disable") : t("dr.enable")}
                </Button>
                <Button size="sm" variant="ghost" className="text-danger" aria-label={`${g("g.delete")} ${k.label}`} onClick={() => del.mutate(k)}>
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              {k.last_used_at ? t("dr.lastUsed", { when: formatDateTime(k.last_used_at) }) : t("dr.neverUsed")}
              {k.last_error ? ` · ${k.last_error}` : ""}
            </p>
            {rotating === k.id && (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (rotateTo.trim().length >= 8) rotate.mutate(k.id);
                }}
              >
                <Input aria-label={t("dr.newKey")} type="password" autoComplete="off" placeholder={t("dr.newKey")} value={rotateTo} onChange={(e) => setRotateTo(e.target.value)} data-autofocus />
                <Button type="submit" size="sm" disabled={rotateTo.trim().length < 8 || rotate.isPending}>
                  {t("dr.save")}
                </Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {adding && (
        <form
          className="space-y-3 rounded-lg border border-border bg-background p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (secret.trim().length >= 8) add.mutate(undefined);
          }}
        >
          <Field label={t("dr.keyLabel")} htmlFor="dr-key-label">
            <Input id="dr-key-label" value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <Field label={t("dr.keyValue")} htmlFor="dr-key-val" hint={t("dr.keyHint")}>
            <Input id="dr-key-val" type="password" autoComplete="off" spellCheck={false} value={secret} onChange={(e) => setSecret(e.target.value)} data-autofocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={done}>
              {g("g.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={secret.trim().length < 8 || add.isPending}>
              {t("dr.saveKey")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function ModelRow({ m, isDefault, onMakeDefault }: { m: AiModel; isDefault: boolean; onMakeDefault: () => void }) {
  const t = useTranslations("ai");
  const [open, setOpen] = React.useState(false);
  const [price, setPrice] = React.useState({ i: String(m.input_price ?? 0), o: String(m.output_price ?? 0) });
  const toggle = useAiMutation(() => aiPatch(`/models/${m.id}`, { status: m.status === "active" ? "disabled" : "active" }));
  const save = useAiMutation(() => aiPatch(`/models/${m.id}`, { input_price: Number(price.i) || 0, output_price: Number(price.o) || 0 }), {
    success: t("dr.priceSaved"),
    onSuccess: () => setOpen(false),
  });
  const active = m.status !== "disabled";
  return (
    <li className={cn("rounded-lg border px-3 py-2.5", isDefault ? "border-accent bg-accent-soft/40" : "border-border", !active && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-all font-mono text-xs font-medium">{m.model_name}</span>
        {isDefault && (
          <Badge tone="accent" className="gap-1">
            <Star className="size-3" aria-hidden="true" />
            {t("dr.default")}
          </Badge>
        )}
        <span className="ml-auto flex items-center gap-1">
          {!isDefault && active && (
            <Button size="sm" variant="ghost" onClick={onMakeDefault}>
              {t("dr.makeDefault")}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {t("dr.pricing")}
          </Button>
          <Switch checked={active} label={t("dr.modelActive", { name: m.model_name })} onChange={() => toggle.mutate(undefined)} disabled={isDefault && active} />
        </span>
      </div>
      {open && (
        <form
          className="mt-2 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined);
          }}
        >
          <Field label={t("dr.inputPrice")} htmlFor={`pi-${m.id}`} className="w-32">
            <Input id={`pi-${m.id}`} type="number" min={0} step="any" value={price.i} onChange={(e) => setPrice({ ...price, i: e.target.value })} />
          </Field>
          <Field label={t("dr.outputPrice")} htmlFor={`po-${m.id}`} className="w-32">
            <Input id={`po-${m.id}`} type="number" min={0} step="any" value={price.o} onChange={(e) => setPrice({ ...price, o: e.target.value })} />
          </Field>
          <Button type="submit" size="sm" disabled={save.isPending}>
            {t("dr.save")}
          </Button>
          <p className="basis-full text-xs text-muted">{t("dr.pricingHint")}</p>
        </form>
      )}
    </li>
  );
}

export function ProviderDrawer({
  provider,
  onClose,
  onEdit,
  onSimulate,
  onDelete,
}: {
  provider: AiProvider | null;
  onClose: () => void;
  onEdit: (p: AiProvider) => void;
  onSimulate: (p: AiProvider) => void;
  onDelete: (p: AiProvider) => void;
}) {
  const t = useTranslations("ai");
  const g = useTranslations("ai");
  const models = useAi<AiModel[]>(provider ? `/models?provider_id=${provider.id}` : null);
  const [query, setQuery] = React.useState("");
  const [manual, setManual] = React.useState("");
  const [result, setResult] = React.useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    setQuery("");
    setManual("");
    setResult(null);
  }, [provider?.id]);

  const test = useProviderTest((r) =>
    setResult(r.ok ? { ok: true, text: t("dr.testOk", { ms: r.latency_ms, model: r.model ?? "" }) } : { ok: false, text: t("dr.testFail", { error: friendlyTestError(r.error, t as never) }) }),
  );
  const setDefault = useAiMutation((modelId: string) => aiPatch(`/providers/${provider!.id}`, { default_model_id: modelId }), { success: t("dr.defaultSet") });
  const toggle = useAiMutation(() => aiPatch(`/providers/${provider!.id}`, { status: provider!.status === "enabled" ? "disabled" : "enabled" }));
  const reload = useAiMutation(() => aiPost<{ added: string[] }>(`/providers/${provider!.id}/load-models`), {
    success: (r) => t("dr.reloaded", { n: r.added.length }),
  });
  const addManual = useAiMutation(
    () => aiPost("/models", { provider_id: provider!.id, model_name: manual.trim(), capabilities: ["chat", "json", "multilingual"] }),
    { success: t("dr.modelAdded"), onSuccess: () => setManual("") },
  );

  const list = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return (models.data ?? []).filter((m) => !q || m.model_name.toLowerCase().includes(q));
  }, [models.data, query]);
  const active = (models.data ?? []).filter((m) => m.status !== "disabled");

  if (!provider) return <Dialog open={false} onClose={onClose} title="" drawer>{null}</Dialog>;
  const state = providerState(provider);

  return (
    <Dialog open onClose={onClose} drawer title={provider.name} description={t("dr.subtitle")}>
      <div className="space-y-7">
        <Card className="space-y-4">
          <div className="flex items-center gap-3">
            <VendorAvatar label={provider.name} slug={provider.vendor} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <StateBadge state={state} />
                <BreakerBadge state={provider.breaker} />
              </div>
              <p className="mt-1 truncate text-xs text-muted">
                {provider.last_checked_at ? t("dr.lastChecked", { when: formatDateTime(provider.last_checked_at) }) : t("dr.neverChecked")}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Switch checked={provider.status === "enabled"} label={g("pr.toggle", { name: provider.name })} onChange={() => toggle.mutate(undefined)} />
              <span className="text-xs text-muted">{provider.status === "enabled" ? g("g.enabled") : g("g.disabled")}</span>
            </div>
          </div>

          <div className="space-y-2">
            <Button
              className="w-full"
              onClick={() => {
                setResult(null);
                test.mutate({ id: provider.id });
              }}
              disabled={test.isPending || provider.model_count === 0}
            >
              {test.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Zap className="size-4" aria-hidden="true" />}
              {test.isPending ? t("dr.testing") : t("dr.test")}
            </Button>
            <p className="text-xs text-muted">
              {provider.default_model_name ? t("dr.testUses", { model: provider.default_model_name }) : t("dr.testNeedsModel")}
            </p>
            {result && (
              <p role="status" className={cn("rounded-md px-3 py-2 text-sm", result.ok ? "bg-accent-soft text-success" : "bg-danger/10 text-danger")}>
                {result.text}
              </p>
            )}
          </div>
        </Card>

        <section aria-labelledby="dr-default" className="space-y-2">
          <h3 id="dr-default" className="flex items-center gap-2 text-sm font-semibold">
            <Star className="size-4 text-muted" aria-hidden="true" />
            {t("dr.defaultModel")}
          </h3>
          <Select
            aria-label={t("dr.defaultModel")}
            value={provider.default_model_id ?? ""}
            onChange={(e) => e.target.value && setDefault.mutate(e.target.value)}
            disabled={active.length === 0}
          >
            {!provider.default_model_id && <option value="">{t("dr.noDefault")}</option>}
            {active.map((m) => (
              <option key={m.id} value={m.id}>
                {m.model_name}
              </option>
            ))}
          </Select>
          <p className="text-xs text-muted">{t("dr.defaultHint")}</p>
        </section>

        <KeysSection provider={provider} />

        <section aria-labelledby="dr-models" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="dr-models" className="text-sm font-semibold">
              {t("dr.models")} <span className="font-normal text-muted">({models.data?.length ?? 0})</span>
            </h3>
            <Button size="sm" variant="outline" onClick={() => reload.mutate(undefined)} disabled={reload.isPending}>
              {reload.isPending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-3.5" aria-hidden="true" />}
              {t("dr.reload")}
            </Button>
          </div>
          {(models.data?.length ?? 0) > 6 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <Input aria-label={t("dr.searchModels")} placeholder={t("dr.searchModels")} value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
            </div>
          )}
          {models.data?.length === 0 && <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-sm text-muted">{t("dr.noModels")}</p>}
          <ul className="max-h-[22rem] space-y-2 overflow-y-auto pr-1">
            {list.map((m) => (
              <ModelRow key={m.id} m={m} isDefault={m.id === provider.default_model_id} onMakeDefault={() => setDefault.mutate(m.id)} />
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (manual.trim()) addManual.mutate(undefined);
            }}
          >
            <Input aria-label={t("dr.addModel")} placeholder={t("dr.addModel")} value={manual} onChange={(e) => setManual(e.target.value)} />
            <Button type="submit" variant="outline" disabled={!manual.trim() || addManual.isPending}>
              <Plus className="size-4" aria-hidden="true" />
              {t("dr.add")}
            </Button>
          </form>
          <Link href={`/admin/ai/models`} className="inline-block text-xs text-accent hover:underline">
            {t("dr.advancedModels")}
          </Link>
        </section>

        <section aria-labelledby="dr-more" className="space-y-2 border-t border-border pt-5">
          <h3 id="dr-more" className="text-sm font-semibold">
            {t("dr.more")}
          </h3>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => onEdit(provider)}>
              <Pencil className="size-3.5" aria-hidden="true" />
              {t("dr.settings")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => onSimulate(provider)}>
              {g("pr.simulate")}
            </Button>
            <Button size="sm" variant="ghost" className="text-danger" onClick={() => onDelete(provider)}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              {g("g.delete")}
            </Button>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
