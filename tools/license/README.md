# X360 Rover license tools

These scripts are **not** included in the published `@x360ai/rover` package.

```bash
node tools/license/generate-keys.mjs
node tools/license/sign-license.mjs \
  --licensee "Acme Corp" \
  --plan ci \
  --seats 10 \
  --days 365 \
  --key tools/license/keys/private.pem \
  --out acme.lic
```

The CLI verifies tokens offline with the embedded Ed25519 public key. Rotate the production key pair before publishing packages.
