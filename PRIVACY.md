# Privacy

X360 Rover runs on your machine and sends no telemetry to X360 AI Tech. X360 AI Tech does not receive your requests, responses, collections, or secrets.

X360 Rover sends requests to the APIs and authentication servers you configure. If you use GitHub Copilot, Cursor or an MCP host, those optional integrations may share collection details and redacted results with that assistant provider.

- No account is required.
- Secrets belong in the process environment, a gitignored `.env` file, or the editor secret store. Do not put secret values in environment YAML.
- Run history is optional, stored in `.x360/history.jsonl`, redacted, and capped. Delete that folder to remove it.
- If a future version adds telemetry, it will be off until you opt in.

See the [X360 AI privacy policy](https://x360aitech.com/privacy).

Questions: support@x360aitech.com.
