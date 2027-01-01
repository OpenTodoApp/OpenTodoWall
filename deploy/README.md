# Templates for platforms

How to use them: [docs/platforms.md](../docs/platforms.md).

`deploy.json` has the facts, and `node scripts/deploy.mjs` writes the files from it and from the version in `web/package.json`. CI
fails when one was changed by hand. Written by hand are the options of TrueNAS (`questions.yaml`, `templates/`), the Helm
chart's `values.yaml` and `templates/`, and the add-on's `run.sh` and `apparmor.txt`; CI checks that the server knows their
variables.

After a release, `node scripts/deploy.mjs --digest sha256:…` notes the digest of the image, which Umbrel asks for.

The Claude Code plugin is in `claude-plugin/`; its skill is a copy of `skills/opentodo-wall`, written by the same script.

A release sends Wall to our own stores (`scripts/release/stores.sh`): Homebrew, Scoop, Runtipi, Home Assistant and Unraid. It needs
`PACKAGES_APP_ID` and `PACKAGES_APP_KEY` in the `release` environment, as in Read. Without them the release is whole, and the stores
wait: run the job again once they are there.

**Sending the app to a store or a catalogue needs the owner's yes, each time.**

| Platform | Started in CI as the platform would | Tried on a real one |
| --- | --- | --- |
| Unraid | yes | no |
| Home Assistant | the add-on's image, without AppArmor | no |
| CasaOS, ZimaOS | yes | no |
| Umbrel | without its proxy | no |
| Runtipi | yes | no |
| Synology | yes | no |
| Dokploy | yes | no |
| Railway | as root, on a volume of root | no |
| Helm | linted and rendered | no |
| Linux packages (`systemd/`) | a real Ubuntu installs, updates and removes the `.deb` | the same |
| TrueNAS, Portainer, Cosmos, Podman, Easypanel, CapRover, Render, Fly.io | read only | no |
