# EVE industry tools

Three EVE Online industry calculators that run entirely in your browser. They are ported from [Triff.Tools](https://github.com/NarcisussX/Triff.Tools-Source) by NarcisussX, which has shut down.

**Use them here: <https://thelleve.github.io/industry-tools/>**

- **Reactions:** profit for every reaction formula at any number of runs, buying the intermediates or making them, with job fees, taxes and material rigs.
- **Planetary industry:** name a system, or pick your planet types by hand, to see what they can make, what you would have to buy in, and the profit. For a system, it also plans what to make on each planet. Add `?system=Jita` to the address to link straight to a system.
- **Ore reprocessing:** the cheapest or smallest load of compressed ore that covers the minerals you need.

## What they can't see

- Reactions: job time, so there is no ISK per hour. Type in your system's cost index yourself.
- Planetary industry: customs office tax, and how much your planets yield. The colony plan assumes every planet yields the same until you type in your own figures. It doesn't check that the buildings fit your command center, and it only plans P1 and the P2 that one planet can make alone.
- Ore reprocessing: costs use the cheapest 5% on sale, so buying more than that costs more than shown. The page then says "At least" and marks those ores. Plans at "Highest buy" assume your own buy orders fill. Reprocessing tax is not included.

## What changed from Triff.Tools

The maths is tested against the original code's results. These differences are deliberate:

**All three**
- Settings are saved in your browser, not in an account.
- An item nobody is trading shows "No price". Reactions counted it as free, and ore plans gave it a huge made-up cost.

**Planetary industry**
- Naming a system picks its planet types. Shattered and Scorched Barren planets are left out, as they can't have a colony.
- P1 profits that came from buying a P1 and selling it again are left blank.
- The colony plan is new.

**Reactions**
- You choose the number of runs. Triff worked out a single run, which made chains look worse because most of each intermediate batch was wasted.
- An intermediate needed in two places is made in one job.
- Materials are rounded the way the game does it: once per job, and never below one per run.
- The eight unrefined mineral formulas are included.
- The structure choice is gone. Between an Athanor and a Tatara, it only changed job time, which was never shown.

**Ore reprocessing**
- Yields and volumes come from current game data. Eight of the 28 ores were out of date. For example, Crokite was missing its Nocxium.
- II, III and IV-Grade ores can be used. The 0-Grade ores are left out.
- Plans never use more ore than the hub has on sale. When one grade or ore runs out, the plan moves on to the next best. Choose "Highest buy" to plan with buy orders, which have no such limit.
- Ore costing more than twice the minerals it refines into is left out, even if that leaves the plan short. "Pay at most" changes the limit.
- At "Highest buy", ore whose best buy order pays under 40% of its mineral value is left out, as nobody is likely to sell at that price.
- Amounts can be written as "1 000 000", "500k" or "1.5m". Refine rates over 100% are refused.
- If nothing you allow makes one mineral, the rest of the plan is still worked out properly.
- The "avg_price" option is gone. It had no data behind it.

## Where the data comes from

- **Prices:** [Fuzzwork](https://market.fuzzwork.co.uk/), or [ESI](https://developers.eveonline.com/), EVE's public API, if Fuzzwork is down. Job fees use ESI's adjusted prices.
- **Recipes, and the planets in each system:** `data/`, built from [EVE's static data](https://developers.eveonline.com/static-data) by `scripts/build-data.mjs` and refreshed weekly.
- **Which planets have which resources:** a table in `calc/pi.js`, because the static data doesn't say.

## Changing it

There is no build step and nothing to install. You need Node 22 or later for the tests.

```
npm run serve    # then open http://localhost:8080
npm test
npm run data     # rebuild data/ from the current static data
```

`calc/` holds the maths, `lib/` the shared code, and each tool has its own folder. Pushing to `main` runs the tests and then updates the site.

GitHub pauses the weekly refresh if the repository sees no activity for 60 days. The date at the bottom of each page shows how old the recipes are.

## Licence

GPL-3.0-or-later, the same as Triff.Tools. See `LICENSE`. `vendor/solver.js` is [javascript-lp-solver](https://github.com/JWally/jsLPSolver) 0.4.24, in the public domain.

EVE Online and the EVE logo are the registered trademarks of CCP hf. All rights are reserved worldwide. This is a fan-made tool. CCP hf. does not endorse it and is not affiliated with it.
