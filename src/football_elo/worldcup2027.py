"""2027 FIFA Women's World Cup (Brazil) predictions from pure Elo.

Women's football has no squad-strength index, so team strength is the
current Elo rating alone. Three of the 32 places are decided in the
inter-confederation play-offs (February 2027). Until each play-off is
played, its Elo favourite is placed in the group as the projected
qualifier and flagged as such in the JSON; once the match appears in the
results data, the actual winner replaces the projection.

The predictions are pre-tournament only: once the tournament kicks off
the export stops, so the file keeps the final pre-kickoff predictions.
"""

import json
import math
import random
from itertools import combinations
from pathlib import Path

from .config import HOME_ADVANTAGE
from .elo import expected_result
from .pipeline import EloSystem
from .worldcup import _poisson_sample, _rank_group, slugify

TOURNAMENT = "2027 FIFA Women's World Cup"
KICKOFF = "2027-06-24"
HOST = "Brazil"
N_SIMS = 10000

# Inter-confederation play-off paths: group -> (slot index, (team_1, team_2)).
# Single matches at a neutral venue in the February 2027 window.
PLAYOFF_PATHS = {
    "A": (3, ("Austria", "El Salvador")),
    "D": (3, ("Venezuela", "South Africa")),
    "E": (1, ("Haiti", "Ghana")),
}
PLAYOFF_WINDOW_START = "2027-01-15"

# Groups in draw-position order (A1..A4, ...). None marks a play-off slot.
GROUPS_2027 = {
    "A": ["Brazil", "New Zealand", "North Korea", None],
    "B": ["England", "Morocco", "Colombia", "Denmark"],
    "C": ["Spain", "Australia", "Malawi", "Argentina"],
    "D": ["Canada", "China", "Italy", None],
    "E": ["Germany", None, "South Korea", "Norway"],
    "F": ["France", "Iceland", "Cameroon", "Jamaica"],
    "G": ["Japan", "Mexico", "Netherlands", "Algeria"],
    "H": ["United States", "Philippines", "Republic of Ireland", "Sweden"],
}

# Group-stage fixtures: group -> [(i, j, date), ...] indexing draw positions,
# listed in FIFA's home/away order. Venues are not all published yet.
MATCH_SCHEDULE = {
    "A": [(0, 1, "Jun 24"), (2, 3, "Jun 25"), (3, 1, "Jun 29"),
          (0, 2, "Jun 29"), (1, 2, "Jul 4"), (3, 0, "Jul 4")],
    "B": [(0, 1, "Jun 25"), (2, 3, "Jun 25"), (0, 2, "Jun 30"),
          (3, 1, "Jun 30"), (3, 0, "Jul 5"), (1, 2, "Jul 5")],
    "C": [(0, 1, "Jun 26"), (2, 3, "Jun 26"), (0, 2, "Jun 30"),
          (3, 1, "Jul 1"), (3, 0, "Jul 5"), (1, 2, "Jul 5")],
    "D": [(0, 1, "Jun 26"), (2, 3, "Jun 26"), (0, 2, "Jul 1"),
          (3, 1, "Jul 1"), (3, 0, "Jul 6"), (1, 2, "Jul 6")],
    "E": [(0, 1, "Jun 27"), (2, 3, "Jun 27"), (0, 2, "Jul 2"),
          (3, 1, "Jul 2"), (3, 0, "Jul 7"), (1, 2, "Jul 7")],
    "F": [(0, 1, "Jun 27"), (2, 3, "Jun 27"), (0, 2, "Jul 2"),
          (3, 1, "Jul 3"), (3, 0, "Jul 7"), (1, 2, "Jul 7")],
    "G": [(0, 1, "Jun 28"), (2, 3, "Jun 28"), (0, 2, "Jul 3"),
          (3, 1, "Jul 3"), (3, 0, "Jul 8"), (1, 2, "Jul 8")],
    "H": [(0, 1, "Jun 28"), (2, 3, "Jun 29"), (0, 2, "Jul 4"),
          (3, 1, "Jul 4"), (3, 0, "Jul 8"), (1, 2, "Jul 8")],
}

# Round of 16 in bracket-leaf order: consecutive pairs meet in the
# quarterfinals, and consecutive quarterfinal winners in the semifinals.
# Comments give FIFA's match numbers.
R16_BRACKET = [
    ("1A", "2B"),  # M49 ┐ QF M57 ┐
    ("1C", "2D"),  # M50 ┘        │ SF M61
    ("1E", "2F"),  # M53 ┐ QF M58 │
    ("1G", "2H"),  # M54 ┘        ┘
    ("1B", "2A"),  # M51 ┐ QF M59 ┐
    ("1D", "2C"),  # M52 ┘        │ SF M62
    ("1F", "2E"),  # M55 ┐ QF M60 │
    ("1H", "2G"),  # M56 ┘        ┘
]

