[Docs home](README.md)

# Compliance notes

These notes describe design support. They are not a certification, audit opinion, or legal advice.

## SOC 2 Type II

| Criterion | Design support |
| --- | --- |
| Security | TLS on by default, script isolation, secret redaction, workspace trust, localhost mocks, OAuth state and PKCE |
| Confidentiality | Secrets stay in the environment, `.env`, CLI arguments, or editor SecretStorage. Reports and assistant tools mask them |
| Change management | Collections are files in the user's repository. CI builds and tests every change |
| Logging | Optional local history is redacted and retention-limited. There is no vendor log pipeline |

## GDPR

Processing is local. There is no telemetry by default. History can be turned off and is deleted by removing `.x360/`. Assistant tools do not receive secret values. See [PRIVACY.md](../PRIVACY.md).

## PCI DSS v4.0

X360 Rover does not store cardholder data as a product function. Redaction masks values that pass a Luhn check and masks `cvv`/`cvc` fields in logs and reports. Users should still avoid putting payment data in collections.

## OWASP ASVS and API Top 10

Relevant controls include safe parsing, SSRF guarding for agent-driven runs, rejection of non-HTTP redirects, redirect auth stripping, and secret masking. This is an alignment note, not an ASVS assessment.

## CCPA and PIPEDA

The product does not collect personal information for X360 AI Tech. Collection files and history stay on the user's machine unless the user shares them.

A one-page vendor questionnaire answer is in [SECURITY_FOR_ENTERPRISES.md](SECURITY_FOR_ENTERPRISES.md).
