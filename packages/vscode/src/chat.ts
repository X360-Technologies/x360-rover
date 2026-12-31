import * as vscode from "vscode";
import { buildAiContext, isCursorApp, type AiContextInput } from "./ai-context.js";

export async function openAssistant(input: AiContextInput): Promise<"opened" | "copied" | "unavailable"> {
  const query = buildAiContext(input);
  const commands = await vscode.commands.getCommands(true);
  if (isCursorApp(vscode.env.appName, vscode.env.uriScheme)) {
    if (commands.includes("cursor.startComposerPrompt")) {
      await vscode.commands.executeCommand("cursor.startComposerPrompt", query);
      return "opened";
    }
    await vscode.env.clipboard.writeText(query);
    if (commands.includes("composer.newAgentChat")) {
      await vscode.commands.executeCommand("composer.newAgentChat");
    } else if (commands.includes("aichat.show-ai-chat")) {
      await vscode.commands.executeCommand("aichat.show-ai-chat");
    }
    vscode.window.setStatusBarMessage("X360 Rover: prompt copied. Paste it into chat.", 4000);
    return "copied";
  }
  if (commands.includes("workbench.action.chat.open")) {
    const withParticipant = `@x360 ${query}`;
    await vscode.commands.executeCommand("workbench.action.chat.open", {
      query: withParticipant,
      isPartialQuery: true,
    });
    return "opened";
  }
  await vscode.env.clipboard.writeText(query);
  vscode.window.setStatusBarMessage("X360 Rover: no chat is available. The prompt was copied.", 4000);
  return "unavailable";
}