# Poisson score model for women's internationals: log E[goals] = log(mu)
# + c*dr + c2*dr^2, fit by Poisson GLM on women's matches since 1990 where
# both teams were rated 1700+ before kickoff (World Cup matches excluded),
# 2,768 matches. With RATING_SIGMA = 120 it gives the lowest Brier score
# on the 2015, 2019 and 2023 Women's World Cups among the specifications
# tried (hindcast on the 168 matches of those three tournaments).
GOAL_BASELINE = 1.2760
GOAL_ELO_SCALING = 0.002026
GOAL_ELO_SCALING_SQ = -4.496e-7
RATING_SIGMA = 120.0


def _expected_goals(rating_a: float, rating_b: float, ha: float = 0.0):
    dr = (rating_a + ha) - rating_b
    quad = GOAL_ELO_SCALING_SQ * dr * dr
    lam_a = GOAL_BASELINE * math.exp(GOAL_ELO_SCALING * dr + quad)
    lam_b = GOAL_BASELINE * math.exp(-GOAL_ELO_SCALING * dr + quad)
    return lam_a, lam_b


def _home_adv(team_a: str, team_b: str) -> float:
    """Rating bump for team_a: +50 if it is the host, -50 if team_b is."""
    if team_a == HOST:
        return HOME_ADVANTAGE
    if team_b == HOST:
        return -HOME_ADVANTAGE
    return 0.0


def match_probabilities(rating_a: float, rating_b: float, ha: float = 0.0):
    """P(win a), P(draw), P(win b) over Poisson scorelines."""
    lam_a, lam_b = _expected_goals(rating_a, rating_b, ha)
    pa = [math.exp(-lam_a) * lam_a ** k / math.factorial(k) for k in range(13)]
    pb = [math.exp(-lam_b) * lam_b ** k / math.factorial(k) for k in range(13)]
    w = d = l = 0.0
    for i in range(13):
        for j in range(13):
            p = pa[i] * pb[j]
            if i > j:
                w += p
            elif i == j:
                d += p
            else:
                l += p
    t = w + d + l
    return w / t, d / t, l / t


def _marginal_match_probs(ra, rb, ha, n_samples, rng):
    """match_probabilities averaged over rating noise ~ N(0, RATING_SIGMA)."""
    w = d = l = 0.0
    for _ in range(n_samples):
        a, b, c = match_probabilities(
            ra + rng.gauss(0, RATING_SIGMA), rb + rng.gauss(0, RATING_SIGMA), ha
        )
        w += a; d += b; l += c
    return w / n_samples, d / n_samples, l / n_samples


def _knockout_win_prob(ra, rb, ha, n_samples, rng):
    """P(team a advances) in a single knockout match, penalties included.

    A draw goes to a shootout won with the Elo expected result, as in the
    tournament simulation.
    """
    p = 0.0
    for _ in range(n_samples):
        a = ra + rng.gauss(0, RATING_SIGMA)
        b = rb + rng.gauss(0, RATING_SIGMA)
        w, d, _l = match_probabilities(a, b, ha)
        p += w + d * expected_result(a + ha, b)
    return p / n_samples


def resolve_playoffs(elo: EloSystem, rng: random.Random) -> list[dict]:
    """Projected (or, once played, actual) winner of each play-off path."""
    out = []
    for group, (slot, (t1, t2)) in PLAYOFF_PATHS.items():
        p1 = _knockout_win_prob(elo.get_rating(t1), elo.get_rating(t2), 0.0, 2000, rng)
        winner, status = (t1 if p1 >= 0.5 else t2), "projected"
        for rec in elo.history:
            if not rec.get("is_home") or str(rec["date"])[:10] < PLAYOFF_WINDOW_START:
                continue
            if "qualification" not in rec["tournament"]:
                continue
            if {rec["team"], rec["opponent"]} != {t1, t2}:
                continue
            hs, as_ = int(rec["team_score"]), int(rec["opponent_score"])
            if hs != as_:
                winner = rec["team"] if hs > as_ else rec["opponent"]
            elif rec.get("shootout_winner") in (t1, t2):
                winner = rec["shootout_winner"]
            else:
                continue
            status = "qualified"
        out.append({
            "group": group, "slot": slot, "teams": [t1, t2],
            "p": [round(p1 * 100, 1), round((1 - p1) * 100, 1)],
            "winner": winner, "status": status,
        })
    return out


def resolved_groups(playoffs: list[dict]) -> dict[str, list[str]]:
    groups = {g: list(teams) for g, teams in GROUPS_2027.items()}
    for po in playoffs:
        groups[po["group"]][po["slot"]] = po["winner"]
    return groups


def _simulate_group(teams, ratings):
    n = len(teams)
    points, gd, gf = [0] * n, [0] * n, [0] * n
    played = {}
    for i, j in combinations(range(n), 2):
        lam_a, lam_b = _expected_goals(
            ratings[teams[i]], ratings[teams[j]], _home_adv(teams[i], teams[j])
        )
        a, b = _poisson_sample(lam_a), _poisson_sample(lam_b)
        played[(i, j)] = (a, b)
        gf[i] += a; gf[j] += b
        gd[i] += a - b; gd[j] += b - a
        if a > b:
            points[i] += 3
        elif b > a:
            points[j] += 3
        else:
            points[i] += 1; points[j] += 1
    rand_keys = [random.random() for _ in range(n)]
    return [teams[k] for k in _rank_group(n, points, gd, gf, played, rand_keys)]


