---
title: FAQ
description: Answers about X360 Rover install, CLI, CI license, secrets, Cursor, Postman import, and the source-available license.
faq:
  - question: What is X360 Rover?
    answer: X360 Rover is a VS Code and Cursor extension and the x360-rover CLI for API testing. Collections live in git as YAML. It is published by X360 AI Tech, legal name X360 Technologies Limited.
  - question: Is X360 Rover an AI product?
    answer: No. X360 Rover is an API testing tool. Optional Copilot, Cursor, and MCP integrations help author and run collections. They are not the product.
  - question: Is X360 Rover open source?
    answer: The source is public under the X360 Rover Source-Available License v1.0. That is not an OSI open source license. Local developer use is free. Commercial CI/CD needs a paid license.
  - question: Do local runs need a license key?
    answer: No. Local runs never need a key. CI detection requires X360_LICENSE_KEY unless evaluation grace is set.
  - question: Where do secrets live?
    answer: Secret values stay in the OS environment, a gitignored .env file, CLI --env-var, or editor SecretStorage. Environment YAML stores secret names only.
  - question: Can I import Postman and Bruno collections?
    answer: Yes. x360-rover import supports bruno, postman, postman-env, insomnia, openapi, and curl.
  - question: Does X360 Rover work in Cursor?
    answer: Yes. Install the VSIX or Open VSX build. The editor and CLI work without Copilot. MCP is available with x360-rover mcp.
  - question: What protocols are supported?
    answer: HTTP/1.1, optional HTTP/2, WebSocket, SSE, gRPC, GraphQL bodies, and SOAP over HTTP.
---

## What is X360 Rover?

X360 Rover is a VS Code and Cursor extension and the `x360-rover` CLI (`x360` alias) for API testing. Collections live in git as YAML. Publisher: X360 AI Tech, X360 Technologies Limited. Company site: [x360aitech.com](https://x360aitech.com/).

## Is X360 Rover an AI product?

No. X360 Rover is an API testing tool. Optional Copilot, Cursor, and MCP integrations can list, edit, and run collections after confirmation. See [Assistants](/guides/assistants/).

## Is X360 Rover open source?

The source is public. The license is the [X360 Rover Source-Available License v1.0](/licensing/), which is not OSI open source. Local developer use is free. Commercial CI/CD needs a paid license.

## Do I need an account?

No. There is no product account and no telemetry by default.

## How do I install it?

See [Getting started](/getting-started/). Marketplace: [x360aitech.x360-rover](https://marketplace.visualstudio.com/items?itemName=x360aitech.x360-rover). CLI package: `@x360ai/rover`. Docker image: `x360ai/rover`.

## Can I run collections in CI?

Yes. See [CI/CD](/ci/overview/). Commercial CI/CD needs `X360_LICENSE_KEY`.

## Where should I report a bug or a vulnerability?

Bugs: [GitHub issues](https://github.com/X360-Technologies/x360-rover/issues). Security: [Security](/security/).
