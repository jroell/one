import {
  type UsageSourceKind,
  usageSourceKindLabel,
  usageSourceName,
} from "@t3tools/client-runtime/usage-sources";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { T, useGT, useMessages, Var } from "gt-react";
import { LinkIcon, NetworkIcon, PlusIcon } from "lucide-react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { useServerConfigs } from "../../state/entities";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { UsageLimitSourceDialog, type UsageSourceTarget } from "./AddUsageLimitSourceDialog";
import {
  RemoveSettingsItemDialog,
  SettingsItemRow,
  useSaveEnvironmentSettings,
} from "./SettingsItemRow";
import { useSearchableSetting } from "./settingsSearch";
import { QuotaGhost } from "./EmptyGhosts";
import { SettingsEmptyState } from "./SettingsEmptyState";
import { ExplainControl } from "./explain/ExplainControl";
import { SettingsSection } from "./settingsLayout";

const KIND_ICONS = { cliproxy: NetworkIcon, http: LinkIcon };

/** Rows that list, add, edit, and remove the places one environment reads usage limits from. */
export function UsageProviderSettings({
  environmentId,
  environmentLabel,
  sources,
  readOnly,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly sources: UnifiedSettings["usageLimitSources"];
  readonly readOnly: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const saveSettings = useSaveEnvironmentSettings(environmentId);
  const readings = useServerConfigs().get(environmentId)?.usageLimitSources;
  const [editing, setEditing] = useState<UsageSourceTarget | null>(null);
  const [removing, setRemoving] = useState<{
    readonly id: UsageLimitSourceId;
    readonly name: string;
  } | null>(null);
  const kinds: ReadonlyArray<{ readonly kind: UsageSourceKind; readonly description: string }> = [
    { kind: "cliproxy", description: gt`Limits of every account a hub pools` },
    { kind: "http", description: gt`Limits your own endpoint reports as JSON` },
  ];
  // An address that names `?action=add-hub` or `add-http-source` opens that dialog once, then the
  // address is cleaned so a reload or the way back does not open it again.
  const navigate = useNavigate();
  const addIntent = useSearch({
    strict: false,
    select: (search: { readonly action?: string }) =>
      search.action === "add-hub"
        ? ("cliproxy" as const)
        : search.action === "add-http-source"
          ? ("http" as const)
          : null,
  });
  const [seenIntent, setSeenIntent] = useState<"cliproxy" | "http" | null>(null);
  if (addIntent !== seenIntent) {
    setSeenIntent(addIntent);
    if (addIntent !== null && !readOnly) setEditing({ kind: addIntent, saved: null });
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- removes the one-time intent from the address once it has opened the dialog
  useEffect(() => {
    if (addIntent === null) return;
    void navigate({
      search: ((previous: { readonly action?: string }) => {
        const { action: _intent, ...rest } = previous;
        return rest;
      }) as never,
      replace: true,
      resetScroll: false,
    });
  }, [addIntent, navigate]);

  return (
    <>
      <SettingsSection
        {...searchableSetting("usage-providers")}
        titleAction={<ExplainControl topic="usage-providers" variant="icon" />}
        description={gt`Other places to read subscription limits from. They show in Usage → Limits.`}
        headerAction={
          !readOnly ? (
            <Menu>
              <MenuTrigger render={<Button size="xs" variant="outline" />}>
                <PlusIcon className="size-3" aria-hidden />
                <T>Add source</T>
              </MenuTrigger>
              <MenuPopup align="end">
                {kinds.map(({ kind, description }) => {
                  const Icon = KIND_ICONS[kind];
                  return (
                    <MenuItem key={kind} onClick={() => setEditing({ kind, saved: null })}>
                      <Icon aria-hidden />
                      <span className="grid py-0.5">
                        <span>{usageSourceKindLabel(kind, m)}</span>
                        <span className="text-xs text-muted-foreground">{description}</span>
                      </span>
                    </MenuItem>
                  );
                })}
              </MenuPopup>
            </Menu>
          ) : null
        }
      >
        {Object.keys(sources).length === 0 ? (
          <SettingsEmptyState
            className="min-h-40"
            title={gt`No usage sources yet`}
            description={gt`See how much of your AI subscriptions is left when your accounts live on a server you run yourself, under Usage.`}
            learnMore={<ExplainControl topic="usage-providers" />}
            preview={
              <QuotaGhost
                sources={[
                  { name: gt`Shared proxy`, window: gt`Resets in 3 hours`, used: 62 },
                  { name: gt`Team gateway`, window: gt`Resets Monday`, used: 31 },
                ]}
              />
            }
          />
        ) : null}
        {Object.entries(sources).map(([key, source]) => {
          const id = UsageLimitSourceId.make(key);
          const name = usageSourceName(source);
          const Icon = KIND_ICONS[source.kind];
          return (
            <SettingsItemRow
              key={id}
              environmentId={environmentId}
              settingPath={`usageLimitSources.${id}`}
              icon={<Icon aria-hidden />}
              name={name}
              detail={
                <>
                  {usageSourceKindLabel(source.kind, m)} · <bdi dir="ltr">{source.url}</bdi>
                </>
              }
              problem={
                source.enabled ? readings?.find((reading) => reading.id === id)?.error : undefined
              }
              enabled={source.enabled}
              readOnly={readOnly}
              onEnabledChange={(enabled) =>
                updateSettings({ usageLimitSources: { [id]: { ...source, enabled } } })
              }
              onEdit={() => setEditing({ kind: source.kind, saved: { id, source } })}
              onRemove={() => setRemoving({ id, name })}
            />
          );
        })}
      </SettingsSection>
      {editing !== null && !readOnly ? (
        <UsageLimitSourceDialog
          target={editing}
          environmentId={environmentId}
          environmentLabel={environmentLabel}
          sources={sources}
          // A save that finishes after another dialog opened leaves that one open.
          onClose={() => setEditing((current) => (current === editing ? null : current))}
        />
      ) : null}
      {removing !== null && !readOnly ? (
        <RemoveSettingsItemDialog
          name={removing.name}
          description={
            <T>
              Its limits no longer show in Usage. Any key stored on <Var>{environmentLabel}</Var> is
              deleted.
            </T>
          }
          onRemove={() => saveSettings({ usageLimitSources: { [removing.id]: null } })}
          onClose={() => setRemoving((current) => (current === removing ? null : current))}
        />
      ) : null}
    </>
  );
}
