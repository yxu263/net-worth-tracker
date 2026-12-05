# Net Worth Tracker

Local-first net worth tracker built with Next.js, TypeScript and Tailwind CSS. It builds to **plain static files** (no server), so it can be hosted free on GitHub Pages and opened from any computer or phone.

```
public repo (this code) --GitHub Actions--> GitHub Pages: https://<you>.github.io/<repo>/
private repo            <-- net-worth-data.json, read/written by the app with your token
Cloudflare Worker       <-- price proxy to Yahoo Finance (browsers cannot call Yahoo directly)
```

## Publish (one-time setup)

1. **Price proxy.** Either option works; the app only needs a URL that answers `<url>?symbol=VTI`.
   - **Netlify** (use this if your network blocks `*.workers.dev`): after step 2, sign in at netlify.com with GitHub -> *Add new site -> Import an existing project* -> pick the app repo -> *Deploy*. `netlify.toml` deploys only `netlify/functions/quote.mjs`. Proxy URL: `https://<site-name>.netlify.app/quote`.
   - **Cloudflare**: *Workers & Pages* -> *Create* -> *Worker*, paste `cloudflare-worker/worker.js`, deploy. Proxy URL: `https://….workers.dev`.

   Both only answer requests from the origins in their `ALLOWED_ORIGINS` list (`https://yxu263.github.io` and `http://localhost:3000`).
2. **App repo (public).** Create a public repo (e.g. `net-worth-tracker`) on github.com and push this folder. `.gitignore` already excludes `node_modules`, build output and the personal `data/` folder. In the repo: *Settings -> Pages -> Source: GitHub Actions*. The workflow in `.github/workflows/deploy.yml` builds and publishes on every push to `main`.
3. **Data repo (private).** Create a private repo (e.g. `net-worth-data`) and tick *Add a README* so the `main` branch exists.
4. **Token.** GitHub -> *Settings -> Developer settings -> Fine-grained tokens*: repository access = only the data repo, permission *Contents: Read and write*.
5. Open the Pages URL, open the menu (☰) -> **Settings**, enter the Worker URL (press **Test**) and the GitHub owner, data repo and token, then **Save settings**. Repeat step 5 on each device; the first sync on a device with no data loads the GitHub copy automatically.

The token and Worker URL are stored only in each browser's `localStorage`, never in the synced file.

## Run on this PC (no install)

Double-click **`Start Net Worth Tracker.cmd`**. It serves the already-built app in `out\` at http://localhost:3000 using Windows' built-in web server (`scripts\serve.ps1`): no Node.js, no admin rights, no firewall prompt. Keep the window open while using the app. Once the app is on GitHub Pages, set `APP_URL` in the `.cmd` and it opens that instead.

`out\` must be rebuilt (`npm ci` then `npm run build`, which needs Node.js) only after changing the source code.

## Run locally (development)

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # static site in out/
npm test         # unit tests (tests/), also run before every deploy
```

Code layout: `src/app/page.tsx` holds app state, sync and import; tabs and dialogs live in `src/components/`; calculations with no UI (forecast, holdings, snapshots, import parsing, staleness, merge) live in `src/lib/` and are covered by the tests.

Prices are fetched in the browser (`src/lib/pricing.ts`) through the Worker from Yahoo Finance's chart endpoint; only ticker symbols are sent. The app records the **latest trade price**, and labels which one it got: the live (exchange-delayed) quote while the US regular session is open, that day's official close once the bell rings, and the previous session's close before the open or on weekends and holidays.

## Sync

With GitHub sync on, the app pulls on open and when the tab regains focus, and pushes a few seconds after any change. If only one side changed it simply pulls or pushes; if both changed (two devices edited offline) the records are merged, newer edit wins per account/holding/dated balance. Deletions are recorded as markers that sync too, so a record deleted on one device stays deleted after a merge; re-importing it later brings it back. Today's automatic snapshot and price refresh wait for the first pull so a stale device never overwrites newer balances. The header shows sync status; click it for details.

