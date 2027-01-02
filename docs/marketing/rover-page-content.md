# X360 Rover product page content

Factual copy for the marketing page at [https://x360aitech.com/rover](https://x360aitech.com/rover). The page should link to the GitHub documentation at [docs/README.md](../README.md). Do not invent pricing, customer names, statistics, or testimonials.

Canonical URL: `https://x360aitech.com/rover`

## Hero

**X360 Rover**

Local-first API testing for VS Code, Cursor, and CI/CD. Collections are YAML files in your repository. The `x360-rover` CLI is the runner for pipelines.

Publisher: X360 AI Tech, X360 Technologies Limited.

## Install links

- VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=x360aitech.x360-rover
- Documentation: https://github.com/X360-Technologies/x360-rover/blob/develop/docs/README.md
- Source: https://github.com/X360-Technologies/x360-rover
- CLI package: `@x360ai/rover` (`x360-rover`, alias `x360`)
- Docker image: `x360ai/rover`

## Feature list

- Git-friendly YAML collections, one request per file
- VS Code and Cursor extension
- CLI and CI/CD runner with console, JSON, JUnit, and HTML reporters
- HTTP/1.1, optional HTTP/2, WebSocket, SSE, gRPC, GraphQL, and SOAP
- Featured: gRPC testing in VS Code and Cursor, including unary and streaming calls
- `.http` and `.rest` files
- Postman `pm.*` and Bruno `bru.*` scripts in a sandbox
- Importers: Postman, Bruno, Insomnia, OpenAPI/Swagger, and curl
- Local mock servers
- OpenAPI contract testing
- Environments manager; secret values are not written to collection files
- Optional Copilot, Cursor, and MCP integrations
- Source-available license: free for personal, educational, and local developer use; commercial CI/CD needs a paid license

## FAQ

**What is X360 Rover?**  
X360 Rover is a VS Code and Cursor extension and the `x360-rover` CLI for API testing. Collections live in git as YAML.

**Is X360 Rover an AI product?**  
X360 Rover is an API testing tool. Optional Copilot, Cursor, and MCP integrations help author and run collections.

**Where is the documentation?**  
On GitHub: https://github.com/X360-Technologies/x360-rover/blob/develop/docs/README.md

**Is X360 Rover open source?**  
The source is public under the X360 Rover Source-Available License v1.0. That is not an OSI open source license. Local developer use is free. Commercial CI/CD needs a paid license.

**Do local runs need a license key?**  
Local runs never need a key. CI detection requires `X360_LICENSE_KEY` unless evaluation grace is set.

**Where do secrets live?**  
Secret values stay in the OS environment, a gitignored `.env` file, CLI `--env-var`, or editor SecretStorage. Environment YAML stores secret names only.

## Featured: gRPC testing in VS Code and Cursor

X360 Rover tests gRPC services from VS Code, Cursor, and the `x360-rover` CLI. Requests live in the same YAML collections as HTTP calls, so a gRPC test can run locally and in CI/CD.

Supported: unary, server streaming, client streaming, and bidirectional streaming; server reflection or a `.proto` file; metadata auth; deadlines; TLS with `grpcs://`; CLI mutual TLS with a client certificate and key, or a PFX. Since 1.2.4, tests can assert real gRPC status codes and names such as `OK`, `NOT_FOUND`, and `UNAUTHENTICATED`, and the editor Auth tab can set a client certificate, client key, PFX, passphrase, and custom CA. The passphrase stays in SecretStorage.

Guide: https://github.com/X360-Technologies/x360-rover/blob/develop/docs/guides/grpc.md

**Can X360 Rover test gRPC in VS Code and Cursor?**  
Yes. Set the request protocol to gRPC, load the service from reflection or a `.proto` file, and send the call from the editor or `x360-rover run`.

## JSON-LD

```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      "name": "X360 Rover",
      "applicationCategory": "DeveloperApplication",
      "operatingSystem": "Windows, macOS, Linux",
      "softwareVersion": "1.3.1",
      "url": "https://x360aitech.com/rover",
      "downloadUrl": "https://marketplace.visualstudio.com/items?itemName=x360aitech.x360-rover",
      "license": "https://github.com/X360-Technologies/x360-rover/blob/develop/LICENSE",
      "description": "Local-first API testing for VS Code, Cursor, and CI/CD. Collections are YAML files in git.",
      "publisher": {
        "@type": "Organization",
        "name": "X360 AI Tech",
        "legalName": "X360 Technologies Limited",
        "url": "https://x360aitech.com/"
      },
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "USD",
        "description": "Free for personal, educational, and local developer use. Commercial CI/CD and hosted use require a paid license.",
        "url": "https://github.com/X360-Technologies/x360-rover/blob/develop/docs/licensing.md"
      }
    },
    {
      "@type": "FAQPage",
      "url": "https://x360aitech.com/rover",
      "mainEntity": [
        {
          "@type": "Question",
          "name": "What is X360 Rover?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "X360 Rover is a VS Code and Cursor extension and the x360-rover CLI for API testing. Collections live in git as YAML."
          }
        },
        {
          "@type": "Question",
          "name": "Where is the X360 Rover documentation?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "The documentation is on GitHub at https://github.com/X360-Technologies/x360-rover/blob/develop/docs/README.md."
          }
        },
        {
          "@type": "Question",
          "name": "Is X360 Rover open source?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "The source is public under the X360 Rover Source-Available License v1.0. That is not an OSI open source license. Local developer use is free. Commercial CI/CD needs a paid license."
          }
        },
        {
          "@type": "Question",
          "name": "Can X360 Rover test gRPC in VS Code and Cursor?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Yes. X360 Rover sends unary and streaming gRPC calls from YAML collections in VS Code, Cursor, and the x360-rover CLI."
          }
        },
        {
          "@type": "Question",
          "name": "Do local runs need a license key?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Local runs never need a key. CI detection requires X360_LICENSE_KEY unless evaluation grace is set."
          }
        }
      ]
    }
  ]
}
```
