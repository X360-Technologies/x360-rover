# X360 Rover

Collections are folders with `x360.collection.yaml`. Each request is a `*.x360.yaml` file. Environments live in `environments/*.yaml` and must not contain secret values.

Run a collection with `x360-rover run <collection> --env <name>`. Use `{{variable}}` for values that change. Secrets come from the environment or a gitignored `.env` file.

Do not print secret values. Prefer the CLI and the YAML files over inventing a new format.
