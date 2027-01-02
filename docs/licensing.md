# Licensing

## Contents

- [Permitted without a commercial license](#permitted-without-a-commercial-license)
- [Commercial CI/CD and hosted use](#commercial-cicd-and-hosted-use)
- [Keys](#keys)
- [Related](#related)


X360 Rover is **source-available**, not OSI open source. The license text is the [X360 Rover Source-Available License v1.0](https://github.com/X360-Technologies/x360-rover/blob/develop/LICENSE) (effective January 2, 2027).

## Permitted without a commercial license

- Personal, educational, and evaluation use
- Local developer use, including authoring and running collections on a workstation or in the VS Code / Cursor extension
- Reading, modifying, and contributing to the source
- Pipelines for personal, educational, or other non-commercial projects

## Commercial CI/CD and hosted use

You may not use the software in a commercial continuous-integration or continuous-delivery pipeline, or offer it as a hosted or managed service, unless you have a commercial license from X360 AI Tech.

A commercial continuous-integration or continuous-delivery pipeline is any automated pipeline used by or for a business or other organization in connection with its commercial products or services. You may use the software without a commercial license in pipelines for personal, educational or other non-commercial projects. You may also use the software in a commercial pipeline solely to evaluate it, for no more than 30 days. Whether the command-line runner detects a pipeline or enforces a license-key check does not change these terms.

- Internal use: Running X360 Rover as an internal shared service for your own organization's staff is free; offering it to outside parties as a hosted or managed service requires a commercial license.

The CLI checks for a valid `X360_LICENSE_KEY` in detected CI environments. Local runs do not require a key. For a use the license allows without a commercial license, such as a non-commercial pipeline or a commercial-pipeline evaluation of no more than 30 days, you can set `X360_LICENSE_GRACE=eval` if the CLI asks for a key. Keys are issued to a named licensee; see the LICENSE for terms.

This site does not publish commercial prices. Contact [support@x360aitech.com](mailto:support@x360aitech.com) or [x360aitech.com](https://x360aitech.com/).

## Keys

Keys are Ed25519-signed tokens verified offline. Do not circumvent license checks. CI detection looks for `CI`, `GITHUB_ACTIONS`, `GITLAB_CI`, `TF_BUILD`, `JENKINS_URL`, and `BITBUCKET_BUILD_NUMBER`.

```bash
x360-rover license
```

A failed CI license check exits with code `2`.

## Related

- [CI/CD overview](ci/overview.md)
- [FAQ](faq.md)
- Contributions are covered by [CONTRIBUTING.md](../CONTRIBUTING.md).

---

[Docs home](README.md) · Previous: [FAQ](faq.md) · Next: [Changelog](changelog.md)
