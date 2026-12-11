# Football Elo Ratings

Elo ratings for men's and women's international football (soccer) teams, with an interactive website, 2027 Women's World Cup predictions, and an archive of the 2026 World Cup predictions.

**Live site: [ericsanmiguel.github.io/football_elo](https://ericsanmiguel.github.io/football_elo/)**

## Features

### Rankings & Team Profiles
- Elo ratings for **220+ men's** and **170+ women's** national teams
- Searchable, sortable rankings table with country flags and top-N filtering
- Team detail pages with three-mode interactive Plotly chart (Elo rating, smoothed trend, ranking history) and range slider
- Stat cards: peak / lowest rating, best / worst rank, matches played, W/D/L record, World Cup record
- Top 5 wins and worst 5 losses by Elo points
- Per-edition World Cup history with opponent Elo and rank snapshots
- World Cup winner stars next to team names
- Light/dark theme toggle (persisted to browser)

### Compare & History
- Compare up to 5 teams on a single overlay chart
- Historical rankings at any point in time (monthly snapshots back to 1900 for men, 1990 for women)
- Quick-jump buttons for every World Cup
- Optional side-by-side comparison to current rankings

### Match Predictor
- Pick any two teams and a venue (home / neutral / away)
- Win/draw/loss probabilities, expected goals, and top 6 scorelines
- Uses the same calibrated Poisson score model as the World Cup simulator

### 2027 Women's World Cup Predictions
- Linked as **Women's World Cup** in the nav (`#/worldcup2027`)
- Full tournament simulation (10,000 Monte Carlo iterations) from pure Elo, with a women's score model and the official 32-team bracket
- **Overview tab:** all 32 teams with Elo and round-by-round probabilities (R16 → Winner)
- **Groups tab:** 8 groups with finishing-position probabilities and per-match W/D/L bars
- The three February 2027 play-off places hold each play-off's Elo favorite, marked *proj.*, until the actual winner is in the data
- Refreshed by the scheduled update; stops updating at kickoff (June 24, 2027)

### 2026 World Cup Predictions archive (men's only)
- Frozen since the final (Spain 1–0 Argentina, July 19, 2026) and linked as **Archive** in the nav
- Opens on the pre-tournament predictions; a date selector steps through the snapshots saved after each match day, up to the final
- Full tournament simulation (10,000 Monte Carlo iterations)
- **Overview tab** — all 48 teams with Elo, Squad Index, Combined Index, and round-by-round advancement probabilities (R32 → Winner)
- **Groups tab** — 12 groups with per-team standings probabilities (1st / 2nd / 3rd / 4th) and per-match W/D/L bars
- **Squads tab** — official 26-man rosters with every player rated within his position (50–100, average 75), plus GK / defense / midfield / attack unit scores for each team (display only — does not feed predictions)
- **Knockout Predictions** (final snapshot only) — the bracket builder with every real result locked in, so it shows the tournament as played

## Methodology

Uses the [World Football Elo Rating](https://www.eloratings.net/about) formula:

**Rn = Ro + K × G × (W - We)**

| Parameter | Description |
|-----------|-------------|
| K factor | Tournament importance: World Cup (60), continental championships (50), qualifiers (40), other tournaments (30), friendlies (20) |
| G factor | Goal difference multiplier: 0–1 goals = 1.0, 2 goals = 1.5, 3+ goals (N) = (11+N)/8 |
| We | Expected result: `1 / (10^(-dr/400) + 1)`, with +50 home advantage |
| W | Actual result: win = 1, draw = 0.5, loss = 0 (shootouts count as draws) |

World Cup predictions use an **Elo-calibrated Poisson score model**: expected goals per team are `λ = 1.2414 × exp(0.002174 × dr − 5.246e-7 × dr²)`, with goals sampled from independent Poisson distributions. The quadratic term tempers expected goals at extreme rating gaps. Parameters are calibrated by Poisson GLM on 64,202 team-match records from men's internationals since 1990.

The 2027 Women's World Cup simulation uses pure Elo and its own Poisson fit, `λ = 1.2760 × exp(0.002026 × dr − 4.496e-7 × dr²)`, estimated on women's internationals since 1990 in which both teams were rated 1700+ before kickoff (World Cup matches excluded), with `σ = 120`. This combination gives the lowest Brier score on the 2015, 2019 and 2023 Women's World Cups among the specifications tried.

For the 2026 simulation, base Elo is blended with a **squad-strength index** built from age-corrected Transfermarkt market values: `R_composite = R_Elo + β × z_squad × σ_Elo`, with `β = 0.25` calibrated on 2018+2022 men's World Cup hindcasts. Each Monte Carlo draw also samples team ratings from `N(μ, σ²)` with `σ = 120` Elo points to reflect rating uncertainty.

The **Squads tab** reuses the same per-player score but normalizes it *within position* (`rating = clamp(75 + 10·z, 50, 100)` — average 75, ±2.5 SD hits the edges), so each player is rated against others in his position; team GK/DEF/MID/FWD scores normalize each unit across the 48 teams. These ratings are display-only and do not affect predictions.

See the [full methodology](https://ericsanmiguel.github.io/football_elo/#/methodology) on the website, or the [LaTeX appendix](docs/methodology_appendix.tex) for formal documentation.

## Data Sources

Match data by Mart Jurisoo (CC0 public domain):
- **Men's:** [martj42/international_results](https://github.com/martj42/international_results) — 49,000+ matches from 1872
- **Women's:** [martj42/womens-international-results](https://github.com/martj42/womens-international-results) — 11,000+ matches from 1956

Squad data:
- **Squads:** `data/squads/{2018,2022,2026}.csv` — Transfermarkt rosters and market values at each tournament's kickoff date. The 2026 file holds the official 26-man squads (with `position_code` and `club`), scraped from Transfermarkt via `python -m football_elo scrape-squads --year 2026`.

## Usage

```bash
# Install
pip install -e .

# Full pipeline (download → compute Elo → write rankings, history, charts)
python -m football_elo run

# Download match data only (no computation)
python -m football_elo download

# Print top-N rankings to stdout
python -m football_elo rankings --top 30

# Audit tournament → K-factor mapping
python -m football_elo audit

# Export JSON data for the website (both genders, or one)
python -m football_elo export-web
python -m football_elo export-web --gender men
python -m football_elo export-web --gender women
```

## Tech Stack

- **Backend:** Python (pandas, matplotlib, statsmodels) — Elo computation, Poisson calibration, Monte Carlo simulation, JSON export
- **Frontend:** Vanilla JS, CSS, Plotly.js — no build tools, served as static files from `docs/`
- **Hosting:** GitHub Pages (from `docs/` folder)
- **Automation:** GitHub Actions runs every 6 hours to refresh men's and women's ratings

## Project Structure

```
football_elo/
├── src/football_elo/          # Python package
│   ├── elo.py                 # Core Elo math
│   ├── pipeline.py            # EloSystem class
│   ├── tournaments.py         # K-factor mapping
│   ├── data.py                # Data download/loading
│   ├── output.py              # CSV/markdown/PNG output
│   ├── web_export.py          # JSON export for website
│   ├── worldcup.py            # 2026 WC simulation
│   ├── worldcup2027.py        # 2027 Women's WC simulation
│   ├── player_strength.py     # Age-corrected Transfermarkt values
│   ├── squad_strength.py      # Squad aggregation and z-normalization
│   ├── calibrate_poisson.py   # Poisson GLM calibration of the score model
│   ├── backtest.py            # WC hindcast harness (Brier/log-loss; β/σ grid search)
│   └── __main__.py            # CLI
├── data/squads/               # Tournament squad rosters (tracked in git)
├── docs/                      # Website (GitHub Pages)
│   ├── index.html
│   ├── css/styles.css
│   ├── js/                    # SPA modules
│   ├── data/                  # Generated JSON
│   └── methodology_appendix.tex
├── tests/                     # Unit tests
└── .github/workflows/         # Scheduled auto-update
```

## License

MIT License. See [LICENSE](LICENSE).
