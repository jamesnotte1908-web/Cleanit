# TideCrew (working name)

A mobile-first web app mockup: photograph a littered beach, get a cleanup plan, meet neighbours and clean it. Built as a clickable demo for a walkthrough video. It is not a production app.

## Run it

```bash
npm install && npm run dev
```

Open the printed address in a browser. To try it on a phone on the same Wi-Fi, use `npm start` instead of `npm run dev` and open the "Network" address it prints.

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-check and build a static site into `dist/` (works from any static host) |
| `npm run preview` | Serve the built site |
| `npm run make:photos` | Regenerate the sample pictures in `public/photos/` |
| `npm run make:icons` | Regenerate the app icons in `public/icons/` |

## Host it on Netlify

The repo is ready for Netlify: `netlify.toml` sets the build command (`npm run build`), the publish folder (`dist`) and the Node version.

1. In Netlify choose **Add new site**, then **Import an existing project**, then **GitHub**.
2. Allow Netlify to see the `Cleanit` repository and pick it.
3. Leave the build settings as they are filled in and press **Deploy**.

Every push to the branch redeploys the site. On the hosted site the map background, "Use my location" and the share button all work, because it is served over HTTPS.

## The demo walkthrough

1. Welcome, then profile setup: first name (photo optional), pick your community, verify by phone code.
2. Home: map and feed of spots. Sort by closest, most litter or newest; filter by status.
3. Report a spot in three steps: pin and length, 3 to 5 photos, name and note.
4. Analysis and cleanup brief: people, hours and bags as ranges, what to bring, hazard warnings, "How we estimated this".
5. Plan a cleanup: day, time, meeting point. This makes a public link.
6. Public cleanup page (no profile needed): the brief, who is coming, an "I'm in" button, share buttons.
7. Log results: people, hours, bags, optional weight and after photo. Before and after side by side, estimate against actual.
8. Impact: totals, and how close the estimates have been.
9. Community: your city's group, group chats (join or start one), members, other cities.

**Demo mode**: the Reset button at the bottom of Home (also on the profile screen) puts the sample data back, or starts over from the welcome screen for a clean recording.

## What is mocked

- **Photo analysis.** No AI is called and no photo leaves the device. `analyzePhotos()` in `src/lib/analyze.ts` returns realistic, varied results in the final JSON shape. For the bundled sample pictures the result matches the picture; for uploaded photos it is a stable pseudo-random result per photo.
- **Verification.** The 6-digit code is shown in a fake text-message banner. No SMS is sent.
- **Accounts and data.** Everything is stored in the browser's localStorage. Members, chats, the first spots and past cleanups are invented sample data.
- **Public links.** A cleanup link opens only on the device that created it, because there is no server.
- **Chat.** Messages are local. One scripted reply is added after your first message in each chat so it does not look empty.
- **Sample pictures.** The pictures in `public/photos/` are generated illustrations, not real photos. Swap in real ones by replacing the files (same names) or by reporting a spot with your own photos.
- **Estimate constants.** Every constant in `src/lib/estimate.ts` is an uncalibrated placeholder. Only the pace (bags per person per hour) learns, as a running average over logged cleanups.

## Wiring a real AI later

`analyzePhotos(photos, stretchLengthM)` is the single seam. Replace its body with a POST to one server endpoint (a Cloudflare Worker fits) that picks `gemini | claude | mock` from an env var and returns the same JSON. The prompt rules are in the comment at the top of `src/lib/analyze.ts`.

## Where things are

```
src/
  lib/
    estimate.ts   pure estimate function, named placeholder constants, calibration
    analyze.ts    mock photo analysis (the seam for a real model)
    brief.ts      gear list, safety rule, "how we estimated" steps
    seed.ts       sample cities, members, spots, cleanups, chats
    store.ts      localStorage store and every action
    spots.ts      sorting and distance wording
    types.ts      data model
  components/     map, brief card, buttons, chips, sheets, tab bar
  screens/        one file per screen
public/
  photos/         sample pictures (70 generated illustrations)
  icons/          app icons
  manifest.webmanifest
scripts/          asset generators
```

## Assumptions

- Koh Phangan is the default community. With location allowed, the nearest listed community is preselected; if none is within 150 km you can start a group for your area, which gets five sample spots around your position (those positions are not real beaches).
- Distances are measured from your position when you are within 100 km of the community, otherwise from the community's centre.
- Verification is a required step of setup, because the flow asked for "make a profile, then verify".
- The public page shows first names only, and the photo step asks people to keep faces out.
- Map tiles come from OpenStreetMap and need a connection. Everything else works offline.