**Restore earlier version** (in the ☰ menu) lists the versions saved in the data repo, newest per day, with **Load older** for more. Pick one to compare its net worth and record counts with now, then **Restore this version**: it replaces this device's data and syncs like any other edit, so the current version stays in the history and can itself be restored.

## Offline

After the first visit the app works without a connection: a service worker (`public/sw.js`) keeps a copy of the page and its files. Pages always try the network first (for up to 4 seconds), so a new deploy shows up on the next open; the saved copy is used only when the network is unavailable. Edits made offline stay in the browser and sync when the connection returns. Price refresh and sync need the network. On iPhone, open the home-screen app once while online so the copy is saved.

## Allocation

The **Allocation** tab shows assets by class: US stocks, international stocks, bonds, cash, real estate, other. Classify each ticker once (it applies in every account holding it) and each account's own balance: the cash in a brokerage account, or the whole value of an imported total such as a 401(k). Cash and savings accounts default to Cash and property to Real estate; anything else stays *Unassigned* until chosen. Holdings linked to an imported total are not counted again, matching the account total. Untick **Include property** for an investable-assets view. Debts are not subtracted.

## What changed

Below the net worth chart, **What changed** splits the change over the chart's range (This month, 30 days, … All time) by account. Each account and debt is compared on the first and last day of the range and ranked by how much it moved, so a large drop is listed just like a large gain. The 5 biggest movers are always named, and more are named until the rest add up to less than 10% of all movement; the rest are summed into **N other accounts**, with how much of that went up and down. A debt that shrank adds to net worth (*debt paid down*). Accounts first recorded inside the range count from zero and are marked *newly tracked*. Money moved between your own accounts doesn't change net worth, so it is left out of each account's line (noted as *excludes $X moved in/out*): transfers made with **Move funds** (Accounts tab, above the account list: pick From, To — another account or a debt to pay down — and the amount; both balances update today and the transfer is saved and synced) are excluded exactly, and for balances edited by hand, a drop in one account matched by a rise in another of at least $500, within 1% of each other and up to 3 days apart, is treated as a transfer too. If the two differ by 1–3% on the same day, the card asks once whether to count it as a transfer; the answer is saved and synced. If older net worth totals were saved without account detail, the difference shows as **Saved totals**, so the lines add up to the chart's change, in today's dollars too when that toggle is on (`src/lib/change-breakdown.ts`). The card starts collapsed; use **Show**/**Hide** to expand or collapse it, and the choice is remembered on that device (as are the chart range and the forecast horizon). It is hidden while the chart is focused on one account.

## Chart ranges and comparing periods

The range menu on the chart offers This month, 30/90/180 days, Year to date, 1/3/5 years and All time (all ending on the latest record), every past **calendar year** with history (e.g. *2025*: Jan 1 – Dec 31), and **Custom…**, which shows From and To dates. The range, custom dates and compare options are remembered on that device.

The range menu, a **Compare** button and an **Options** menu sit in one row above the chart. Turn on **Compare** to lay the previous period over the chart as a dashed gray line, with the current period in blue. Year to date compares with the same days last year, a calendar year with the year before, 1/3/5 years with the same span one/three/five years earlier, This month with the same days last month, and day spans and custom ranges with the equal-length period just before; the previous period is stretched onto this one so both start and end line up (e.g. leap years). **Show as change** (in **Options**, on by default) starts both lines at $0 so their growth can be compared even when the balances are far apart; turn it off to see the actual balances. The header shows each period's change (named by year, e.g. **2025** vs **2024**, or *This year*/*Last year*) and the difference, the end of each line is labelled with its value, and hovering shows both values at the same point in each period and the difference. What changed then becomes a table of each account's change in this period, the previous period (columns named like the chart) and the **Difference** (blue and gray bars match the chart lines; green and red only mean gain and loss, and Difference is green when this period did better). A dash means the account had no balance in that period. If there is no history for the previous period, the card says so and shows this period only (`src/lib/history.ts`, `compareBreakdown` in `src/lib/change-breakdown.ts`).