def _simulate_knockout(team_a, team_b, ratings):
    ra, rb = ratings[team_a], ratings[team_b]
    ha = _home_adv(team_a, team_b)
    lam_a, lam_b = _expected_goals(ra, rb, ha)
    a, b = _poisson_sample(lam_a), _poisson_sample(lam_b)
    if a != b:
        return team_a if a > b else team_b
    return team_a if random.random() < expected_result(ra + ha, rb) else team_b


def simulate_tournament(groups, ratings, n_sims=N_SIMS):
    """Monte Carlo of the 32-team format: top two per group to the R16."""
    teams = [t for g in groups.values() for t in g]
    pos = {t: [0, 0, 0, 0] for t in teams}
    reach = {t: {"r16": 0, "qf": 0, "sf": 0, "final": 0, "winner": 0} for t in teams}

    for _ in range(n_sims):
        sim = {t: ratings[t] + random.gauss(0, RATING_SIGMA) for t in teams}
        first, second = {}, {}
        for g, members in groups.items():
            order = _simulate_group(members, sim)
            for k, t in enumerate(order):
                pos[t][k] += 1
            first[g], second[g] = order[0], order[1]
            reach[order[0]]["r16"] += 1
            reach[order[1]]["r16"] += 1

        side = {"1": first, "2": second}
        current = [(side[a[0]][a[1]], side[b[0]][b[1]]) for a, b in R16_BRACKET]
        for rnd in ["qf", "sf", "final", "winner"]:
            winners = [_simulate_knockout(a, b, sim) for a, b in current]
            for w in winners:
                reach[w][rnd] += 1
            current = [(winners[k], winners[k + 1]) for k in range(0, len(winners) - 1, 2)]

    pct = lambda c: round(c / n_sims * 100, 1)
    return {
        t: {
            "p_1st": pct(pos[t][0]), "p_2nd": pct(pos[t][1]),
            "p_3rd": pct(pos[t][2]), "p_4th": pct(pos[t][3]),
            **{f"p_{k}": pct(v) for k, v in reach[t].items()},
        }
        for t in teams
    }


def _tournament_started(elo: EloSystem) -> bool:
    return any(
        rec["tournament"] == "FIFA World Cup" and str(rec["date"])[:10] >= KICKOFF
        for rec in elo.history
    )


def export_worldcup2027_json(elo: EloSystem, output_dir: Path) -> None:
    """Write worldcup2027.json with pre-tournament predictions."""
    if _tournament_started(elo):
        return  # keep the final pre-kickoff predictions

    random.seed(2027)
    rng = random.Random(20270624)

    playoffs = resolve_playoffs(elo, rng)
    projected = {po["winner"]: po for po in playoffs if po["status"] == "projected"}
    groups = resolved_groups(playoffs)
    ratings = {t: elo.get_rating(t) for g in groups.values() for t in g}
    sim = simulate_tournament(groups, ratings)

    out_groups = {}
    for g, members in groups.items():
        matches = []
        for i, j, date in MATCH_SCHEDULE[g]:
            home, away = members[i], members[j]
            if away == HOST:  # the host is listed as the home side
                home, away = away, home
            ha = _home_adv(home, away)
            ph, pd_, pa = _marginal_match_probs(ratings[home], ratings[away], ha, 400, rng)
            month, day = date.split()
            iso = f"2027-{'06' if month == 'Jun' else '07'}-{int(day):02d}"
            matches.append({
                "home": home, "away": away, "date": date, "iso": iso,
                "is_neutral": ha == 0.0,
                "p_home": round(ph * 100, 1), "p_draw": round(pd_ * 100, 1),
                "p_away": round(pa * 100, 1),
            })
        rows = []
        for t in members:
            row = {"team": t, "slug": slugify(t), "rating": round(ratings[t]), **sim[t]}
            if t in projected:
                po = projected[t]
                opp = [x for x in po["teams"] if x != t][0]
                row["projected"] = True
                row["playoff_opponent"] = opp
                row["playoff_p"] = po["p"][po["teams"].index(t)]
            rows.append(row)
        rows.sort(key=lambda r: (r["p_1st"], r["p_2nd"], r["p_3rd"]), reverse=True)
        out_groups[g] = {"teams": rows, "matches": matches}

    last = max(str(rec["date"])[:10] for rec in elo.history)
    data = {
        "tournament": TOURNAMENT,
        "host": HOST,
        "kickoff": KICKOFF,
        "ratings_through": last,
        "n_sims": N_SIMS,
        "playoffs": playoffs,
        "groups": out_groups,
    }
    (output_dir / "worldcup2027.json").write_text(
        json.dumps(data, separators=(",", ":")), encoding="utf-8"
    )
