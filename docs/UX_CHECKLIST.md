[Docs home](README.md)

# VS Code UX checklist

Audited against the VS Code UX guidelines.

| Guideline | How X360 Rover satisfies it |
| --- | --- |
| Activity Bar | One view container, `X360 Rover`, with a monochrome `currentColor` icon. The icon opens the sidebar view, not a webview. |
| Views | Two tree views in the same container: `Collections` and `Environments`. Requests and environments open from the tree. Tree items are not used as unlabeled buttons. |
| Welcome view | Empty collections show links to create, import, or paste curl. No promotional copy. |
| Sidebars | A single container and a single view. Actions stay on the view toolbar: New Request, Refresh, New Collection. |
| Panel | Run progress uses the window progress area. Results open beside the editor because a run summary needs the extra space, and the content uses theme colors so it can be read if moved. |
| Status Bar | One left item, `X360: <environment>`, because the environment applies to the workspace. No custom colors. |
| Command Palette | Every command uses the category `X360 Rover`. Titles are plain verbs. Request-only commands use `when` clauses. |
| Quick Picks | Environment, import format, and similar choices use Quick Pick or an input box with a title and placeholder. |
| Notifications | Saves and copies use the status bar. Collection runs use progress. A warning appears only when a run is blocked by Restricted Mode. |
| Webviews | Used for the request editor, run results, environment editor, and environment compare view, which the native API cannot express. Theme variables only, no custom fonts. CSP uses a nonce and no `unsafe-inline` scripts. |
| Context menus | Request actions appear only on `.x360.yaml` files and request tree items, grouped as edit and help. |
| Settings | `x360.timeoutMs` and `x360.history` have defaults and short descriptions. No custom settings page. |
| Walkthrough | One three-step walkthrough: create a collection, add a request, run it. Each step has an action. |
| Accessibility | Editor controls have labels, tabs expose `aria-selected`, the response region is `aria-live`, and Ctrl/Cmd+Enter sends. Focus uses `--vscode-focusBorder`. |
| Theme | Light, dark, and high contrast come from `--vscode-*` tokens. Pass and fail colors use testing and error tokens. |

## Request editor

The first row is protocol, method, URL, Save, and Send. HTTP keeps Params and Body. WebSocket uses a Messages tab and a message log. SSE uses a Stream tab and an event list. gRPC uses a Call tab with proto or reflection, service and method lists, and a JSON message editor. Headers, Auth, Scripts, Tests, and Extract stay available. Credentials and GraphQL variables stay collapsed until opened. The response can be searched, copied, copied as curl, or copied as a redacted debug report. Ask Copilot is available on the response.
