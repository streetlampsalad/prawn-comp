# Prawn Peeling Judging — Spec (v1)

Terms in **bold** are defined in [GLOSSARY.md](file:///C:/Users/Jack/.gemini/antigravity/worktrees/prawn-comp/prawn_peeling_judging_app/GLOSSARY.md). Stack: [ADR 0001](file:///C:/Users/Jack/.gemini/antigravity/worktrees/prawn-comp/prawn_peeling_judging_app/docs/adr/0001-nextjs-vercel-supabase.md) — Next.js on Vercel, Supabase for Postgres, Storage and the **Host**'s login. Built phone-first.

## 1. Access

| Who | How they get in | What they can see |
|---|---|---|
| **Host** | Email magic link, locked to one email address | Everything, including which **Peeler** peeled each **Prawn** |
| **Judge** | **Invite Link** with an unguessable token; no account | Only **Prawn Labels**, **Media**, **Rules** and their own **Scorecard** |

- Invite Links only work during **Judging**. During **Setup** they show "not open yet". During **Closed** they show "Thanks, judging is closed".
- The Host can cancel an Invite Link and generate a new one at any time.

## 2. Competition stages

```mermaid
stateDiagram-v2
    [*] --> Setup
    Setup --> Judging: start (all checks pass)
    Judging --> Setup: only if no Scores saved
    Judging --> Closed: Host closes
    Closed --> Judging: reopen
```

**Checks before Judging can start:**
- At least one Prawn, at least one **Criterion**, and the Rules are written.
- Every Peeler in the Competition has exactly one Prawn and exactly one **Nominated Judge**.

**When Judging starts:**
- Prawn Labels (A, B, C…) are randomly assigned.
- Prawns, Media, Criteria, **Weights** and Rules are locked.

**What stays editable during Judging:**
- Adding **Bonus Judges** or Nominated Judges
- Replacing an unsubmitted judge's details or Invite Link (the nomination moves to the new judge)
- Reopening a submitted Scorecard
- Setting a prawn as **Disqualified**, or a Scorecard as **Excluded**
- Entering a Scorecard on a judge's behalf

## 3. Host flow

### Peelers (family list)
- One family list of Peelers, kept across all years. You pick from it when adding Prawns.

### Creating a Competition
1. **Details**: name and year, plus an optional **Deadline** (shown to judges, never enforced).
2. **Copy from a previous Competition** (optional): copies Criteria, Weights and Rules only.
3. **Criteria**: name, optional description, and Weight (default 1).
4. **Rules**: a page of text that judges must read and confirm before scoring.
5. **Prawns**: choose a Peeler, then upload photos and videos with optional captions.
6. **Judges**:
   - Each judge has a name, an optional phone number, and an optional Nominator.
   - A Peeler can nominate at most one judge, and a judge can have at most one Nominator.
   - A judge without a Nominator is a Bonus Judge.
   - Each judge gets a "Send on WhatsApp" button that opens WhatsApp with an editable message and their link.

### Media handling
- Every uploaded file is renamed, and photo metadata (time taken, phone model, location) is stripped.
- Media is shown only through private links that expire.
- Photos are shrunk before upload. Videos are capped at 50 MB each, with a clear error if too large.

### During Judging (dashboard)
- **Judge Status** for every judge: Not opened / In progress (x of N prawns scored) / Submitted.
- Per-judge actions: copy link, send on WhatsApp, replace link, reopen Scorecard, exclude Scorecard, enter Scorecard yourself (marked "entered by host").
- Per-prawn action: Disqualify, with undo.
- Live **Ranking**, hidden behind a "show results" toggle so you don't spoil it for yourself.
- Storage used, shown against the 1 GB free-tier limit.

### Results
- **Ranking table** with one row per prawn: place, Prawn Label, Peeler, **Final Score**, **Top Pick** count, and each judge's **Judge Total**.
- **Per-prawn detail**: every judge's Scores for each Criterion, plus their comments.
- **Notes on the table**: which Scorecards were excluded, which were entered by you, and which prawns were disqualified.
- **Delete Competition**: removes the Competition and all its Media.

## 4. Judge flow

1. **Welcome**: greeted by name, with the Deadline shown if one is set.
2. **Rules**: read them, then tick "I've read the rules" to continue.
3. **Scoring**:
   - Prawns appear one at a time, in a shuffled order unique to each judge. Labels stay fixed (Prawn C is Prawn C for everyone).
   - Each prawn shows its Media, which can be viewed full-screen and zoomed.
   - For each Criterion, the judge taps a whole number from 1 to 10.
   - Each prawn has an optional comment box.
   - Everything saves automatically, so the judge can close the link and come back later.
4. **Review screen**:
   - Every prawn is listed with the judge's Judge Total and the order those totals imply. Tap any prawn to go back and edit.
   - **Top Pick** is the prawn with the highest Judge Total. If two or more prawns tie for highest, the judge must choose between them.
   - Changing a score that breaks or changes the tie clears that choice.
5. **Submit**: only possible when every prawn has a Score for every Criterion, and any Top Pick tie has been resolved. Submitting locks the Scorecard.

## 5. Results calculation

```
Judge Total(judge, prawn) = Σ over criteria ( Score × Weight )
Final Score(prawn)        = average of Judge Total over submitted, non-excluded Scorecards
```

- Only submitted, non-excluded Scorecards count. Unfinished drafts are ignored.
- Bonus Judges count exactly the same as Nominated Judges.
- Disqualified prawns are left out of the Ranking, but their scores are kept.
- **Tie-break**: the prawn with more Top Picks from counted Scorecards ranks higher. If still tied, the prawns share the place. _(Amended by [SPEC-v5](./SPEC-v5.md): the Host can now settle a Shared Place with a **Host Tie-break**.)_

## 6. Out of scope for v1

- **Reveal**: a full-screen, last-to-first countdown for screen-sharing with the family. This comes next. _(Now specified in [SPEC-v5](./SPEC-v5.md).)_
- An all-time leaderboard across years. The lasting Peeler list makes this possible later.
- Judges seeing results after the Competition closes.
- Any emails or notifications sent by the app. You send everything via WhatsApp.
