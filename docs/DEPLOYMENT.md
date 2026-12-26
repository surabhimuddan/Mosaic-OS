# Deployment

The build is a folder of static files. It needs no server code, database, account, key or environment variable. **Nothing has been deployed**: publishing is your decision, and these are the steps.

## Build and check locally

```bash
npm ci
```

```bash
npm run build
```

```bash
npm run preview
```

The output is in `dist`. Opening `dist/index.html` directly from the file system does not work, because browsers refuse module workers from `file://`. Use a server such as `npm run preview`.

## Vercel (free Hobby plan)

1. Push the repository to GitHub.
2. In Vercel choose *Add New → Project* and import the repository.
3. Keep the detected settings and deploy.

`vercel.json` sets the build command, the output folder and long caching for hashed assets.

## Security

`vercel.json` sends these headers, and `npm run preview` sends the same ones, so the browser tests run under them:

- **Content-Security-Policy** allows scripts, styles and connections from the site itself only. An injected script would not run and could not send data elsewhere.
- **frame-ancestors** and **X-Frame-Options** stop other sites from showing the app in a frame.
- **nosniff**, **Referrer-Policy**, **Permissions-Policy** and the cross-origin headers switch off what the app does not use.

What this cannot do: every browser that runs the app has a copy of its built code, so that code can be read and copied. The build is minified and has no source maps. Keep the repository private to keep the readable source private, and never put a secret in this code. If you add a service such as Supabase later, its access rules must hold on the server.

## Bug reports

The *Report a Bug* app sends people to a Google Form. It stays hidden until `REPORT_FORM` in `src/apps/report/form.ts` holds the address of a form:

1. Create a form with a paragraph question for technical details. Allow answers without signing in.
2. In the form's menu choose *Pre-fill form*, type `DETAILS` into that question and copy the link.
3. Put the link into `REPORT_FORM`. The app replaces `DETAILS` with its version, the browser and the names of the open apps.

## GitHub Pages (free for public repositories)

A public repository shows the whole source to everybody, and Pages cannot send the headers above. Prefer Vercel if either matters.

Pages serves a project under `/<repository>/`, so the build must know that prefix.

PowerShell:

```powershell
$env:BASE_PATH="/Mosaic-OS/"; npm run build
```

bash:

```bash
BASE_PATH=/Mosaic-OS/ npm run build
```

Then publish `dist`. To let GitHub do it, choose *Settings → Pages → Source: GitHub Actions* and add a workflow such as this one as `.github/workflows/pages.yml`. It is not in the repository, because adding it would start deploying on the next push.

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

## Continuous integration

`.github/workflows/ci.yml` runs lint, types, tests, a short experiment run, the build and the browser tests on every push. It deploys nothing.

## Things to know

- **Storage belongs to the address.** Files and progress saved on `localhost` do not appear on the deployed site. Use Settings → *Your data* → export and import.
- **Two tabs** each run their own machine but share the stored files; the last one to save wins.
- **Browsers:** a current Chromium was tested. The code needs module workers, `structuredClone` and IndexedDB, which current Firefox and Safari have, but they were not tested.
- After a new release, a tab opened long ago may fail to load an app it has not opened yet, because old asset names are gone. Reloading fixes it.

## The welcome card

A card with the tutorial, a message and a LinkedIn link greets at every visit. Its links are the two constants at the top of `src/desktop/WelcomeCard.tsx`. While `TUTORIAL` is empty, the card says that the video is on its way. The picture is `src/desktop/tutorial.webp`; it is part of the site, so nothing is requested from YouTube or LinkedIn until someone clicks.
