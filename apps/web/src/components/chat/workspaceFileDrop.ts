interface WorkspaceFileTransfer {
  readonly types: ReadonlyArray<string>;
  readonly files: Iterable<File>;
  readonly items?: Iterable<{
    readonly kind: string;
    readonly type?: string;
    getAsFile(): File | null;
    webkitGetAsEntry(): { readonly isDirectory: boolean } | null;
  }>;
  dropEffect: string;
}

interface WorkspaceFileDragEvent {
  /** A dragleave can carry no transfer, although React types it as always present. */
  readonly dataTransfer: WorkspaceFileTransfer | null;
  readonly relatedTarget: EventTarget | null;
  readonly currentTarget: {
    contains(target: Node | null): boolean;
  };
  preventDefault(): void;
}

interface WorkspaceFileDropHost {
  setDragActive(active: boolean): void;
  addFiles(files: File[]): void;
  addFolders(folders: File[]): void;
  onUnreadyImages?: (count: number) => void;
}

function fileTransferOf(event: WorkspaceFileDragEvent): WorkspaceFileTransfer | null {
  return event.dataTransfer?.types.includes("Files") === true ? event.dataTransfer : null;
}

function movedWithinDropTarget(event: WorkspaceFileDragEvent): boolean {
  return event.relatedTarget !== null && event.currentTarget.contains(event.relatedTarget as Node);
}

export function splitTransferredFiles(
  dataTransfer: Pick<WorkspaceFileTransfer, "files" | "items">,
): {
  files: File[];
  folders: File[];
  /** Image items with no file yet, as Chromium offers a Universal Clipboard photo still on its way. */
  unreadyImages: number;
} {
  if (dataTransfer.items === undefined)
    return { files: Array.from(dataTransfer.files), folders: [], unreadyImages: 0 };

  const files: File[] = [];
  const folders: File[] = [];
  let unreadyImages = 0;
  for (const item of dataTransfer.items) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file === null) {
      if (item.type?.toLowerCase().startsWith("image/")) unreadyImages += 1;
      continue;
    }
    if (item.webkitGetAsEntry()?.isDirectory === true) {
      folders.push(file);
    } else {
      files.push(file);
    }
  }
  return { files, folders, unreadyImages };
}

export function makeWorkspaceFileDropHandlers(host: WorkspaceFileDropHost) {
  return {
    onDragEnter(event: WorkspaceFileDragEvent) {
      if (fileTransferOf(event) === null) return;
      event.preventDefault();
      if (movedWithinDropTarget(event)) return;
      host.setDragActive(true);
    },
    onDragOver(event: WorkspaceFileDragEvent) {
      const transfer = fileTransferOf(event);
      if (transfer === null) return;
      event.preventDefault();
      transfer.dropEffect = "copy";
      host.setDragActive(true);
    },
    onDragLeave(event: WorkspaceFileDragEvent) {
      if (fileTransferOf(event) !== null) event.preventDefault();
      if (movedWithinDropTarget(event)) return;
      // A real exit clears the highlight even when the event carries no transfer.
      host.setDragActive(false);
    },
    onDrop(event: WorkspaceFileDragEvent) {
      const transfer = fileTransferOf(event);
      if (transfer === null) return;
      event.preventDefault();
      host.setDragActive(false);
      const { files, folders, unreadyImages } = splitTransferredFiles(transfer);
      if (files.length > 0) host.addFiles(files);
      if (folders.length > 0) host.addFolders(folders);
      if (unreadyImages > 0) host.onUnreadyImages?.(unreadyImages);
    },
  };
}
