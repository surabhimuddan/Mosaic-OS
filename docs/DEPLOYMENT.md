# Deployment

The build is just static files. No server, database, account, key or environment variable needed.

```bash
npm ci
```

```bash
npm run build
```

```bash
npm run preview
```

The output is in `dist`. Opening `dist/index.html` directly doesn't work because browsers block module workers on `file://`, so use `npm run preview`.

## Vercel (free)

1. Push the repo to GitHub.
2. In Vercel, *Add New → Project* and import it.
3. Keep the detected settings and deploy.

After that every push to `main` goes live by itself. `vercel.json` has the build command, the output folder, caching and the headers.

## Security headers

`vercel.json` sends these, and `npm run preview` sends the same ones so the browser tests run with them:

- **Content-Security-Policy:** scripts, styles and connections only from the site itself. An injected script wouldn't run and couldn't send anything out.
- **frame-ancestors, X-Frame-Options:** other sites can't put the app in a frame.
- **nosniff, Referrer-Policy, Permissions-Policy** and the cross-origin headers turn off what the app doesn't use.

This doesn't hide the code. Everyone who opens the site downloads the built JavaScript and can read it. It's minified and there are no source maps, but that's all you can do. Keep the repo private if the source should stay private, and never put a secret in here. If you add something like Supabase later, the access rules have to be on the server.

## Bug reports

The *Report a Bug* app opens a Google Form. It's hidden until `REPORT_FORM` in `src/apps/report/form.ts` has a link:

1. Make a form with a paragraph question for the technical details, and allow answers without signing in.
2. In the form's menu pick *Pre-fill form*, type `DETAILS` into that question and copy the link.
3. Put the link into `REPORT_FORM`. The app replaces `DETAILS` with its version, the browser and the names of the open apps.

## Welcome card

The links are the two constants at the top of `src/desktop/WelcomeCard.tsx`, the picture is `src/desktop/tutorial.webp`. Nothing is loaded from YouTube or LinkedIn until someone clicks.

## GitHub Pages

Works too, but only for public repos on the free plan (so everyone sees the source), and Pages can't send the headers above. I'd use Vercel.

Pages serves the site under `/<repository>/`, so the build needs that prefix.

PowerShell:

```powershell
$env:BASE_PATH="/Mosaic-OS/"; npm run build
```

bash:

```bash
BASE_PATH=/Mosaic-OS/ npm run build
```

Then publish `dist`. To let GitHub do it, choose *Settings → Pages → Source: GitHub Actions* and add this as `.github/workflows/pages.yml`:

```yaml
name: Pages
on:
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: github-pages
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run build
        env:
          BASE_PATH: /Mosaic-OS/
      - uses: actions/upload-pages-artifact@v3
        with: { path: dist }
      - uses: actions/deploy-pages@v4
```

## Good to know

- Files and progress belong to the address. What you saved on `localhost` isn't on the deployed site. Use Settings → *Your data* to export and import.
- Two tabs each run their own machine but share the saved files. The last one to save wins.
- Only tested in Chromium. Current Firefox and Safari have everything it needs (module workers, `structuredClone`, IndexedDB), but nobody has checked.
- After a new release, a tab that was already open can't load apps it hasn't opened yet, because the old files are gone. The app says so and shows a *Reload* button.
