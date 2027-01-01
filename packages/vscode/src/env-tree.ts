import * as vscode from "vscode";
import { findCollections, listEnvironments, loadCollection } from "@x360ai/rover-core";

export type EnvNode =
  | { kind: "environment"; rootDir: string; name: string; active: boolean }
  | { kind: "collectionVars"; rootDir: string }
  | { kind: "globals"; rootDir: string }
  | { kind: "empty"; rootDir: string };

export class EnvironmentTreeProvider implements vscode.TreeDataProvider<EnvNode> {
  private readonly emitter = new vscode.EventEmitter<EnvNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(private readonly getActive: () => string | undefined) {}

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(element: EnvNode): vscode.TreeItem {
    if (element.kind === "environment") {
      const item = new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.None);
      item.contextValue = "environment";
      item.description = element.active ? "Active" : "";
      item.iconPath = new vscode.ThemeIcon(element.active ? "pass-filled" : "symbol-variable");
      item.command = { command: "x360.openEnvironment", title: "Open Environment", arguments: [element] };
      item.tooltip = element.active ? `${element.name} is the active environment` : element.name;
      return item;
    }
    if (element.kind === "empty") {
      const item = new vscode.TreeItem("Create environment", vscode.TreeItemCollapsibleState.None);
      item.contextValue = "empty";
      item.iconPath = new vscode.ThemeIcon("add");
      item.command = { command: "x360.newEnvironment", title: "Create environment", arguments: [element] };
      item.tooltip = "This collection has no environments.";
      return item;
    }
    const item = new vscode.TreeItem(element.kind === "globals" ? "Global variables" : "Collection variables", vscode.TreeItemCollapsibleState.None);
    item.contextValue = element.kind;
    item.iconPath = new vscode.ThemeIcon("symbol-variable");
    item.command = {
      command: element.kind === "globals" ? "x360.editGlobalVariables" : "x360.editCollectionVariables",
      title: "Edit variables",
      arguments: [element],
    };
    return item;
  }

  getChildren(): EnvNode[] {
    const nodes: EnvNode[] = [];
    const active = this.getActive();
    for (const folder of vscode.workspace.workspaceFolders || []) {
      for (const root of findCollections(folder.uri.fsPath)) {
        try {
          loadCollection(root);
          const environments = listEnvironments(root);
          if (!environments.length) nodes.push({ kind: "empty", rootDir: root });
          for (const env of environments) {
            nodes.push({ kind: "environment", rootDir: root, name: env.name, active: env.name === active });
          }
          nodes.push({ kind: "collectionVars", rootDir: root });
          nodes.push({ kind: "globals", rootDir: root });
        } catch {
          // skip unreadable collections
        }
      }
    }
    return nodes;
  }
}
