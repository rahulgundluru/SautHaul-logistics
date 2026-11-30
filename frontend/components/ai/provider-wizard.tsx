"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ExternalLink, Eye, EyeOff, Loader2, Search, ShieldCheck, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { QueryState, Switch } from "@/components/ai/common";
import { friendlyTestError } from "@/components/ai/provider-drawer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError } from "@/components/ui/fields";
import { Input } from "@/components/ui/input";
import { AI_KEY, aiPost, useAi } from "@/lib/ai-api";
import type { AiProvider, ProviderPreset, ProviderSetupResult } from "@/lib/ai-types";
import { errorMessage } from "@/lib/use-api";
import { cn } from "@/lib/utils";

const AVATAR_COLOURS = [
  "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
];

/** Round initials badge in a stable colour per vendor: no remote logos to load, works offline and in dark mode. */
export function VendorAvatar({ label, slug, className }: { label: string; slug: string | null; className?: string }) {
  let h = 0;
  for (const c of slug ?? label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const initials = label
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-semibold", AVATAR_COLOURS[h % AVATAR_COLOURS.length], className)}
    >
      {initials || "AI"}
    </span>
  );
}

type Step = "choose" | "connect" | "done";

interface Form {
  name: string;
  api_key: string;
  base_url: string;
  allow_pii: boolean;
  rate_limit_rpm: string;
  enable: boolean;
}

