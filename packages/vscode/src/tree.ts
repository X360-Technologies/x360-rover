import * as vscode from "vscode";
import * as path from "node:path";
import { findCollections, loadCollection, type LoadedCollection } from "@x360ai/rover-core";

export type TreeNode = CollectionNode | FolderNode | RequestNode;

export class CollectionNode {
  readonly kind = "collection" as const;
  constructor(public readonly rootDir: string, public readonly collection: LoadedCollection) {}
}

export class FolderNode {
  readonly kind = "folder" as const;
  constructor(
    public readonly rootDir: string,
    public readonly relativePath: string,
    public readonly name: string,
  ) {}
}

export class RequestNode {
  readonly kind = "request" as const;
  constructor(
    public readonly rootDir: string,
    public readonly filePath: string,
    public readonly name: string,
    public readonly method: string,
  ) {}
}

export class CollectionTreeProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly emitter = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private collections: CollectionNode[] = [];

  refresh(): void {
    this.collections = [];
    const folders = vscode.workspace.workspaceFolders || [];
    for (const folder of folders) {
      for (const dir of findCollections(folder.uri.fsPath)) {
        try {
          this.collections.push(new CollectionNode(dir, loadCollection(dir)));
        } catch {
          // skip unreadable collections
        }
      }
    }
    this.emitter.fire(undefined);
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    if (element.kind === "collection") {
      const item = new vscode.TreeItem(element.collection.collection.name, vscode.TreeItemCollapsibleState.Expanded);
      item.contextValue = "collection";
      item.iconPath = new vscode.ThemeIcon("folder-library");
      item.tooltip = element.rootDir;
      item.description = path.basename(element.rootDir);
      return item;
    }
    if (element.kind === "folder") {
      const item = new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.contextValue = "folder";
      item.iconPath = vscode.ThemeIcon.Folder;
      return item;
    }
    const item = new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.None);
    item.contextValue = "request";
    item.description = element.method;
    item.iconPath = new vscode.ThemeIcon("symbol-method");
    item.command = {
      command: "x360.openRequest",
      title: "Open Request",
      arguments: [element],
    };
    return item;
  }

  getChildren(element?: TreeNode): TreeNode[] {
    if (!element) return this.collections;
    if (element.kind === "collection") {
      return this.childrenOf(element.rootDir, ".", element.collection);
    }
    if (element.kind === "folder") {
      const collection = this.collections.find((c) => c.rootDir === element.rootDir)?.collection;
      if (!collection) return [];
      return this.childrenOf(element.rootDir, element.relativePath, collection);
    }
    return [];
  }

  private childrenOf(rootDir: string, folderPath: string, collection: LoadedCollection): TreeNode[] {
    const folders = collection.folders
      .filter((f) => parentOf(f.relativePath) === folderPath)
      .map((f) => new FolderNode(rootDir, f.relativePath, f.data.name));
    const requests = collection.requests
      .filter((r) => r.folderPath === folderPath)
      .map((r) => new RequestNode(rootDir, r.filePath, r.data.name, r.data.request.method));
    return [...folders, ...requests];
  }
}

function parentOf(relativePath: string): string {
  const idx = relativePath.lastIndexOf("/");
  return idx < 0 ? "." : relativePath.slice(0, idx);
}