## Today's dollars (inflation)

The **Today's dollars** option in the history chart's **Options** menu restates past balances in today's purchasing power using the official US CPI-U (BLS series CUUR0000SA0, monthly, built into `src/lib/cpi-data.ts`; months after the table ends use the assumed rate). The same toggle in **Forecast** discounts every projected figure by the assumed annual inflation set there (default 2.5%, synced with your data). The toggle itself is remembered per device.

## Goals

The **Goals** tab tracks targets for net worth, one account's balance, or paying off a debt, with progress and an estimated date from the Forecast assumptions (month by month, up to 50 years). Add an optional target date to see *On track* or *Behind*. Debt progress is measured from the highest balance on record. With **Today's dollars** on, targets are read in today's dollars.

## Export and import

All import and export actions live in the **menu** (☰) at the top right, together with **Settings**; the sync status dot also opens Settings. **Export…** opens a dialog with:

- **Daily balance history (CSV)** for all or selected accounts and debts, optional date range. Layout is either one column per account (plus Total) for spreadsheets, or `Date,Balance,Account` rows, the same format **Bulk import CSVs** reads. *Every calendar day* carries each balance forward between recorded changes; untick it to export only recorded dates. Debts are negative.
- **Current positions (CSV)**: accounts, debts and holdings as of today; re-import with **Import CSV**.
- **Full backup (JSON)**: everything, including forecast settings and all history. **Import backup** on another device replaces that device's data after a confirmation.

## Included

- Accounts and liabilities create, edit, and delete flows
- Manual holdings grouped by ticker with accounts nested underneath, and per-ticker expected returns
- Manual holdings with ticker, quantity, cost basis, and automatic price lookup
- Automatic internet price lookup: a new or edited holding is priced immediately; while the market is open every ticker re-quotes at most **once an hour** (only when the tab is visible), which keeps the public Yahoo endpoint well clear of rate limiting. Outside market hours prices settle on the most recent close. Use **Update prices** in the Holdings tab to refresh on demand at any time.
- Each price is tagged with its basis — a green **Live** pill during the session, otherwise `Close` or `Prev close` with the trading date, with the exact timestamp on hover
- One-day percentage change per holding, measured against the previous session's close, shown in the holdings table and in Top holdings
- Batch price API at `/api/prices?tickers=VTI,VFIAX,BTC-USD` covering stocks, ETFs, mutual funds, and crypto
- Single **Accounts & debts** tab holding accounts, property, liabilities, and top holdings
- Account list sorting by balance (high to low, low to high) or name (A to Z, Z to A)
- Property accounts are listed in their own card, above liabilities
- Net-worth history line chart with This month / 30 day / 90 day / YTD / 1 year / 5 year / all-time windows and hover tooltips showing the value plus change since the start of the window
- Selecting an account in the Accounts tab retargets that same chart to the account's own balance history, with a back link to return to total net worth
- Automatic daily point-in-time snapshots
- CSV import and export
- Idempotent per-account daily balance snapshots
- Account types: cash/checking, savings, investment, retirement, property, other
- One account dialog that edits cash and derives the total from cash plus linked holdings
- Holding forecasts with editable expected annual returns and 1–30 year projections
- Per-account monthly contributions with optional inflation growth, holding allocation, and an optional stop-contributing year
- Mortgage, loan, and credit card payoff projections from balance, rate, and principal & interest payment
- Account history CSV import with validation, a review step, an overwrite warning, and a downloadable template
- No bank credentials, email access, or third-party account linking

## Account history CSV