function Stepper({ step }: { step: Step }) {
  const t = useTranslations("ai");
  const steps: Step[] = ["choose", "connect", "done"];
  const idx = steps.indexOf(step);
  const labels = [t("pw.step1"), t("pw.step2"), t("pw.step3")];
  return (
    <ol className="mb-5 flex items-center gap-2 text-xs" aria-label={t("pw.steps")}>
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i === idx ? "step" : undefined}>
          <span
            className={cn(
              "inline-flex size-6 items-center justify-center rounded-full border font-medium",
              i < idx && "border-accent bg-accent text-accent-foreground",
              i === idx && "border-accent text-accent",
              i > idx && "border-border text-muted",
            )}
          >
            {i < idx ? <Check className="size-3.5" aria-hidden="true" /> : i + 1}
          </span>
          <span className={cn("font-medium", i === idx ? "text-foreground" : "text-muted")}>{labels[i]}</span>
          {i < steps.length - 1 && <span className="mx-1 h-px w-8 bg-border" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

export function ProviderWizard({
  open,
  onClose,
  existing,
  onManage,
}: {
  open: boolean;
  onClose: () => void;
  existing: AiProvider[];
  onManage: (providerId: string) => void;
}) {
  const t = useTranslations("ai");
  const qc = useQueryClient();
  const catalog = useAi<ProviderPreset[]>(open ? "/provider-catalog" : null);
  const [step, setStep] = React.useState<Step>("choose");
  const [preset, setPreset] = React.useState<ProviderPreset | null>(null);
  const [query, setQuery] = React.useState("");
  const [form, setForm] = React.useState<Form>({ name: "", api_key: "", base_url: "", allow_pii: false, rate_limit_rpm: "", enable: true });
  const [showKey, setShowKey] = React.useState(false);
  const [advanced, setAdvanced] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ProviderSetupResult | null>(null);
  const [probe, setProbe] = React.useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    if (open) {
      setStep("choose");
      setPreset(null);
      setQuery("");
      setError(null);
      setResult(null);
      setProbe(null);
      setShowKey(false);
      setAdvanced(false);
    }
  }, [open]);

  const added = React.useMemo(() => new Set(existing.map((p) => p.vendor).filter(Boolean) as string[]), [existing]);
  const names = React.useMemo(() => new Set(existing.map((p) => p.name.trim().toLowerCase())), [existing]);

  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog.data ?? [])
      .filter((p) => !q || `${p.label} ${p.description} ${p.tags.join(" ")}`.toLowerCase().includes(q))
      .sort((a, b) => Number(b.tags.includes("popular")) - Number(a.tags.includes("popular")));
  }, [catalog.data, query]);

  const choose = (p: ProviderPreset) => {
    setPreset(p);
    setForm({ name: p.label, api_key: "", base_url: p.base_url ?? "", allow_pii: false, rate_limit_rpm: "", enable: true });
    setAdvanced(false);
    setError(null);
    setStep("connect");
  };

  const nameTaken = names.has(form.name.trim().toLowerCase());
  const urlBad = !!form.base_url && !/^https?:\/\/\S+$/i.test(form.base_url.trim());
  const keyMissing = !!preset?.needs_key && form.api_key.trim().length < 8;
  const urlMissing = !!preset?.base_url_required && !form.base_url.trim();
  const rpmBad = form.rate_limit_rpm !== "" && !(Number(form.rate_limit_rpm) > 0);
  const invalid = form.name.trim().length < 2 || nameTaken || urlBad || keyMissing || urlMissing || rpmBad;

  const setup = useMutation({
    mutationFn: () =>
      aiPost<ProviderSetupResult>("/providers/setup", {
        vendor: preset!.slug,
        name: form.name.trim(),
        base_url: form.base_url.trim() || null,
        api_key: form.api_key.trim() || null,
        allow_pii: form.allow_pii,
        rate_limit_rpm: form.rate_limit_rpm ? Number(form.rate_limit_rpm) : null,
        enable: form.enable,
      }),
    onSuccess: (r) => {
      setResult(r);
      setForm((f) => ({ ...f, api_key: "" })); // never keep the secret in the browser after it is saved
      setStep("done");
      qc.invalidateQueries({ queryKey: [AI_KEY] });
      if (r.models_added.length > 0) test.mutate(r.provider.id); // prove the connection straight away with the default model
    },
    onError: (e) => setError(errorMessage(e, t("pw.failed"))),
  });

  const test = useMutation({
    mutationFn: (id: string) => aiPost<{ ok: boolean; latency_ms: number; model: string | null; error: string | null }>(`/providers/${id}/test`),
    onSuccess: (r) => {
      setProbe(r.ok ? { ok: true, text: t("pw.testOk", { ms: r.latency_ms, model: r.model ?? "" }) } : { ok: false, text: t("pw.testFail", { error: friendlyTestError(r.error, t as never) }) });
      qc.invalidateQueries({ queryKey: [AI_KEY] });
    },
    onError: (e) => setProbe({ ok: false, text: errorMessage(e, t("pw.failed")) }),
  });

  const title = step === "choose" ? t("pw.title") : step === "connect" ? t("pw.connectTitle", { name: preset?.label ?? "" }) : t("pw.doneTitle", { name: result?.provider.name ?? "" });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={title}
      description={step === "choose" ? t("pw.chooseHint") : undefined}
      footer={
        step === "connect" ? (
          <>
            <Button variant="outline" onClick={() => setStep("choose")} disabled={setup.isPending}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("pw.back")}
            </Button>
            <Button
              onClick={() => {
                setError(null);
                setup.mutate();
              }}
              disabled={invalid || setup.isPending}
            >
              {setup.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  {t("pw.connecting")}
                </>
              ) : (
                t("pw.connect")
              )}
            </Button>
          </>
        ) : step === "done" ? (
          <>
            <Button
              variant="outline"
              onClick={() => {
                setStep("choose");
                setResult(null);
                setProbe(null);
              }}
            >
              {t("pw.addAnother")}
            </Button>
            <Button variant="outline" onClick={() => result && onManage(result.provider.id)}>
              {t("pw.manage")}
            </Button>
            <Button onClick={onClose}>{t("pw.finish")}</Button>
          </>
        ) : undefined
      }
    >
      <Stepper step={step} />

      {step === "choose" && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Input aria-label={t("pw.search")} placeholder={t("pw.search")} value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" data-autofocus />
          </div>
          <QueryState isLoading={catalog.isLoading} error={catalog.error} empty={false} onRetry={() => catalog.refetch()}>
            {shown.length === 0 ? (
              <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted">{t("pw.none")}</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((p) => (
                  <li key={p.slug}>
                    <button
                      type="button"
                      onClick={() => choose(p)}
                      className="group flex h-full w-full flex-col gap-3 rounded-xl border border-border bg-surface p-4 text-left transition hover:border-accent hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <div className="flex items-start gap-3">
                        <VendorAvatar label={p.label} slug={p.slug} />
                        <div className="min-w-0">
                          <p className="font-medium leading-tight">{p.label}</p>
                          <p className="mt-1 line-clamp-2 text-xs text-muted">{p.description}</p>
                        </div>
                      </div>
                      <div className="mt-auto flex flex-wrap items-center gap-1.5">
                        {added.has(p.slug) && (
                          <Badge tone="success" className="gap-1">
                            <Check className="size-3" aria-hidden="true" />
                            {t("pw.added")}
                          </Badge>
                        )}
                        {p.tags.slice(0, 3).map((tag) => (
                          <Badge key={tag}>{tag}</Badge>
                        ))}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </QueryState>
        </div>
      )}

      {step === "connect" && preset && (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalid && !setup.isPending) {
              setError(null);
              setup.mutate();
            }
          }}
        >
          <div className="flex items-center gap-3 rounded-xl border border-border bg-background p-3">
            <VendorAvatar label={preset.label} slug={preset.slug} />
            <div className="min-w-0">
              <p className="font-medium">{preset.label}</p>
              <p className="text-xs text-muted">{preset.description}</p>
            </div>
          </div>
          <FormError message={error} />

          <Field label={t("pw.name")} htmlFor="pw-name" hint={t("pw.nameHint")} error={nameTaken ? t("pw.nameTaken") : undefined}>
            <Input id="pw-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={nameTaken} />
          </Field>

          {preset.needs_key ? (
            <Field label={t("pw.apiKey")} htmlFor="pw-key" hint={t("pw.apiKeyHint")}>
              <div className="flex gap-2">
                <Input
                  id="pw-key"
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={preset.key_hint}
                  value={form.api_key}
                  onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                  data-autofocus
                />
                <Button variant="outline" size="icon" aria-label={showKey ? t("pw.hide") : t("pw.show")} onClick={() => setShowKey((v) => !v)}>
                  {showKey ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                </Button>
              </div>
              {preset.docs_url && (
                <a href={preset.docs_url} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs text-accent hover:underline">
                  {t("pw.getKey")}
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              )}
            </Field>
          ) : (
            <p className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm text-muted">
              <ShieldCheck className="size-4" aria-hidden="true" />
              {t("pw.noKeyNeeded")}
            </p>
          )}

          {preset.base_url_required && (
            <Field
              label={t("pw.baseUrl")}
              htmlFor="pw-url"
              hint={t("pw.baseUrlNeeded", { example: preset.base_url ?? "https://api.example.com/v1" })}
              error={urlBad ? t("pw.urlBad") : undefined}
            >
              <Input id="pw-url" inputMode="url" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} />
            </Field>
          )}

          <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
            <div>
              <label htmlFor="pw-enable" className="text-sm font-medium">
                {t("pw.enableNow")}
              </label>
              <p className="text-xs text-muted">{t("pw.enableNowHint")}</p>
            </div>
            <Switch id="pw-enable" checked={form.enable} onChange={(v) => setForm({ ...form, enable: v })} label={t("pw.enableNow")} />
          </div>

          <div>
            <button type="button" className="text-sm font-medium text-accent hover:underline" aria-expanded={advanced} onClick={() => setAdvanced((v) => !v)}>
              {t("pw.advanced")}
            </button>
            {advanced && (
              <div className="mt-3 space-y-4">
                {!preset.base_url_required && (
                  <Field label={t("pw.baseUrl")} htmlFor="pw-url2" hint={t("pw.baseUrlOptional")} error={urlBad ? t("pw.urlBad") : undefined}>
                    <Input id="pw-url2" inputMode="url" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} />
                  </Field>
                )}
                <Field label={t("pw.rpm")} htmlFor="pw-rpm" hint={t("pw.rpmHint")} error={rpmBad ? t("pw.rpmBad") : undefined}>
                  <Input id="pw-rpm" type="number" min={1} value={form.rate_limit_rpm} onChange={(e) => setForm({ ...form, rate_limit_rpm: e.target.value })} />
                </Field>
                <div className="rounded-md border border-amber-400/60 bg-amber-50 p-3 dark:bg-amber-950/30">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="pw-pii" className="text-sm font-medium">
                      {t("pw.allowPii")}
                    </label>
                    <Switch id="pw-pii" checked={form.allow_pii} onChange={(v) => setForm({ ...form, allow_pii: v })} label={t("pw.allowPii")} />
                  </div>
                  <p className="mt-2 text-xs text-muted">{t("pw.allowPiiWarn")}</p>
                </div>
              </div>
            )}
          </div>
          <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
        </form>
      )}

      {step === "done" && result && (
        <div className="space-y-5" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success" className="gap-1">
              <Check className="size-3" aria-hidden="true" />
              {result.provider.status === "enabled" ? t("pw.enabled") : t("pw.disabled")}
            </Badge>
            {result.key_added && (
              <Badge tone="neutral" className="gap-1">
                <ShieldCheck className="size-3" aria-hidden="true" />
                {t("pw.keyStored")}
              </Badge>
            )}
            <Badge tone="accent">{t("pw.modelsFound", { n: result.models_added.length })}</Badge>
            {result.models_source !== "none" && (
              <Badge tone="neutral" className="gap-1">
                <Sparkles className="size-3" aria-hidden="true" />
                {t(`pw.src.${result.models_source}` as never)}
              </Badge>
            )}
          </div>

          {result.warning && (
            <div role="status" className="rounded-md border border-amber-400/60 bg-amber-50 px-4 py-3 text-sm dark:bg-amber-950/30">
              {result.warning}
            </div>
          )}

          {result.models_added.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium">{t("pw.modelsTitle")}</p>
              <ul className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {result.models_added.slice(0, 24).map((m) => (
                  <li key={m} className="rounded-md border border-border bg-background px-2 py-1 font-mono text-xs">
                    {m}
                  </li>
                ))}
                {result.models_added.length > 24 && <li className="px-1 py-1 text-xs text-muted">{t("pw.more", { n: result.models_added.length - 24 })}</li>}
              </ul>
            </div>
          )}

          <div className="rounded-xl border border-border bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">{t("pw.testTitle")}</p>
                <p className="text-xs text-muted">
                  {result.models_added.length === 0
                    ? t("pw.testNeedsModel")
                    : result.provider.default_model_name
                      ? t("pw.testUses", { model: result.provider.default_model_name })
                      : t("pw.testHint")}
                </p>
              </div>
              <Button variant="outline" onClick={() => test.mutate(result.provider.id)} disabled={test.isPending || result.models_added.length === 0}>
                {test.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    {t("pw.testing")}
                  </>
                ) : (
                  t("pw.testNow")
                )}
              </Button>
            </div>
            {probe && (
              <p role="status" className={cn("mt-3 text-sm", probe.ok ? "text-success" : "text-danger")}>
                {probe.text}
              </p>
            )}
          </div>

          <p className="text-sm text-muted">{t("pw.nextStep")}</p>
        </div>
      )}
    </Dialog>
  );
}
