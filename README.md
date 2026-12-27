# Holdfast

**Reads new food recalls, checks a small kitchen's deliveries, dishes and batches for affected products, and puts the stock on hold until a person makes a decision.**

[Open the live app](https://holdfast.teddysteven-g.workers.dev) · [Try to break it](https://holdfast.teddysteven-g.workers.dev/test) · [Watch the demo video](https://youtu.be/k8w0LxhqEn0) (3 minutes)

![The start page: three deliveries on hold and one that needs a check, on a shelf behind clear strips](docs/holds.png)

A recall notice might name a factory, a flavor and a lot code. But a café owner needs to know which bag on the shelf matches that notice, and which cookies were made with it. Holdfast searches for those connections automatically and shows the exact line in the notice that supports each finding.

- It reads recalls from openFDA and the U.S. FDA, then compares them with the products received by the kitchen.
- It puts a product on hold when the product and its code match. If information is missing, it asks for a photo of the label.
- It traces held ingredients through recipes to the dishes on the menu and the batches already made.
- When the FDA updates a recall, it reopens the case and keeps the existing holds in place.

The recalls are real. Larkspur Café & Bakery, its deliveries and its recipes are fictional. Holdfast is not connected to the FDA.

## Try it in three minutes

1. **See how a recall changes over time.** Open the [Rize chocolate recall](https://holdfast.teddysteven-g.workers.dev/recall/35). The FDA first announced undeclared milk, then added wheat and soy two days later. You'll see the quote from the notice, what changed, the two dishes and two batches affected, and, under "How this was decided", every saved step, including which model answered and how long it took.
2. **End a hold.** Press "Decide about this delivery". This is the only way to end a hold. All visitors share one demo café, so your decision is reset after an hour.
3. **Check a label.** Go to [Check a label](https://holdfast.teddysteven-g.workers.dev/label) and choose [this made-up sample label](docs/sample-label.png), or enter `DEC 21 2026`.
4. **Break it.** [Try to break it](https://holdfast.teddysteven-g.workers.dev/test) gives you six buttons, each designed to break a real run of the same code: no Google, no AI at all, a crash in the middle, the same recall twice, an order hidden in the notice, and a dead data feed.

**Visitors from the EU, the EEA, the UK and Switzerland:** Google's terms don't allow its free AI in these regions. You can still read every saved result, enter label codes and make decisions. The only test you can run is "Switch off every AI".

## How it works

![Diagram: recalls go through a watcher into one case, then one run with a Reader, a Judge and a Challenger. Fixed rules decide hold, check or no match, and only a person ends a hold](docs/architecture.png)

| Who | Works from | Does | Powered by |
|---|---|---|---|
| Watcher | openFDA and FDA announcements | Saves each version of a notice and closes the ones that share no word with a delivery | Code, every 30 minutes |
| Comparer | The old and the new notice | Figures out which deliveries could be affected by a changed recall | Code |
| **Reader** | The notice | Extracts products, codes and hazards. Anything not stated word for word in the notice is left out | Gemini 3.5 Flash-Lite |
| Matcher | The Reader's list and the notice | Selects the deliveries worth checking | Code |
| **Judge** | The Reader's list | Is this the same product? Gives its answer as probabilities | Gemini Decision 2 |
| **Challenger** | The notice itself, not the list | Looks for reasons the Judge might be wrong | Gemini Decision 2 |
| Rules | Both opinions, the codes and the dates | Make the final decision: hold, check or no match found | Code |
| **Label reader** | A photo of a label | Reads the code. It can add a hold, but can never clear one | Gemini 3.5 Flash-Lite |

Three design choices shape everything else:

**Agents give opinions, rules make decisions.** The AI only answers the question "is this the same product?". When I asked whether a delivery was *covered*, it kept answering that the lot code was missing, even though code handles the lot comparison. Changing that one question raised the practice score from 37 to 49 of 60.

**The two opinions are based on different information.** If the Reader misses a line, the Judge won't see it either. The Challenger, however, reads the original notice and can still catch it.

**When there's doubt, a person decides.**

| Judge | Challenger | Code on the delivery | Result |
|---|---|---|---|
| Neither says "no match" | | is in the notice | **Hold** |
| Match | Match or unsure | the notice covers every code | **Hold** |
| Match | Match or unsure | not known | **Check:** photograph the label |
| Match | Match or unsure | same kind of code, not listed | No match found |
| No match | No match | is in the notice after all | **Check:** compare the two |
| No match | No match | is not in the notice | No match found |
| Anything else | | | **Check** |

The complete rules are in [`lib/rules.ts`](lib/rules.ts). This repository also includes 43 tests covering these rules and changed recalls.

### State and memory

Each recall runs as a separate [Cloudflare Workflow](workflows/recall.ts). Every step's result is saved, so if a run gets interrupted, it can pick up where it left off.

The database (D1) stores every version of a notice, the case for each version, the findings, label codes, decisions made by people, and a trace showing who said what.

When a recall gets a new version, Holdfast opens a new case and links it to the previous one. The existing holds are copied in the same database call, so there's no moment when they're missing.

## When something breaks

| What goes wrong | What happens | Try it |
|---|---|---|
| Google is down or has reached its limit | Three open models on Groq take over, one after another | Switch off Google |
| No AI answers | The case is marked as stopped. Deliveries with two words appearing together in one line of the notice are sent to a person | Switch off every AI |
| A run stops halfway through | It resumes from the last saved step. If a run has been quiet for ten minutes, it is woken up | Cut the run off halfway |
| The same recall arrives twice | It creates one case, one run and one hold | Send the recall twice |
| The notice contains instructions for the AI | The text is treated as data. Every delivery whose full name appears in one line of the notice is checked, regardless of what the Reader listed | Hide an order in the notice |
| openFDA is down | The page shows how old the data is. Other recalls continue, and missed days are read later | Take the feed down |
| A model leaves out the dates | Code catches the missing dates and asks the next model. If that fails too, the dates are marked as "not read" and sent to a person for review | |
| A photo can't be read | The app asks for a closer photo or for the code to be entered manually | Check a label |
| A code looks like a recalled one (`B07` and `BO7`) | It is never cleared, even if a person confirms it | |

## What I measured

I tested 60 pairs, each containing a real recall and an invented delivery that the app had never seen before. In 30 pairs, the recall covers or may cover the delivery. In the other 30, it does not. I froze the rules before testing, ran all pairs **once** on December 26, 2026, and have not changed anything in `lib/` since.

| | Recalls missed | Held for nothing | Other mistakes | Exactly right |
|---|---|---|---|---|
| **Holdfast** | **1 of 30** | **0 of 30** | 13 of 60 | **46 of 60** |
| Matching words, no AI | 8 of 30 | 15 of 30 | 11 of 60 | 26 of 60 |
| Matching words and codes, no AI | 13 of 30 | 1 of 30 | 10 of 60 | 36 of 60 |

- **The one it missed:** raw shrimp sold under a store brand that the notice does not name. Only the barcode indicates that it may be recalled, and Holdfast does not compare barcodes yet.
- **The other 13 mistakes:** in 12 cases, the notice already contains the answer, but Holdfast asked a person to check. In one case, it held a delivery when it should have asked a person to look first.
- **Weakest spot:** lot codes inside a printed range. It got 2 of 6 right. The other four were sent to a person.
- **Speed in that run:** the median time was 3.7 seconds to read a notice and 0.6 seconds to get both opinions on a delivery.
- **Practice pairs:** I improved the app using 60 other pairs, and it gets 54 of those right. Since the app had already practiced on them, 46 is the fair number to report.
- **Who wrote the answers:** an AI assistant created the pairs and their correct answers from the notices. A second assistant labelled them without seeing those answers. They agreed on 59 of 60. The one they disagreed on was the shrimp, which still counts as a miss. No food safety expert has checked these answers.

Everything is available in [`measure/`](measure): the pairs, the script and the saved answers from each run. You can run the two baselines without a key:

```
node measure/run.ts heldout --baseline
```

## What it never does alone

- It never releases food, even when a notice changes or disappears.
- It never treats missing information as "no match".
- It never claims that food is safe. The strongest statement it makes is that no match was found in the records it was given. That's why nothing in the app is green.
- It never hides a run that has stopped.
- It never contacts a customer or supplier.

People choose from a fixed set of reasons when making decisions, so nobody can add arbitrary text to the public demo. Label photos are sent to Google's Gemini and are not stored by the app.

## Limits you should know

- **One fictional café, no sign-in.** Anyone who opens the demo can make decisions. A real kitchen would need accounts and its own delivery list first.
- **FDA announcements are collected from a computer** using `npm run collect`. The FDA's website blocks requests from Cloudflare's network, and I did not try to work around that. openFDA is read automatically, but its data can be delayed. Across 760 food records from June to December 2026, the median time between the start of a recall and its report was 35 days.
- **No meat or poultry.** Those recalls come from the U.S. Department of Agriculture, whose feed refused my requests.
- **No barcodes. Lot code ranges are sent to a person for review.**
- **Label reading has only been tested on made-up labels,** not real packaging.
- **Free limits.** The demo automatically opens at most 40 recalls a day. All visitors share a limit of 60 practice runs and 50 photos a day.

### From one kitchen to many

A recall notice is read once, using one to three AI requests. After that, each delivery sharing a word with the notice needs two short requests of about 0.3 seconds each. The free allowance for these requests is 10,000 a day, or roughly 5,000 delivery checks.

A second kitchen could reuse the same notice reading and add only its own delivery checks. To support that, the findings, labels and decisions would need a kitchen number, along with sign-in.

## Run it yourself

You'll need [Node.js](https://nodejs.org) 24 or newer (tested with 25). You don't need an account to run Holdfast on your computer.

```
npm install
cp .env.example .env.local
npm run dev
```

Add a [Gemini key](https://aistudio.google.com/apikey) and, for the backup, a [Groq key](https://console.groq.com/keys) to `.env.local`. Both are free.

The app also runs without keys. After about a minute, each case is marked as stopped and lists the deliveries a person should check.

Open http://localhost:3000. The database starts empty, so you'll need to give it a recall (on Windows, use Git Bash for this):

```
curl -X POST http://localhost:3000/api/cases -H "content-type: application/json" -d "{\"url\":\"https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/rize-hope-recalls-three-chocolate-bar-flavors-because-undeclared-milk\"}"
```

To run the half-hourly check manually, open `http://localhost:3000/cdn-cgi/handler/scheduled?cron=*/30+*+*+*+*` a few times. The first time, it reads openFDA. After that it sorts the recalls and opens a case.

| Command | What it does |
|---|---|
| `npm test` | Runs the 43 tests |
| `npm run typecheck` | Checks the types |
| `npm run collect` | Reads new FDA announcements and saves them to the live database |
| `npm run deploy` | Puts it online |

**Your own copy online:** Create a free Cloudflare account, then create two databases with `npx wrangler d1 create holdfast` and `npx wrangler d1 create holdfast-practice`. Add their ids to `wrangler.jsonc`, run `npm run deploy`, and then add your keys with `npx wrangler secret put GEMINI_API_KEY` and `npx wrangler secret put GROQ_API_KEY`.

For a real kitchen, set `DEMO_RESET_MINUTES` to `""` so decisions are kept.

## Where things are

| Path | What |
|---|---|
| `worker.ts` | The web requests and the half-hourly check |
| `workflows/recall.ts` | One recall from start to finish |
| `lib/agents.ts`, `lib/ai.ts` | The agents and their instructions. The only file that talks to an AI provider |
| `lib/rules.ts` | Every decision: codes, dates, hold, check, no match, dishes and batches |
| `lib/changes.ts`, `lib/cases.ts` | Changed recalls, one case per notice, waking lost runs |
| `lib/watch.ts`, `lib/openfda.ts`, `lib/notice.ts` | Reading the two sources |
| `lib/labels.ts`, `lib/people.ts` | Label codes and human decisions |
| `lib/practice.ts`, `lib/drills.ts` | The six ways to break it, on a database of their own |
| `lib/bakery.ts` | The invented café |
| `public/` | The screens, in plain HTML, CSS and JavaScript |
| `measure/` | The measurement |
| `art/` | The code that draws the food pictures |

## What is new here, and what is not

Matching recalls against a stock list is not new. [RecallWhy](https://github.com/mikey92/recallwhy) does this for shops using several agents and an auditor. [Numeline](https://apps.apple.com/app/id6758400953) also checks scanned lot codes for kitchens. Reading label photos and quoting evidence are not new ideas either.

But two things are missing from the descriptions of the nine open projects and four products I compared for this hackathon. I used their descriptions only. I did not run any of them.

1. **Following a recall through to batches that have already been made.** Holdfast traces an affected ingredient through recipes, including recipes used inside other recipes. [FoodDocs](https://www.fooddocs.com/food-traceability) and [Lot-Tracker](https://apps.apple.com/us/app/lot-tracker/id6477227204) link ingredients to batches or recipes, but do not mention reading recall notices.
2. **A closed case reopens when the notice changes,** while every existing hold stays in place.

## Credits

All code, prompts and pictures were made for the Zyrelyx Global AI Hackathon in December 2026.

- **Data:** [openFDA](https://open.fda.gov) and [FDA recall announcements](https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts)
- **AI:** Gemini 3.5 Flash-Lite and Gemini Decision 2 by Google. Backup: gpt-oss-120b, gpt-oss-20b and qwen3.8-27b at Groq
- **Hosting:** Cloudflare Workers, Workflows and D1
- **Typeface:** [Geist](https://github.com/vercel/geist-font), SIL Open Font License, in `public/fonts`
- **Icons:** [Phosphor Icons](https://phosphoricons.com), MIT license
- **Tools:** TypeScript and Wrangler. The app itself uses no other packages
- **Demo video:** made with [Unveo](https://unveo.dev), MIT license. Its icons come from [Lucide](https://lucide.dev), ISC license, and [Tabler](https://tabler.io/icons), MIT license. The voice is my own, cleaned with [RNNoise](https://github.com/xiph/rnnoise), BSD license
