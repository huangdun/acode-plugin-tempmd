# temp.md Preview for Acode

Publish the static website folder open in [Acode](https://acode.app/) to an unlisted, expiring [temp.md](https://temp.md/) preview URL.

## Features

- Publish a complete static project with `index.html`, local styles, scripts, images, fonts, and other assets.
- Update the same public URL after editing the project.
- Copy, open, claim, revoke, or forget a preview from Acode.
- Keep each preview's update/revoke capability in Acode's secure plugin storage.
- Exclude environment files, credentials, source maps, hidden files, dependency folders, and common development-only output.
- Show the exact file count and total upload size before asking for confirmation.

## Use

1. Open the folder containing your built static website in Acode. `index.html` must be at the folder root.
2. Open **temp.md Preview** from the plugin page or command palette.
3. Choose the project folder and tap **Publish preview**.
4. Review the upload disclosure and confirm.

The resulting URL is copied automatically. Subsequent publishes from the same folder update that URL in place.

## Privacy and scope

The preview is unlisted, not private: anyone with its URL can view it. The plugin never asks for a temp.md account token and uploads only after explicit confirmation. It stores only the scoped capability for the selected preview.

This integration publishes static output only. Server-side code, databases, environment variables, and build steps do not run on temp.md. Open your build output folder as the Acode project when using a framework.

Limits currently enforced by temp.md are 100 files, 10 MB per file, and 50 MB total per preview.

## Install for development

```sh
npm install
npm run check
```

Install the generated `plugin.zip` in Acode using **Settings → Plugins → + → Local**.

## License

MIT
