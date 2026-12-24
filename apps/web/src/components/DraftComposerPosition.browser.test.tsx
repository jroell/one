import { createMemoryHistory } from "@tanstack/react-router";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

import "~/index.css";

// The socket is the only fake layer; see test/appScenarios.renders.tsx.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

async function openApp(path: string) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  return { app, router, focus: { [Symbol.dispose]: startWorkspaceFocus(router) } };
}

it("the composer sits in the same place on a new-thread draft and on an empty thread", async () => {
  await page.viewport(1400, 900);
  const empty = threadWithHistory("empty-position", 0);
  using _environment = installFakeEnvironment([empty]);
  const draftId = DraftId.make("draft-position");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-position"),
    });
  const { app, focus, router } = await openApp(`/draft/${draftId}`);
  await using _app = app;
  using _focus = focus;
  const stack = () => document.querySelector<HTMLElement>('[data-chat-composer-stack="true"]')!;
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "What are we building?" })).toBeVisible();
  // The draft keeps its project picker in the headline.
  expect(document.querySelector("[data-draft-project-trigger]")).not.toBeNull();
  const draftBox = stack().getBoundingClientRect();
  const draftStarters = document.querySelectorAll("[data-one-code-welcome] .one-chat-starters li");

  await router.navigate({ to: `/${ENVIRONMENT_ID}/${empty.id}` as never });
  await expect.element(page.getByRole("heading", { name: "What are we building?" })).toBeVisible();
  const threadBox = stack().getBoundingClientRect();
  expect(Math.round(threadBox.top)).toBe(Math.round(draftBox.top));
  expect(Math.round(threadBox.height)).toBe(Math.round(draftBox.height));
  // The same welcome above it: the same four starters, in the same grid.
  const threadStarters = document.querySelectorAll("[data-one-code-welcome] .one-chat-starters li");
  expect(draftStarters.length).toBe(4);
  expect(threadStarters.length).toBe(4);
});
