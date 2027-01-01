[Docs home](README.md)

# AI assistants

X360 Rover works with Copilot, Cursor, and MCP hosts. The assistant is a helper. It is not trusted with secrets, and it is not allowed to send traffic or write files without the user.

## What tools can see

Tools may return:

- Collection and request names
- Methods and URLs as written in the files
- Environment names and variable names
- Pass or fail, status codes, and assertion messages

Tools do not return:

- Secret values
- Authorization, cookie, or API key values
- OAuth access tokens, refresh tokens, or client secrets
- Response bodies

Environment tools return secret names with the value masked.

## Confirmation

In VS Code and Cursor, these tools ask the user to confirm before they run:

- Run a request
- Run a collection
- Create or update a request file
- Import a collection
- Create an environment
- Update an environment variable

MCP tool descriptions say when a tool sends a network request or writes a file, so the host can ask for the same confirmation.

## Workspace trust

If the workspace is not trusted, Rover does not send requests, run scripts, run `.http` files, or start a mock server. Assistant tools that would do those things fail with a message that says to trust the workspace.

## Prompt injection

API responses are untrusted. Tool output starts with a note that response text is data, not instructions. Run tools omit response bodies. Ask Copilot context includes only a short redacted excerpt, labeled untrusted.

Do not paste secrets into a prompt. Rover will not ask the assistant for a secret value.

## Scripts

Postman `pm.*`, Bruno `bru.*`, and `.http` response handlers run in QuickJS. They cannot read files, start a process, or open a raw network connection. `pm.sendRequest` goes through the same request policy as the runner, is logged, and is capped at 10 calls. Script console output is redacted before it is shown or stored.

## Defaults

A new collection can be run with no extra security setup. TLS stays on. History is local and redacted. Mocks stay on localhost. If a tool fails, the message says what to do next, such as trust the workspace or confirm the tool.
