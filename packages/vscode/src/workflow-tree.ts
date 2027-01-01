import * as vscode from "vscode";
import * as path from "node:path";
import { findCollections, findWorkflows, readWorkflow } from "@x360ai/rover-core";

export class WorkflowNode {
  constructor(
    public readonly filePath: string,
    public readonly name: string,
    public readonly collectionDir: string,
  ) {}
}

export class WorkflowTreeProvider implements vscode.TreeDataProvider<WorkflowNode> {
  private readonly emitter = new vscode.EventEmitter<WorkflowNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(node: WorkflowNode): vscode.TreeItem {
    const item = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.None);
    item.description = path.basename(node.filePath);
    item.command = { command: "x360.runWorkflow", title: "Run Workflow", arguments: [node] };
    item.contextValue = "workflow";
    return item;
  }

  getChildren(): WorkflowNode[] {
    const nodes: WorkflowNode[] = [];
    for (const folder of vscode.workspace.workspaceFolders || []) {
      for (const collection of findCollections(folder.uri.fsPath)) {
        for (const file of findWorkflows(collection)) {
          try {
            nodes.push(new WorkflowNode(file, readWorkflow(file).name, collection));
          } catch {
            nodes.push(new WorkflowNode(file, path.basename(file), collection));
          }
        }
      }
    }
    return nodes;
  }
}
