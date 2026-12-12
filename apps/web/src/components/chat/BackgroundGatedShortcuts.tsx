import { use, useEffect } from "react";

import { BackgroundThreadContext } from "./backgroundThread";
import { useOpenFavoriteEditorShortcut } from "./OpenInPickerShortcut";
import { useChatShortcuts, type ChatShortcutsInput } from "./useChatShortcuts";

/**
 * Shortcuts that stand down while the thread sits under Settings or Usage. They read that state
 * here so opening a modal page does not render the whole chat view.
 */
export function BackgroundGatedShortcuts(props: {
  readonly chatShortcuts: ChatShortcutsInput;
  readonly openFavoriteEditor: Parameters<typeof useOpenFavoriteEditorShortcut>[0];
  readonly embedded: boolean;
  /** A thread pop-out is not the main chat, so it takes no desktop menu actions. */
  readonly poppedOut: boolean;
  readonly onMenuAction: (action: string) => void;
}) {
  const background = use(BackgroundThreadContext);
  const { onMenuAction, embedded, poppedOut } = props;
  useOpenFavoriteEditorShortcut({
    ...props.openFavoriteEditor,
    enabled: props.openFavoriteEditor.enabled && !background,
  });
  useChatShortcuts({ ...props.chatShortcuts, enabled: props.chatShortcuts.enabled && !background });
  // A focused desktop browser page forwards chords as menu actions. The page is in the main
  // window, so they are the main chat's.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to desktop bridge menu actions
  useEffect(() => {
    if (embedded || background || poppedOut) return;
    return window.desktopBridge?.onMenuAction(onMenuAction);
  }, [embedded, background, poppedOut, onMenuAction]);
  return null;
}
