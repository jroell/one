import { settleProviderInstanceSave } from "@t3tools/client-runtime/provider-instance-settings";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ProviderInstanceConfig,
  ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import { useGT, useMessages } from "gt-react";

import { usePersistEnvironmentProviderInstanceMutation } from "~/hooks/useSettings";
import { toastManager } from "../ui/toast";

/** Saves one provider instance the way the Providers page does, toasting a failure in words. */
export function useProviderInstancePersister(environmentId: EnvironmentId) {
  const gt = useGT();
  const resolveNow = useMessages();
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  return async (
    instanceId: ProviderInstanceId,
    instance: ProviderInstanceConfig,
  ): Promise<boolean> => {
    const mutation = { operation: "upsert", instanceId, instance } as const;
    const save = settleProviderInstanceSave(
      await persistProviderInstance(mutation),
      mutation,
      resolveNow,
    );
    if (!save.saved && save.error !== null) {
      toastManager.add({
        type: "error",
        title: gt`Could not update provider instance`,
        description: save.error,
      });
    }
    return save.saved;
  };
}