Use **Import from data folder** on the dashboard and pick a folder (for example this project's `data\` folder); every `.csv` file in it is read by the browser and shown in a confirmation summary before anything is written. Alternatively, from **Accounts & debts**, choose **Bulk import CSVs** to select one or more source files, or download the template and import a UTF-8 CSV with exactly this header:

```csv
Date,Balance,Account
2026-01-31,8420,checking
2026-02-29,8510,checking
```

The importer also accepts the source files exported by the tracker in this project: `Date,Balance,Account`, with dates in either `YYYY-MM-DD` or `M/D/YYYY`. Account names are normalized into stable IDs. Missing asset accounts are created automatically; `Home` is created as a property account. Names containing `debt`, `mortgage`, `loan` or `credit`, names that already exist as a liability, and accounts whose imported balances are all negative are created as liabilities. Debt history is stored as signed (negative) snapshots, while the liability's current balance is shown as a positive amount. The latest dated row updates the account or liability balance.

Duplicate account/date rows are handled last-row-wins within the selected files and across imports. Invalid rows reject the import with a concise file/row error and existing data is preserved. Creating or editing an account or importing the main CSV also automatically upserts the current-date account snapshot.

### Automatic history

There is no *Save snapshot* button: history records itself. Opening the app writes today's figures, and they are re-recorded whenever the numbers move — a price refresh, an account edit, a CSV import. If you leave the app open past midnight it notices the new day and records that day too, so a long-running tab does not go stale.

Each save writes two things, both keyed to the date and both **idempotent** — saving repeatedly within a day replaces that day's entry rather than accumulating duplicates:

- One **aggregate** entry holding `assets`, `liabilities`, and `netWorth`.
- One **per-account** entry for every account, recorded at the account's displayed total, i.e. cash **plus** linked holdings for a composed account. Composed accounts therefore keep their holdings in the trend rather than dropping to bare cash.
- One **per-debt** entry for every liability, stored as a negative balance like imported debt history, so editing a debt's balance shows up in its history and in the history export.

The header shows a dot and **History saved today** once the day is recorded. Saving is deliberately skipped while the demo fallback is showing over real saved data, and while saved data is unreadable, so a bad read can never overwrite your history. Earlier dates are never rewritten — only today's entry is touched.

All dates are **local calendar dates**, never UTC. This matters in the evening: at 9pm in New York it is already tomorrow in UTC, so a UTC-based date would file tonight's figures under tomorrow and show a future point on the chart. `src/lib/date.ts` is the single source of truth — `todayIso`, `isoDate`, and `parseIso` — and everything that touches a `YYYY-MM-DD` goes through it.

History saved by an older build could already carry a tomorrow-dated row. Loading repairs that automatically: a future-dated entry is **re-dated to today**, keeping its figures, because it was really recorded now. If today already has a genuine entry that one wins and the stray rows are dropped. Past dates are never touched, and the repair is idempotent, so nothing needs to be cleared by hand.

Snapshots capture what is true *now*; they never include forecast assumptions such as monthly contributions. Because per-account balances are carried forward between dates, the two records stay consistent: the per-account entries for a date sum to that date's aggregate assets.

Both import paths (data folder and **Bulk import CSVs**) now stop at the same review dialog before writing anything. The dialog counts the files, accounts, and rows, and **warns when the import would overwrite existing dated balances with different values**, listing how many dates are affected, the earliest and latest affected date, and the accounts involved. The confirm button changes to *Overwrite and import* in that case. When every incoming row is new or identical to what is stored, the dialog says so explicitly.

## Accounts

Account editing and composition are a single dialog. Press **Edit** beside an account (or **+** to add one) and set its name, institution, type, and **cash balance**. The account total is never edited directly: it is cash plus the market value of the holdings linked to that account, so holdings are counted exactly once in net worth. Link holdings from the **Holdings** tab by selecting the account there, or edit them directly in the account dialog: change shares or cost basis, add a holding, or remove one (applied when you press Save). Each holding has linked **Avg cost / share** and **Total cost** boxes: type whichever your brokerage shows (Robinhood shows the average, Schwab and Firstrade the total) and the other is calculated from the shares; the total is what is saved. To record a new purchase, press **+** on a holding row (or **Buy more** in the Edit holding dialog), enter the shares bought, the price per share and an optional fee: the shares and total cost basis are added and the average cost per share is recalculated. A new ticker that is already held in another account starts with that price, expected return and asset class; anything new is priced from Yahoo Finance on save. Longer explanations in the forms are hidden behind **?** buttons. Click an account or a debt to chart its own history above; a debt is charted as the amount owed, with a decrease shown in green. Deleting an account, debt or holding asks for confirmation first and lists the history and linked holdings that go with it.

Account types are cash/checking, **savings**, investment, retirement, property, and other. For property and other accounts the cash field is relabelled as the account value. Cash and savings accounts compound their balance at the account's expected annual return in Forecast.

For **property** accounts the rate field is relabelled **Expected annual appreciation (%)**, since a home's value tracks the market rather than earning interest. It accepts **negative** numbers to model a declining market, and property compounds at this rate in Forecast (it is not held flat). A rate of −100% or worse is treated as a total loss over the year rather than producing an invalid figure.

The dialog updates live as you type: it shows the cash figure, linked holdings, and the resulting **Account total**, so adjusting cash immediately shows the effect. There is no pass/fail tolerance verdict. When you open an imported account for the first time and it already has holdings linked, the cash field is pre-filled with the imported total **minus** those holdings, so the account total is preserved instead of double counting. If the account has an earlier recorded total, it appears as a plain reference alongside the difference, with a **Match cash** button that back-solves the cash needed to reach it. Saving records today's account snapshot at the composed total, so the account and net-worth charts reflect the change; earlier dated history is left untouched.

Note that saving an account takes it under manual control: CSV imports refresh balances only for accounts that have never been edited, so once you compose an account by hand, later imports will not overwrite your cash figure.

Accounts, property, liabilities, and top holdings all live on the single **Accounts & debts** tab. The left column lists your accounts with a **Sort** control (balance high to low, balance low to high, name A to Z, name Z to A), sorting on the displayed total. The right column stacks Property, Liabilities, and Top holdings. Accounts with the Property type are shown only in the Property card so they are never listed twice, and their figure is labelled "value" rather than "cash". Top holdings shows each position's one-day percentage change, measured against the previous session's close as returned by Yahoo Finance.

An account whose balance is typed in by hand (cash, savings, property, other, or an imported total with no live holdings) is flagged **Not updated in N days** when its balance has not changed for 30 days (90 for property); a banner at the top lists them. Update the balance with **Edit**, or press **Still correct** to confirm today's figure. Accounts valued from live-priced holdings are never flagged, and a debt is not flagged while its catch-up projection is shown.

Deleting an account also deletes its dated snapshots and any holdings linked to it; deleting a liability also deletes its dated snapshots. This keeps removed items from silently contributing to historical net-worth totals.

## Holdings

The **Holdings** tab groups positions by **ticker**, with each account that holds the symbol nested underneath. The ticker row rolls up total shares and market value and shows the price, one-day change, and price basis once for the symbol rather than repeating them per account. The **Priced** column reads **Live** (green pill) while the US regular session is running, or `Close` / `Prev close` with the trading date outside it; hover for the exact quote time. Groups are ordered by value, largest first. Account rows keep their own **Edit** and delete controls, so a single position is still edited or removed individually.

**Unrealized gain** is current value minus total cost basis, before tax. A total card at the top of the Holdings tab shows the overall gain in dollars and percent, the **Gain** column shows it per ticker and per account, and each composed account on the Accounts & debts tab shows its own gain under its name. Gains are green and losses red. Holdings with no cost basis (or no price yet) show a dash and are left out of every gain total, and the card says how many were left out.

**Tax treatment.** Retirement accounts have a **Pre-tax** (traditional 401(k)/IRA) or **Roth** setting in the account dialog, shown under the account name; investment accounts are Taxable. Always enter the cost basis you actually paid, even in retirement accounts, so fund performance stays meaningful; do not enter 0 for pre-tax or the balance for Roth. A 0 or missing basis shows a dash, never an infinite percent.

**Taxable if cashed out.** Under the unrealized gain total, the Holdings tab shows how much would be taxed if everything were sold and withdrawn today, split into **pre-tax** (pre-tax retirement balances in full, taxed as income) and **capital gains** (the net unrealized gain in Investment accounts; a net loss counts as zero). Roth, cash, savings and property add nothing. No tax rates are applied. Hover the line for this explanation.

**Select the ticker to set its expected annual return across every account at once.** Expected return is a property of the symbol, not of one account, so the dialog writes the rate to all positions in that ticker and lists the affected accounts and values before you save. The per-holding return field has been removed from the holding dialog; a newly added position inherits whatever rate the symbol already uses, so returns stay consistent by default.

Tickers group case-insensitively and ignore stray spacing, so entering `qqqm` joins an existing `QQQM` group. If positions in a group somehow disagree, the affected column reads **mixed**: mixed prices are then also shown per account row, and the return dialog opens on the largest position's rate — never on `0` — so a quick save cannot silently wipe a real assumption.

## Keyboard

Every edit dialog is keyboard driven. Opening one moves focus straight to its first field, so you can type without reaching for the mouse. **Enter** saves and **Esc** cancels, discarding the change; the dialog shows this hint at its foot. Enter respects field validation, so a dialog with a required field left blank stays open and flags the field rather than saving a broken record. Enter behaves normally inside a dropdown, where it picks the highlighted option. The import preview takes Esc to cancel but deliberately ignores Enter, so a stray keypress can never confirm an overwrite.

## Data safety

Data lives in your browser's `localStorage` under `nest-egg-data`, so **each browser and profile keeps its own separate copy**. If saved data cannot be read, the app now refuses to save over it: the demo dataset is displayed read-only, a red banner explains what happened, the unreadable text is copied to `nest-egg-data.corrupt`, and persistence stays disabled until the problem is resolved. Previously the demo fallback was written straight back over the stored data, destroying it.

With GitHub sync on, the private data repo is the shared copy and keeps every version in its commit history. Without sync, use **Export -> Download backup JSON** before large changes. Keep the CSVs in `data\` as a further source of truth: re-running **Import from data folder** rebuilds every account, liability, and dated balance from them. The `data/` folder is git-ignored so it is never published.

## Forecast

Open **Forecast** and choose a 1, 3, 5, 10, 15, 20, or 30 year horizon. Assets and debts share **one chart**: asset accounts stack **above** the zero line and debts stack **below** it, so the distance between the two is your projected net worth. Both halves share a single scale, and the zero line sits wherever the asset and debt ranges meet, so the y-axis reads `max assets` / `$0` / `-max debt`.

Checkboxes sit **below** the chart in two groups, Accounts and Debts, and double as the legend — the colored dot beside each name matches its band in the chart and its row in the tables. Ticking and unticking rescales the axis, the headline figures, and the interest total, so you can isolate a single account or loan.

The header shows projected net worth at the chosen year, plus assets, remaining debt, and interest paid. A single breakdown table follows, with shared columns — Name, Current, Rate, Monthly, Year N — split into an **Assets** section and a **Debts** section so every figure lines up in one grid. Each section carries its own subtotal and the table closes with a net worth row. Debt rows show the remaining balance at the horizon with the payoff date beneath it. Unticked rows are dimmed and excluded from the chart and from every total.

Accounts and holdings have editable expected annual returns (default `0%` for older or newly imported data); a holding's return is set once per ticker and shared by every account that holds it. Cash-type/savings accounts compound their cash balance; property compounds at its expected annual appreciation, which may be negative; holdings in composed investment/retirement accounts compound at their holding return and include the configured cash component. Uncomposed imported account totals are treated as a single current-value series that grows at the account's own expected return (0% until you set one), so linked holdings cannot be counted twice.

Balances are stepped **month by month** rather than year by year, so contributions compound realistically.

### Likely range

Markets don't follow the average path, so the Forecast also runs **500 simulated markets** (`src/lib/monte-carlo.ts`). Each month every holding or account moves randomly around its own expected return, with the swing typical of its asset class — US stocks ~16% a year, international ~17%, real estate ~10%, bonds ~6%, cash none, unclassified ~15% — and stock classes tend to move together. Deposits follow the same schedule as the plain forecast; debts stay on their fixed amortization. The header and a table row show the **likely range** at the horizon (where 8 in 10 runs ended, the 10th–90th percentile), and a whisker on each year's bar shows the same range for assets; untick **Range** to hide the whiskers. The simulation is seeded, so the same data always gives the same range, and it respects the selected accounts and **Today's dollars**. Accounts with a 0% return and no volatility (cash) add no spread.

### Monthly contributions

Every account except **property** has a *Monthly contribution* block in its edit dialog:

- **Amount added each month** — a flat dollar deposit applied at the end of every month.
- **Grow this contribution each year with inflation** — optional. When enabled, an *assumed annual inflation* field appears (defaults to `3%`) and the deposit steps up on each anniversary. Year 1 adds `amount`, year 2 adds `amount × (1 + rate)`, and so on.
- **Buy with this money** — where each deposit goes:
  - *Split across current holdings* (default) divides the deposit by each linked holding's share of today's market value; the dialog prints the exact split, e.g. `VTI 70%, BND 30%`. The mix is treated as a fixed target allocation, so it does not drift with performance.
  - *Hold as cash* accumulates the deposit as cash, compounding at the account's expected annual return.
  - *All into `TICKER`* sends every deposit into one linked holding.

An account with no linked holdings falls back to cash regardless of the setting. Contributions apply to uncomposed imported accounts too. The breakdown table's **Monthly** column shows, for example, `$500/mo +3%/yr for 20 yr`.

- **Stop contributing after (years)** — optional. Leave it blank (or `0`) to contribute for the whole horizon, which is the default and matches earlier versions. Set it to model retiring or otherwise stopping deposits: after that many years the account receives no new money but **keeps compounding** at its return. In the breakdown table this appears as a `for N yr` suffix on the Monthly column.

### Debt payoff

Every liability — mortgage, car loan, student loan, credit card, personal loan — is amortized and stacked **below the zero line** of the same chart. Depth is everything you still owe that year, and each debt visibly drops out of the stack as it is repaid.

Each liability has two extra fields:

- **Monthly principal & interest** — set it to project a payoff date, or leave it at 0 to hold the balance flat.
- **Extra principal each month** — optional overpayment applied straight against the balance.

> **Enter principal and interest only.** Most lenders bill a single **PITI** amount that also covers escrowed property tax and insurance. Escrow never reduces the loan balance, so including it would predict payoff years too early. Subtract the escrow portion before entering the payment — your lender's amortization statement lists the P&I split.

Given balance, APR, and P&I, the payoff month is exact. The table shows the horizon and calendar date (e.g. `16 yr 9 mo · Jun 2043`) and the payment including any extra principal. A liability with no payment set is simply held flat, with no payoff line and no banner — a debt you are not actively paying down is a normal thing to track, not a mistake to be nagged about. The one remaining red banner warns when a payment *is* set but cannot cover the first month's interest, since the balance would then never fall.

### Catching up a stale balance

Amortization drives the **Forecast tab only**. A mortgage balance is *not* silently reduced each month: the figure in your net worth is whatever you last entered or imported, because a real balance drifts from the schedule through extra payments, escrow changes, or a rate reset, and imported history is the authority.

To avoid a slowly rotting number, the Liabilities card offers the catch-up rather than applying it. When a liability has a monthly payment set and its balance is at least a month old, a line appears underneath it:

> Balance is from 2026-01-19. After 8 scheduled payments it should be about $183,008. **[Apply]**

**Apply** writes that balance, stamps it with today's date, and records today's dated snapshot, so the change enters your history like any other update. Nothing happens until you click it, and the prompt disappears once applied. It stays silent when no payment is set, when the balance is current, when the projected figure is within $1 of the stored one, and when the payment cannot cover the interest.

The "as of" date is the date you last changed the balance; for an imported liability it falls back to the newest dated row in its imported history. Editing only the rate or payment does not reset it.

Not modelled: adjustable rates, PMI removal, recasts, and irregular or skipped payments.
