"use client";

import { Download, KeyRound, Layers, MoreHorizontal, Pencil, Plus, TestTube2, Trash2, Zap } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { toast } from "sonner";
import { BreakerBadge, Busy, QueryState, SectionHeader, Switch, useEnum } from "@/components/ai/common";
import { ProviderWizard, VendorAvatar } from "@/components/ai/provider-wizard";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, FormError, Select, Textarea } from "@/components/ui/fields";
import { Input } from "@/components/ui/input";
import { ERROR_CODES } from "@/lib/ai";
import { aiDelete, aiPatch, aiPost, useAi, useAiMutation } from "@/lib/ai-api";
import type { AiProvider } from "@/lib/ai-types";
import { formatDateTime } from "@/lib/format";
import { errorMessage } from "@/lib/use-api";

function EditDialog({ provider, onClose }: { provider: AiProvider | null; onClose: () => void }) {
  const t = useTranslations("ai");
  const [d, setD] = React.useState({ name: "", base_url: "", rate_limit_rpm: "", allow_pii: false, notes: "" });
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (provider) {
      setError(null);
      setD({
        name: provider.name,
        base_url: provider.base_url ?? "",
        rate_limit_rpm: provider.rate_limit_rpm?.toString() ?? "",
        allow_pii: provider.allow_pii,
        notes: provider.notes ?? "",
      });
    }
  }, [provider]);
  const save = useAiMutation(
    () =>
      aiPatch(`/providers/${provider!.id}`, {
        name: d.name.trim(),
        base_url: d.base_url.trim() || null,
        rate_limit_rpm: d.rate_limit_rpm ? Number(d.rate_limit_rpm) : null,
        allow_pii: d.allow_pii,
        notes: d.notes.trim() || null,
      }),
    { success: t("g.saved"), onSuccess: onClose },
  );
  const urlBad = !!d.base_url && !/^https?:\/\/\S+$/i.test(d.base_url.trim());
  const invalid = d.name.trim().length < 2 || urlBad || (d.rate_limit_rpm !== "" && !(Number(d.rate_limit_rpm) > 0));
  return (
    <Dialog
      open={!!provider}
      onClose={onClose}
      title={t("pr.edit")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("g.cancel")}
          </Button>
          <Button
            onClick={async () => {
              setError(null);
              try {
                await save.mutateAsync(undefined);
              } catch (e) {
                setError(errorMessage(e, t("g.error")));
              }
            }}
            disabled={invalid || save.isPending}
          >
            {t("g.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={error} />
        <Field label={t("g.name")} htmlFor="pv-name">
          <Input id="pv-name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </Field>
        <Field label={t("pr.baseUrl")} htmlFor="pv-url" hint={t("pr.baseUrlHint")} error={urlBad ? t("pw.urlBad") : undefined}>
          <Input id="pv-url" inputMode="url" value={d.base_url} onChange={(e) => setD({ ...d, base_url: e.target.value })} />
        </Field>
        <Field label={t("pr.rpm")} htmlFor="pv-rpm" hint={t("pr.rpmHint")}>
          <Input id="pv-rpm" type="number" min={1} value={d.rate_limit_rpm} onChange={(e) => setD({ ...d, rate_limit_rpm: e.target.value })} />
        </Field>
        <div className="rounded-md border border-amber-400/60 bg-amber-50 p-3 dark:bg-amber-950/30">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="pv-pii" className="text-sm font-medium">
              {t("pr.allowPii")}
            </label>
            <Switch id="pv-pii" checked={d.allow_pii} onChange={(v) => setD({ ...d, allow_pii: v })} label={t("pr.allowPii")} />
          </div>
          <p className="mt-2 text-xs text-muted">{t("pr.allowPiiWarn")}</p>
        </div>
        <Field label={t("pr.notes")} htmlFor="pv-notes">
          <Textarea id="pv-notes" value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

function SimulateDialog({ provider, onClose }: { provider: AiProvider | null; onClose: () => void }) {
  const t = useTranslations("ai");
  const err = useEnum("err");
  const [code, setCode] = React.useState<string>("timeout");
  const [seconds, setSeconds] = React.useState("60");
  const go = useAiMutation(() => aiPost(`/providers/${provider!.id}/simulate-failure`, { error_code: code, seconds: Number(seconds) }), {
    success: t("pr.simulating", { s: seconds }),
    onSuccess: onClose,
  });
  const clear = useAiMutation(() => aiDelete(`/providers/${provider!.id}/simulate-failure`), { success: t("g.saved"), onSuccess: onClose });
  return (
    <Dialog
      open={!!provider}
      onClose={onClose}
      title={t("pr.simulate")}
      description={t("pr.simulateHint")}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={() => clear.mutate(undefined)} disabled={clear.isPending}>
            {t("pr.clearSim")}
          </Button>
          <Button onClick={() => go.mutate(undefined)} disabled={go.isPending || !(Number(seconds) > 0)}>
            {t("pr.simulate")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("pr.errorCode")} htmlFor="sim-code">
          <Select id="sim-code" value={code} onChange={(e) => setCode(e.target.value)}>
            {ERROR_CODES.map((c) => (
              <option key={c} value={c}>
                {err(c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("pr.seconds")} htmlFor="sim-sec">
          <Input id="sim-sec" type="number" min={1} max={600} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

function Stat({ icon: Icon, value, label }: { icon: React.ComponentType<{ className?: string }>; value: number; label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Icon className="size-4 text-muted" aria-hidden="true" />
      <span className="font-semibold tabular-nums">{value}</span>
      <span className="text-muted">{label}</span>
    </div>
  );
}

export default function ProvidersPage() {
  const t = useTranslations("ai");
  const kind = useEnum("kind");
  const providers = useAi<AiProvider[]>("/providers");
  const [wizard, setWizard] = React.useState(false);
  const [editing, setEditing] = React.useState<AiProvider | null>(null);
  const [simulating, setSimulating] = React.useState<AiProvider | null>(null);
  const [deleting, setDeleting] = React.useState<AiProvider | null>(null);
  const [status, setStatus] = React.useState<string>("");

  const toggle = useAiMutation((p: AiProvider) => aiPatch(`/providers/${p.id}`, { status: p.status === "enabled" ? "disabled" : "enabled" }));
  const test = useAiMutation(
    (p: AiProvider) => aiPost<{ ok: boolean; latency_ms: number; model: string; error: string | null }>(`/providers/${p.id}/test`),
    {
      onSuccess: (r) =>
        r.ok ? toast.success(t("pr.testOk", { ms: r.latency_ms, model: r.model })) : toast.error(t("pr.testFail", { error: r.error ?? "?" })),
    },
  );
  const load = useAiMutation((p: AiProvider) => aiPost<{ added: string[] }>(`/providers/${p.id}/load-models`), {
    success: (r) => t("pr.loaded", { n: r.added.length }),
  });
  const del = useAiMutation((p: AiProvider) => aiDelete(`/providers/${p.id}?purge=true`), { success: t("g.deleted"), onSuccess: () => setDeleting(null) });

  const list = providers.data ?? [];
  const enabled = list.filter((p) => p.status === "enabled").length;
  const models = list.reduce((n, p) => n + p.model_count, 0);

  return (
    <>
      <SectionHeader
        title={t("pr.title")}
        description={t("pr.description")}
        actions={
          <Button onClick={() => setWizard(true)}>
            <Plus className="size-4" aria-hidden="true" />
            {t("pr.add")}
          </Button>
        }
      />
      <div aria-live="polite" className="sr-only">
        {status}
      </div>

      {list.length > 0 && (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <Card className="py-4">
            <p className="text-2xl font-semibold tabular-nums">{list.length}</p>
            <p className="text-sm text-muted">{t("pr.summaryProviders", { n: enabled })}</p>
          </Card>
          <Card className="py-4">
            <p className="text-2xl font-semibold tabular-nums">{models}</p>
            <p className="text-sm text-muted">{t("pr.summaryModels")}</p>
          </Card>
          <Card className="py-4">
            <p className="text-2xl font-semibold tabular-nums">{list.reduce((n, p) => n + p.key_count, 0)}</p>
            <p className="text-sm text-muted">{t("pr.summaryKeys")}</p>
          </Card>
        </div>
      )}

      <QueryState isLoading={providers.isLoading} error={providers.error} empty={false} onRetry={() => providers.refetch()}>
        {list.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 py-12 text-center">
            <Zap className="size-8 text-accent" aria-hidden="true" />
            <h3 className="text-lg font-semibold">{t("pr.emptyTitle")}</h3>
            <p className="max-w-md text-sm text-muted">{t("pr.emptyBody")}</p>
            <Button onClick={() => setWizard(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t("pr.add")}
            </Button>
          </Card>
        ) : (
          <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(21rem,1fr))]">
            {list.map((p) => {
              const testing = test.isPending && test.variables?.id === p.id;
              return (
                <li key={p.id}>
                  <Card className={`flex h-full flex-col gap-4 ${p.status === "enabled" ? "" : "opacity-80"}`}>
                    <div className="flex items-start gap-3">
                      <VendorAvatar label={p.name} slug={p.vendor} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold leading-tight">{p.name}</p>
                        <p className="mt-0.5 truncate text-xs text-muted">
                          {kind(p.kind)}
                          {p.base_url ? ` · ${p.base_url.replace(/^https?:\/\//, "")}` : ""}
                        </p>
                      </div>
                      <Switch
                        checked={p.status === "enabled"}
                        label={t("pr.toggle", { name: p.name })}
                        onChange={() => {
                          toggle.mutate(p);
                          setStatus(`${p.name}: ${p.status === "enabled" ? t("g.disabled") : t("g.enabled")}`);
                        }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <BreakerBadge state={p.breaker} />
                      <Badge tone={p.allow_pii ? "warning" : "neutral"}>{p.allow_pii ? t("g.yes") : t("sf.piiMasked")}</Badge>
                      {p.model_count === 0 && <Badge tone="warning">{t("pr.noModels")}</Badge>}
                    </div>

                    <div className="flex flex-wrap gap-x-5 gap-y-1">
                      <Stat icon={KeyRound} value={p.key_count} label={t("pr.keys")} />
                      <Stat icon={Layers} value={p.model_count} label={t("pr.models")} />
                    </div>

                    {p.last_error ? (
                      <p role="alert" className="line-clamp-3 rounded-md bg-danger/10 px-3 py-2 text-xs text-danger">
                        {p.last_error}
                      </p>
                    ) : (
                      <p className="text-xs text-muted">
                        {t("pr.lastChecked")}: {p.last_checked_at ? formatDateTime(p.last_checked_at) : t("g.never")}
                      </p>
                    )}

                    <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border pt-3">
                      <Button size="sm" variant="outline" onClick={() => test.mutate(p)} disabled={testing}>
                        {testing ? <Busy label={t("g.loading")} /> : <TestTube2 className="size-3.5" aria-hidden="true" />}
                        {!testing && t("pr.testConn")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => load.mutate(p)} disabled={load.isPending && load.variables?.id === p.id}>
                        <Download className="size-3.5" aria-hidden="true" />
                        {t("pr.loadModels")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(p)} aria-label={`${t("g.edit")} ${p.name}`}>
                        <Pencil className="size-3.5" aria-hidden="true" />
                        {t("g.edit")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setSimulating(p)} aria-label={`${t("pr.simulate")} ${p.name}`}>
                        <MoreHorizontal className="size-3.5" aria-hidden="true" />
                        {t("pr.simulate")}
                      </Button>
                      <Button size="sm" variant="ghost" className="ml-auto text-danger" onClick={() => setDeleting(p)} aria-label={`${t("g.delete")} ${p.name}`}>
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </QueryState>

      <ProviderWizard open={wizard} onClose={() => setWizard(false)} existing={list} />
      <EditDialog provider={editing} onClose={() => setEditing(null)} />
      <SimulateDialog provider={simulating} onClose={() => setSimulating(null)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && del.mutate(deleting)}
        title={t("pr.deleteTitle")}
        message={deleting ? t("pr.deleteMsg", { name: deleting.name }) : ""}
        confirmLabel={t("g.delete")}
        destructive
        pending={del.isPending}
      />
    </>
  );
}
