# X360 Rover license tools

These scripts are **not** included in the published `@x360ai/rover` package.

Shipped builds trust one production public key, kid `x360-prod-2027`. The matching private key is held by the owner and must never be committed.

Sign a CI license with that owner-held private key, passed by path:

```bash
node tools/license/sign-license.mjs \
  --licensee "Acme Corp" \
  --plan ci \
  --seats 10 \
  --days 365 \
  --kid x360-prod-2027 \
  --key /secure/path/x360-prod-2027.private.pem \
  --out acme.lic
```

`--key` is required. The signer writes an `x360lic.v2` token. The CLI verifies the token offline with the embedded public key.

If a new production key pair is ever needed, generate it outside the repository:

```bash
node tools/license/generate-keys.mjs --out /secure/path/outside-the-repo
```

Then replace the public key in `packages/cli/src/license.ts` and keep the private key with the owner.
