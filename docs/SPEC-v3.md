# Prawn Peeling Judging — Spec (v3): Feedback & Polish

Builds on [SPEC-v2.md](./SPEC-v2.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Decisions: [ADR 0001](./adr/0001-nextjs-vercel-supabase.md) (stack), [ADR 0002](./adr/0002-gemini-ai-judge.md) (AI Judge on Gemini). Where this spec contradicts v2, this spec wins.

## Problem Statement

After setting up the 2026 **Competition** and testing it end to end, the **Host** found that:

- The **Welcome Banner** is cropped to a thin landscape strip. The Host's banner is a portrait phone image (about 1696×2528, roughly 2:3), so most of it gets cut off.
- The WhatsApp invite shows the year twice (e.g. "Family Prawn Peeling 2026 (2026)"). It also doesn't explain to **Judges** that judging now happens on a website, not by looking at photos sent in the chat. The same doubled year appears on the judge welcome screen and on the host dashboard.
- The app looks plain. The Host wants the rounded, friendly Comfortaa font. (The app currently shows Arial because of a leftover stylesheet override, not the intended Geist.)
- When a judge moves from one **Prawn** to the next, the page stays scrolled to the bottom (where the Previous/Next buttons are). It's hard to tell the prawn has changed, and the judge has to scroll back up to the **Media**.
- There's nowhere to record which **Peeler** won in previous years.
- Most **AI Verdict** runs failed. The Host suspected Gemini credits had run out. The investigation (see Further Notes) found the failures were mostly Gemini being temporarily overloaded, plus one rate limit and one model that doesn't work with this key. Our error messages made it look like a credit problem.
- The **Starter Set** **Rules** wording needs a refresh.

## Solution

1. The Welcome Banner shows the whole image at its natural aspect ratio, portrait or landscape, without cropping. Its height is capped so the Rules are still a short scroll away.
2. One shared rule formats the Competition's display name: the name exactly as the Host typed it, with the year added in front only if the name doesn't already contain it. The WhatsApp invite, the judge welcome screen and the host dashboard all use it. The default WhatsApp message is rewritten to introduce the new website judging process.
3. The whole app uses Comfortaa.
4. Every time a judge changes prawn, or opens Review, the page jumps back up to the prawn header and Media.
5. The Host can record **Past Wins** (years) for each Peeler on the host dashboard. Each year can have only one winner.
6. AI Verdict runs retry on their own when Gemini is busy or briefly rate-limited. Failures show accurate plain-English advice. The raw Gemini error is stored for diagnosis. The model picker warns about a model that failed the last time it was used in this Competition.
7. The Starter Set Rules use the Host's new wording.

## User Stories

### Welcome Banner

1. As a Host, I want to upload a portrait Welcome Banner (about 2:3), so that it suits judges who open their Invite Link on a phone.
2. As a Host, I want the banner shown whole, without cropping, so that any text, faces or artwork in it stay intact.
3. As a Host, I want the banner to work at slightly different sizes and ratios (portrait, square or landscape), so that I don't have to export it at exact pixel dimensions.
4. As a Judge, I want to see the whole banner when I open my Invite Link, so that I get the sense of occasion the Host intended.
5. As a Judge on a phone, I want the banner capped at most of the screen height, so that I can still reach the Rules and the "I've read the rules" checkbox with a short scroll.
6. As a Judge on a wide screen, I want the banner to stay within the content column, so that it doesn't become huge or pixelated.
7. As a Host, I want the banner preview in Setup to show the same uncropped framing as judges will see, so that I know what they'll get.
8. As a Judge, I want any space around a banner that is narrower than the column to be filled neatly (the existing dark background), so that it looks intentional.

### Competition name & WhatsApp invite

9. As a Host, I want the Competition name shown exactly as I typed it, so that the year doesn't appear twice when my name already includes it.
10. As a Host whose Competition name doesn't include the year, I want the year added in front (e.g. "the 2026 Bares Family Prawn Peeling Competition"), so that judges still know which year it is.
11. As a Judge, I want the welcome screen badge to show the Competition name without a doubled year, so that it reads naturally.
12. As a Host, I want my dashboard's Competition lists and the copy-from-previous picker to use the same name formatting, so that it's consistent everywhere.
13. As a Host, I want the default WhatsApp message to greet the Judge by name and confirm they're an official Judge for this Competition, so that the invite feels personal.
14. As a Host, I want the message to explain that judging is now on a website I built, so that judges understand why they're getting a link instead of photos in the chat.
15. As a Host, I want the message to say judges score each prawn 1–10 on each criterion and should add comments, so that they know what to expect before tapping.
16. As a Host, I want the message to end with a clear "tap the link below" call to action followed by the Invite Link, so that judges know what to do.
17. As a Host who has set a **Deadline**, I want the existing optional Deadline line kept just above the link, so that judges know when to finish.
18. As a Host, I want to still be able to edit the message in the WhatsApp modal before sending, so that I can personalise it for each Judge.

### Font

19. As a Judge, I want the app in the friendly, rounded Comfortaa font, so that it matches the fun family tone.
20. As a Host, I want Comfortaa on the host dashboard, Competition detail, results, scorecards and **Reveal** too, so that the whole app looks consistent.
21. As a Host, I want the font to load quickly with no flash of a fallback font, so that the first impression is polished.
22. As a Host, I want any monospace or code-style text left as it is, so that tabular or code-like values stay readable.

### Scroll on prawn switch

23. As a Judge, I want the page to jump back to the top of the prawn (its header and Media) when I tap Next Prawn, so that I can clearly see I've moved to a new prawn.
24. As a Judge, I want the same when I tap Previous Prawn, so that going back works the same way.
25. As a Judge, I want the same when I tap a prawn in the stepper pills, so that jumping straight to a prawn lands me at its Media.
26. As a Judge, I want the same when I tap a prawn in the Review list, so that I land at that prawn's Media to rescore it.
27. As a Judge, I want the page to jump to the top when I open Review ("Check Scores & Pick Winner" or the Review pill), so that I start at the top of my leaderboard.
28. As a Judge, I want the jump to be a quick smooth scroll, so that it feels natural.
29. As a Judge who has reduced motion turned on, I want the jump to be instant, so that it doesn't make me uncomfortable.
30. As a Judge, I want the top of the prawn to stay visible below anything pinned to the top of the screen, so that the Prawn Label isn't hidden.
31. As a Judge, I want the page not to jump while I'm just tapping Scores or typing a comment, so that my place isn't lost.

### Past Wins

32. As a Host, I want to add one or more Past Win years to a Peeler, so that the app keeps a record of who won in previous years.
33. As a Host, I want to see each Peeler's Past Wins next to their name in the Peelers list (e.g. "Kate 🏆 2019, 2023"), so that I can see the history at a glance.
34. As a Host, I want Past Wins listed oldest to newest, so that they're easy to read.
35. As a Host, I want to remove a Past Win I entered by mistake, so that the record stays correct.
36. As a Host, I want the app to reject a year that isn't a 4-digit year or is in the future, so that mistakes don't get saved.
37. As a Host, I want the app to stop me adding the same year to a Peeler twice, so that there are no duplicates.
38. As a Host, I want the app to stop me adding a year that's already recorded for another Peeler, with a message naming the current holder, so that every year has only one winner and I don't overwrite a correct record by accident.
39. As a Host, I want a Peeler's Past Wins removed when I remove that Peeler, so that no orphaned records are left behind.
40. As a Host, I want to add a year whether or not there was a Competition in the app that year, so that I can record wins from before the app existed.
41. As a Host, I want winners of Competitions run in the app not to be added automatically, so that I decide what counts as a Past Win (for example after a disqualification).
42. As a Judge, I must never see Past Wins anywhere, so that judging stays blind.
43. As a Host, I want the AI Judge never to receive Past Wins, so that its verdict stays blind too.
44. As a Host, I want clear feedback while a Past Win is saving or being removed, consistent with the rest of the app, so that I know my tap registered.

### AI Judge reliability

45. As a Host, I want an AI Verdict run to retry on its own when Gemini says it's busy (high demand / overloaded / unavailable), so that a brief Google capacity spike doesn't fail my run.
46. As a Host, I want those retries limited (up to 3 attempts in total, roughly 30 seconds with growing, slightly randomised gaps), so that a run doesn't hang for ages.
47. As a Host, I want a run that hits a rate limit (429) to wait briefly and retry once, so that a short per-minute limit doesn't fail the run.
48. As a Host, I want retries to reuse the Media already uploaded to Gemini, so that a retry doesn't re-upload large videos and make rate limits worse.
49. As a Host, I want the run to keep showing as running while it retries, so that I don't start a duplicate.
50. As a Host, when a run fails because Gemini is busy, I want to be told "Gemini is busy right now (not a credit issue) — try again in a minute or pick another model", so that I don't wrongly think my credits ran out.
51. As a Host, when a run fails because of a rate limit, I want to be told it was too many requests and to wait a minute, so that I know waiting will fix it.
52. As a Host, when the chosen model rejects the request, I want to be told the model didn't accept it and to try a Flash model, so that I can recover quickly.
53. As a Host, when the key is missing, invalid or not allowed, I want the existing clear guidance, so that I can fix my setup.
54. As a Host, I want errors classified by Gemini's actual status code or status name, not loose text matches, so that the advice is accurate.
55. As a Host debugging a failure later, I want the raw Gemini error (code, status and original message) stored with the AI Verdict, so that I don't have to guess what happened.
56. As a Host, I want a warning next to a model in the picker if its most recent run in this Competition failed, so that I can avoid models that don't work with my key.
57. As a Host, I want warned models still selectable, so that I can try again if I believe the problem is fixed.
58. As a Host, I want the model list to stay live from Gemini (per ADR 0002), so that new models still appear without code changes.
59. As a Host, I want the AI Judge never to switch to a different model on its own, so that the model I pick is the one that runs.

### Starter Set Rules

60. As a Host creating a new Competition, I want the Starter Set Rules to read: "🦐 Welcome, Judge! Score each prawn 1–10 for each of the key criteria. You don't know who peeled which prawn, so there's no favouritism here! Look at the photos and videos closely, leave a cheeky comment. Have fun!", so that judges get a short, friendly briefing.
61. As a Host, I want existing Competitions to keep their current Rules, so that Rules locked during Judging are never changed behind my back.
62. As a Host copying setup from a previous Competition, I want the copied Rules to still replace the Starter Set, so that copying keeps working as it does now.

## Implementation Decisions

### Welcome Banner
- The judge welcome screen and the host Setup preview render the banner full width at its natural aspect ratio, uncropped (contain, not cover). It is capped at about 70% of the viewport height on the judge screen (smaller in the host preview). Any space left over is letterboxed on the existing dark background.
- There are no fixed pixel sizes. Any image ratio works. The existing client-side photo sanitising and shrinking (max 1600px longest side, metadata stripped, re-encoded as JPEG) is unchanged; a 1696×2528 upload becomes about 1073×1600, which is plenty for phones.
- No schema change.

### Competition display name
- Add a pure domain function that formats a Competition's display name from its name and year. If the name already contains the year as a whole 4-digit number, return the name unchanged; otherwise return "{year} {name}".
- The WhatsApp message, the judge welcome badge and the host dashboard's Competition lists (including the copy-from-previous picker) use this function and stop adding "(year)".
- The WhatsApp message puts "the" in front of the display name ("an official Judge for the Family Prawn Peeling 2026").

### Default Competition name
- The Create Competition form pre-fills the name as "{year} Bares Family Prawn Peeling Competition" (currently "Family Prawn Peeling {year}"). The Host can still edit it. Existing Competitions, including the live "Family Prawn Peeling 2026", are never renamed.

### WhatsApp default message
- The existing default-message builder in the domain module is rewritten to produce exactly the template below, with blank lines as shown. The optional Deadline line appears only when a Deadline is set. Its date format (en-AU, e.g. "25 Dec 2026") is unchanged.

  ```
  G'day {Judge name}! 🦐🎉

  You're an official Judge for the {display name} 🏆

  Judging looks a little different this year, I've built a website to cast your votes. Select a rating out of 1-10 for each of the key criteria and don't forget to add some comments!

  ⏰ Try to get your scores in by {deadline}!

  Tap the link below to start your judging.
  {Invite Link}
  ```
- The WhatsApp modal still pre-fills this text and lets the Host edit it. The wa.me URL builder is unchanged.
- The message uses the Host's own words ("rating", "votes"). That's acceptable for judge-facing copy; the glossary terms (**Score**) still apply in the UI and code.

### Font
- Load Comfortaa through Next.js's Google font loader in the root layout (Latin subset, the weights the app uses, up to 700, with font-display swap behaviour). Expose it as the app's sans font variable and map the theme's sans font to it.
- Remove the leftover `body` Arial font-family override and the unused Geist sans font. Keep the monospace font as it is.
- Comfortaa's heaviest weight is 700, so anything styled extra-bold (e.g. the Prawn Label badges) shows at 700. That's accepted, and no restyling is needed.
- Before implementing, read the font guide in the installed Next.js docs (AGENTS.md warns that this Next.js version differs from older ones).

### Scroll on prawn switch
- In the judge workflow, whenever the active prawn index or the view mode (prawn / review) changes after the first render, scroll the top of the prawn section (the stepper pills, prawn header and Media) to the top of the viewport.
- Use smooth scrolling, or instant scrolling when the user prefers reduced motion. Don't scroll on the first render, or when Scores, comments or the Top Pick change.
- All triggers (Previous, Next, stepper pills, Review list rows, Check Scores, Review pill) go through the same state change, so one effect covers them all.

### Past Wins
- New table for Past Wins: id, peeler id (foreign key to peelers, cascade delete), year (integer), created at.
- Constraints: year is 4 digits and not later than the current year; **year is unique across the whole table** (one winner per year), which also covers duplicates within one Peeler.
- Row-level security follows the existing Peeler tables (Host-only read/write). No access through judge token RPCs, and nothing added to any judge or AI Judge payload.
- New Host server actions: add a Past Win (peeler id, year) and remove a Past Win (id). These validate input with a pure domain function, which returns field errors for a non-numeric, out-of-range or future year. A unique-constraint clash on add is turned into "{year} is already recorded as {holder}'s win — remove it from {holder} first."
- The host dashboard loads Past Wins with the Peelers. The Peelers manager shows each Peeler's wins sorted ascending, next to their name, with a compact year input to add and a remove control on each year. Use the existing pending-button feedback.
- Past Wins are separate from in-app Competitions and results. Nothing is created automatically when a Competition closes.

### AI Judge reliability
- Add a pure error classifier in the Gemini adapter. It maps an unknown error to a category: `busy` (HTTP 500/503, status UNAVAILABLE/INTERNAL, or "high demand"/"overloaded"), `rate_limited` (429 / RESOURCE_EXHAUSTED), `model_rejected` (the model refused or couldn't process the request, e.g. 400/404 or a generic failed interaction status), `auth` (missing, invalid or forbidden key) or `unknown`. It also pulls out a numeric code, a status string and the raw message. Classification uses structured fields (status code, status name) first, and only falls back to tightly scoped message matching.
- Rewrite the plain-English formatter on top of the classifier, with the wording from the user stories. The `rate_limited` wording must not mention credits or quota running out.
- Retry policy in the verdict generation job: on `busy`, up to 3 attempts in total with exponential backoff and jitter (about 5s, then about 15s); on `rate_limited`, one retry after about 20s; never retry other categories. Retries reuse the Gemini file URIs already uploaded for the run. The whole retry budget must fit inside the existing 4-minute stale-run window, and the verdict stays `running` throughout.
- Make sure the background job's route or page sets a function max duration large enough for uploads, polling and retries.
- Schema: add nullable columns to AI Verdicts for the raw error code, the raw error status and the raw error message (keeping the existing friendly `error_message`). Optionally add an attempts count.
- Model picker: for each model, check whether this Competition's most recent AI Verdict with that model failed. If so, show a small "Failed last time: {friendly reason}" warning next to it. The model can still be selected. The list is still fetched live from Gemini.
- No automatic switch to a different model.

### Starter Set Rules
- Replace the Starter Set Rules text with the Host's wording exactly as given in story 60 (en dash in "1–10"). The criteria are unchanged.
- No data migration. Existing Competitions (including the current "Family Prawn Peeling 2026", which is in Judging) keep their Rules.

## Testing Decisions

- Good tests check behaviour you can see from outside (inputs → outputs, or action → stored result and returned error), not internal details.
- **Domain module (main test layer, existing Vitest suite):**
  - Display-name function: a name containing the year comes back unchanged; a name without the year gets the year in front; a year-like substring inside a longer number doesn't count as the year.
  - Default WhatsApp message: an exact-string match for the template, with and without a Deadline; it never contains the year twice for a name that includes the year. (Update the existing WhatsApp message test.)
  - Past Win validation: valid year accepted; non-numeric, 3-digit/5-digit and future years rejected, with field errors.
  - Starter Set: the rules equal the new text exactly. (Update the existing Starter Set test, which currently checks for "Welcome, Judge!"; still true.)
- **Gemini adapter (new tests for its pure parts):**
  - The error classifier, fed representative error shapes: SDK errors with status 500/503/429/400/403, interaction failure payloads, the actual stored messages from the failed runs ("The model is currently experiencing high demand…", "There was a problem processing your request. You will not be charged.") and plain strings.
  - The friendly formatter for each category.
  - The retry policy as a pure decision (category + attempt number → retry with delay, or stop), so backoff can be tested without timers or network calls.
- **Database:** a migration check that the global year uniqueness constraint and the cascade delete work. A manual check in Supabase is acceptable if no database test harness exists.
- **Manual checks:** portrait and landscape banners on a phone-sized viewport; Comfortaa rendering on judge and host screens; scroll-to-top for every prawn-switch trigger, including with reduced motion on.
- Prior art: the existing domain tests for the Starter Set, the WhatsApp helpers, AI Verdict history and the model picker filter/sort.

## Out of Scope

- Shrinking or trimming videos before sending them to Gemini (a follow-up idea for reducing rate-limit risk).
- Automatically switching to another model when the chosen one fails, or hiding models from the picker.
- Showing Past Wins in the Ranking or anywhere judges can see. _(Amended by [SPEC-v5](./SPEC-v5.md): Past Wins are now shown in the Reveal, still never to judges or the AI Judge.)_
- Automatically recording a Past Win when a Competition closes. _([SPEC-v5](./SPEC-v5.md) adds a one-tap, Host-triggered "Record champion" button; it is still never automatic.)_
- Changing the Rules of existing Competitions.
- Exact-pixel banner requirements or server-side image cropping.
- Changes to the Invite Link itself, or to the judge welcome screen copy beyond the name formatting.

## Further Notes

- **AI Judge investigation, 25 Oct 2026** (read-only, from the AI Verdicts table): 8 runs, all on the 2-prawn test Competition with two ~22MB videos. 4 failed with HTTP 500 "high demand" on gemini-3.8-flash. 2 failed on gemini-4-argon (different days) with a generic "problem processing your request". 1 got a 429 on gemini-3.5-flash after 6 rapid back-to-back runs. 1 succeeded on gemini-3.8-flash. Every run uploaded its Media and created a Gemini interaction, so upload, background execution and timeouts weren't the cause. There's no evidence credits or billing were exhausted. To be certain, check AI Studio → Usage & limits for 17 Oct 2026, around 23:00 UTC.
- The current Competition is named "Family Prawn Peeling 2026" and is deliberately left as is. With the display-name rule its invite reads "official Judge for the Family Prawn Peeling 2026". Only the default name for new Competitions changes.
- Suggested ticket breakdown (each one can be built and tested on its own): (1) Welcome Banner aspect ratio; (2) Competition display name + WhatsApp message + new default name; (3) Comfortaa font; (4) scroll on prawn switch; (5) Past Wins (schema + actions + dashboard UI); (6a) Gemini error classifier + friendly messages + raw error columns; (6b) retry with backoff; (6c) model picker failure warning; (7) Starter Set Rules text.
