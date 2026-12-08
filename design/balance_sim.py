"""Balance sim for the card-pack roguelike (design draft, not game code).
FROZEN at v0.7 as a reference. Since M1 the game's own sim (game/: npm run sim) is the one to tune with.
Run: python3 balance_sim.py [runs] [growth]
Models: slot odds, prices, market range, combos (multiplicative) + mastery growth,
economy v0.2 (quota paid at settlement, capped pack shelf, surplus interest, tickets), the real goods list
QSA grading (v0.4+) and a per-stage market for each card (v0.7).
"""
import random, sys

ATTRS = ['RED', 'GREEN', 'BLUE']
# rarity set per character slot (same for each attribute): 10 chars x 4 cards = 40 / attribute
CHAR_SET = [['C', 'U', 'SSR', 'GR'], ['C', 'U', 'SSR', 'UR'],
            ['C', 'U', 'R', 'SR'], ['C', 'U', 'R', 'SR'], ['C', 'U', 'R', 'SR'],
            ['C', 'U', 'R', 'RR'], ['C', 'U', 'R', 'RR'], ['C', 'U', 'R', 'RR'],
            ['C', 'C', 'U', 'RR'], ['C', 'C', 'C', 'U']]
BASE = {'C': 0.10, 'U': 0.25, 'R': 0.60, 'RR': 1.5, 'SR': 4, 'SSR': 10, 'UR': 30, 'GR': 100}
POP = [1.5, 1.3, 1.15, 1.1, 1.05, 1.0, 0.95, 0.9, 0.85, 0.8]  # character popularity -> price factor
SLOT = {  # percent
    'low': {'C': 75, 'U': 22, 'R': 3},                                       # slot 1-4
    5: {'R': 70, 'RR': 20, 'SR': 7, 'SSR': 2.5, 'UR': 0.4, 'GR': 0.1},       # slot 5: R+
    6: {'RR': 70, 'SR': 20, 'SSR': 7, 'UR': 2.4, 'GR': 0.6},                 # slot 6: RR+
    7: {'RR': 50, 'SR': 28, 'SSR': 14, 'UR': 6, 'GR': 2},                    # slot 7: RR+ boosted
    'god_low': {'SR': 60, 'SSR': 28, 'UR': 9, 'GR': 3},                      # god pack slot 1-4
    'god_high': {'SSR': 55, 'UR': 30, 'GR': 15},                             # god pack slot 5-7
}
HIGH = ('SR', 'SSR', 'UR', 'GR')
GOD_RATE = 0.003  # on purchased packs
GROWTH = 0.6      # combo mastery: each member-card sale adds GROWTH x base multiplier -> base x (1 + 0.6 x sales)


def make_targets(start=20, early=1.2, mid=(2.2, 6.5), late=(3.0, 3.666)):
    """early: fixed growth/stage. mid/late: per-stage growth ramps linearly between the pair."""
    t = [start * early ** i for i in range(7)]                      # stage 1-7
    for a, z in (mid, late):                                        # stage 8-16, 17-25
        for i in range(9):
            t.append(t[-1] * (a + (z - a) * i / 8))
    return t


TARGETS = make_targets()
TARGETS[-1] = 1e12  # final quota is exactly 1조 (the curve itself lands within 0.01% of it)
MULT_EXP = 1.0    # tuning knob: combo multiplier = listed ** MULT_EXP

# --- economy v0.2 (CloverPit-inspired) ---
STOCK = 5         # buyable packs per stage on the shelf (like CloverPit's limited spins per round)
FREE = 3          # free packs per stage
PACK_FRAC = 0.03  # pack base price = max($5, PACK_FRAC * quota); x ESC per pack bought this stage
ESC = 1.5
BOT_RESERVE = 0.5 # bot: keeps selling until money >= quota x (1 + this), to fund next stage's packs
BUY_FRAC = 0.3    # bot: buys an optional pack only if it costs <= this share of the projected surplus
START_MONEY = 10.0  # CloverPit pre-deposits part of the first debt
INTEREST = 0.10   # surplus left after paying the quota earns this at settlement
MARKET = (0.9, 1.1)
T_SETTLE, T_UNBOUGHT = 1, 1               # tickets per settlement / per shelf pack left unbought
GOODS_COST = {1: 3, 2: 6, 3: 10, 4: 15}   # tickets; sell back for half (floor)
GOODS_SLOTS = 8

# --- QSA grading (GDD 7-1): send a stored card off for a fee, the slab comes back next stage ---
GRADE_UNLOCK = 4    # until the grading tutorial (at stage 4) is done; afterwards open from stage 1
GRADE_FEE = 0.2     # share of the card's current sale value, paid up front
GRADE_SLOTS = 8     # cards out for grading sit in the binder's storage pockets
# grade, %, sale mult. 5 = original price; each grade below 5 cuts 20% of it. EV x2.26
GRADES = ((10, 5, 15), (9, 10, 5), (8, 15, 2), (7, 15, 1.5), (6, 15, 1.2),
          (5, 15, 1), (4, 10, 0.8), (3, 8, 0.6), (2, 4, 0.4), (1, 3, 0.2))
GRADE_MIN = 0.02    # bot: grades a card only if it is worth >= this share of the quota
GRADE_RESERVE = BOT_RESERVE  # bot: grades only with this much spare cash above the quota

# --- goods catalog (GDD section 7): (name, star, effect, param) ---
GOODS = [
    ('캔뱃지(레드)', 1, 'attr_mult', (0, 1.5)), ('캔뱃지(그린)', 1, 'attr_mult', (1, 1.5)),
    ('캔뱃지(블루)', 1, 'attr_mult', (2, 1.5)), ('커먼 스티커팩', 1, 'rar_mult', (('C', 'U'), 2.5)),
    ('카드 슬리브', 1, 'mkt_lo', 1.0), ('할인 쿠폰 키링', 1, 'esc', 1.3), ('포토카드', 1, 'new_mult', 1.5),
    ('돼지 저금통', 1, 'interest', 0.3), ('티켓 홀더', 1, 't_settle', 3),
    ('아크릴 스탠드(레드)', 2, 'attr_both', (0, 2, 1.3)), ('아크릴 스탠드(그린)', 2, 'attr_both', (1, 2, 1.3)),
    ('아크릴 스탠드(블루)', 2, 'attr_both', (2, 2, 1.3)), ('탑로더', 2, 'rar_mult', (('RR', 'SR'), 2)),
    ('네잎클로버 키링', 2, 'clover', 4), ('미니 시세 전광판', 2, 'mkt_hi', 1.3),
    ('바인더 확장 포켓', 2, 'pocket', 4), ('컬렉터 노트', 2, 'growth', 2), ('굿즈샵 쇼핑백', 2, 'free', 1),
    ('아크릴 진열장', 2, 'stock', 3), ('VIP 회원카드', 2, 't_unbought', 3), ('반짝이 팩 키링', 2, 'god', 10),
    ('스케일 피규어(레드)', 3, 'attr_mult', (0, 3)), ('스케일 피규어(그린)', 3, 'attr_mult', (1, 3)),
    ('스케일 피규어(블루)', 3, 'attr_mult', (2, 3)), ('황금 슬리브', 3, 'rar_mult', (('SSR', 'UR', 'GR'), 2)),
    ('골드 탑로더', 3, 'slotR', 2), ('별빛 홀로 스티커', 3, 'holo', 2.5), 
    ('큰손 명함', 3, 'mkt_bigshot', (1.0, 1.5)), ('완성 트로피', 3, 'trophy', 10),
    ('등신대 패널', 4, 'all_mult', 2.5), ('한정판 태피스트리', 4, 'tapestry', 0.2), ('크리스탈 피규어', 4, 'growth', 3),
    ('여신의 트로피', 4, 'goddess', 2.5), ('사인 색지', 4, 'autograph', 4), ('갓 팩 프레스기', 4, 'god_first', 0.2),
    ('챔피언 플레이매트', 4, 'playmat', True),
]
SALE_EFFECTS = {'attr_mult', 'rar_mult', 'all_mult', 'tapestry', 'growth', 'autograph', 'trophy'}

LOG = []        # (stage, money at settlement / quota, packs bought, tickets, goods count) for diagnostics
RUN_INFO = {}   # last run: goods owned at each settlement {stage: tuple(goods idx)}, god packs opened
CARDS = []  # (attr, char_global, rarity, base_price)
for a, attr in enumerate(ATTRS):
    for c, rs in enumerate(CHAR_SET):
        for r in rs:
            CARDS.append((a, a * 10 + c, r, BASE[r] * POP[c]))
BY_RAR = {}
for i, cd in enumerate(CARDS):
    BY_RAR.setdefault(cd[2], []).append(i)


def ids(pred):
    return frozenset(i for i, cd in enumerate(CARDS) if pred(cd))


def make_combos():
    cs = []  # [name, base_mult, slots(list of frozenset), filled(list), mult]
    def add(name, m, slots): cs.append([name, m ** MULT_EXP, slots, [None] * len(slots), m ** MULT_EXP])
    for ch in range(30):
        mine = [i for i, cd in enumerate(CARDS) if cd[1] == ch]
        top = {CARDS[i][2] for i in mine}
        add(f'album{ch}', 3.3 if top & {'UR', 'GR'} else 2.5, [frozenset([i]) for i in mine])
    for a in range(3):
        for name, rs, m in (('straight', ['C', 'U', 'R', 'RR', 'SR'], 3),
                            ('high', ['RR', 'SR', 'SSR', 'UR'], 6),
                            ('royal', ['SR', 'SSR', 'UR', 'GR'], 12.5)):
            add(f'{name}{a}', m, [ids(lambda cd, r=r: cd[0] == a and cd[2] == r) for r in rs])
    for r, m in (('C', 1.7), ('U', 2), ('R', 2.5), ('RR', 3), ('SR', 4), ('SSR', 5), ('UR', 8), ('GR', 14)):
        add(f'tri{r}', m, [ids(lambda cd, a=a: cd[0] == a and cd[2] == r) for a in range(3)])
    for j in range(10):  # cross-attribute unit: char j of each attribute, any rarity
        add(f'unit{j}', 2.5, [ids(lambda cd, a=a: cd[1] == a * 10 + j) for a in range(3)])
    add('grand', 37, [frozenset([i]) for r in ('SSR', 'UR', 'GR') for i in BY_RAR[r]])
    return cs


def effects(owned):
    """Fold owned goods into one effect record (recomputed only when goods change)."""
    fx = dict(attr_mult=[1.0] * 3, rar_mult={r: 1.0 for r in BASE}, all_mult=1.0, new_mult=1.0, tapestry=0.0,
              lo=MARKET[0], hi=MARKET[1], esc=ESC, interest=INTEREST, t_settle=T_SETTLE, t_unbought=T_UNBOUGHT,
              attr_w=[1.0] * 3, growth=1.0, grade_slots=GRADE_SLOTS, trophy=0, autograph=0, free=FREE, stock=STOCK, god=1.0, god_first=0.0)
    t = {k: dict(SLOT[k]) for k in ('low', 5, 6, 7)}
    slot_r = 0  # how many of slots 1-4 (counting back from 4) roll on the R+ table
    for g in owned:
        _, _, kind, p = GOODS[g]
        if kind == 'attr_mult': fx['attr_mult'][p[0]] *= p[1]
        elif kind == 'rar_mult':
            for r in p[0]: fx['rar_mult'][r] *= p[1]
        elif kind == 'all_mult': fx['all_mult'] *= p
        elif kind == 'new_mult': fx['new_mult'] *= p
        elif kind == 'tapestry': fx['tapestry'] += p
        elif kind == 'mkt_lo': fx['lo'] = max(fx['lo'], p)
        elif kind == 'mkt_hi': fx['hi'] = max(fx['hi'], p)
        elif kind == 'mkt_bigshot': fx['lo'], fx['hi'] = max(fx['lo'], p[0]), max(fx['hi'], p[1])
        elif kind == 'esc': fx['esc'] = min(fx['esc'], p)
        elif kind == 'interest': fx['interest'] = max(fx['interest'], p)
        elif kind == 't_settle': fx['t_settle'] = p
        elif kind == 't_unbought': fx['t_unbought'] = p
        elif kind == 'attr_both': fx['attr_w'][p[0]] *= p[1]; fx['attr_mult'][p[0]] *= p[2]
        elif kind == 'growth': fx['growth'] *= p
        elif kind == 'pocket': fx['grade_slots'] += p
        elif kind == 'trophy': fx['trophy'] += p
        elif kind == 'autograph': fx['autograph'] += p
        elif kind == 'free': fx['free'] += p
        elif kind == 'stock': fx['stock'] += p
        elif kind == 'god': fx['god'] *= p
        elif kind == 'slotR': slot_r = max(slot_r, p)
        elif kind == 'god_first': fx['god_first'] = max(fx['god_first'], p)
        elif kind == 'clover':
            for r in HIGH: t[5][r] *= p
        elif kind == 'holo':
            for s in (6, 7):
                for r in HIGH:
                    if r in t[s]: t[s][r] *= p  # playmat may already have removed SR
        elif kind == 'goddess':
            for s in t: t[s]['GR'] = t[s].get('GR', 0) * p
            fx['rar_mult']['GR'] *= p
        elif kind == 'playmat':
            t[7] = {r: w for r, w in t[7].items() if r != 'RR'}  # slot 7 SR+ guaranteed
    fx['tables'] = [t['low']] * (4 - slot_r) + [t[5]] * slot_r + [t[6 - 1], t[6], t[7]]
    fx['god_tables'] = [SLOT['god_low']] * 4 + [SLOT['god_high']] * 3
    return fx


def pick(table, rng, attr_w=None):
    x = rng.random() * sum(table.values())
    for r, w in table.items():
        x -= w
        if x <= 0:
            break
    pool = BY_RAR[r]
    if attr_w and attr_w != [1.0, 1.0, 1.0]:
        return rng.choices(pool, [attr_w[CARDS[i][0]] for i in pool])[0]
    return rng.choice(pool)


def open_pack(rng, god=False, fx=None):
    if fx is None:
        tables = [SLOT['low']] * 4 + [SLOT[s] for s in (5, 6, 7)]
        if god:
            tables = [SLOT['god_low']] * 4 + [SLOT['god_high']] * 3
        return [pick(t, rng) for t in tables]
    return [pick(t, rng, fx['attr_w']) for t in (fx['god_tables'] if god else fx['tables'])]


def goods_score(g, active):
    """Bot's rough value of a goods: star first, then sale boosts, attribute goods matching its engine."""
    _, star, kind, p = GOODS[g]
    score = star * 10 + (3 if kind in SALE_EFFECTS else 0) - (8 if kind in ('none', 'pocket') else 0)  # pocket: ~0 in sim
    if kind in ('attr_mult', 'attr_both'):
        counts = [0, 0, 0]
        for c in active:
            counts[CARDS[c][0]] += 1
        score += 4 if counts[p[0]] == max(counts) and max(counts) else -2
    return score


def run(rng, skilled=True, growth=GROWTH, start_goods=(), grade_unlock=GRADE_UNLOCK):
    combos = make_combos()
    by_card = {}  # card -> [(combo, slot)]
    for cb in combos:
        for s, ok in enumerate(cb[2]):
            for i in ok:
                by_card.setdefault(i, []).append((cb, s))
    active = {}   # card -> complete combos it is registered in
    money, tickets, owned, visits, completed = START_MONEY, 0, list(start_goods), 0, 0
    seen, pending = set(), []  # pending: cards out at QSA
    tutorial = grade_unlock > 1  # run before the tutorial is done: the tutorial's submission is free
    fx = effects(owned)
    RUN_INFO.clear(); RUN_INFO['goods'] = {}; RUN_INFO['gods'] = 0; RUN_INFO['graded'] = []  # (stage, grade)

    def value(card, is_new):  # current sale price at this stage's market
        a, _, r, base = CARDS[card]
        v = (base * market[card] * fx['all_mult'] * fx['attr_mult'][a] * fx['rar_mult'][r]
             * (fx['new_mult'] if is_new else 1) * (1 + fx['tapestry'] * completed))
        for cb in active.get(card, ()):
            v *= cb[4] * (cb[1] + fx['autograph']) / cb[1]
        return v

    def grow(card):  # each sale of a member card raises that combo's mastery
        for cb in active.get(card, ()):
            cb[4] += cb[1] * growth * fx['growth']

    for st, quota in enumerate(TARGETS, 1):
        bought, packs, combo_tickets = 0, fx['free'], 0
        market = [rng.uniform(fx['lo'], fx['hi']) for _ in CARDS]  # Q8: each card's price re-rolled per stage
        for card in pending:  # slabs arrive; the bot sells them right away
            grade, _, mult = rng.choices(GRADES, [g[1] for g in GRADES])[0]
            RUN_INFO['graded'].append((st, grade))
            money += value(card, False) * mult
            grow(card)
        pending = []
        free_ev = 0.0  # running estimate of one pack's sale value this stage
        while True:
            if packs == 0:
                if bought >= fx['stock']:
                    break
                price = max(5, PACK_FRAC * quota) * fx['esc'] ** bought
                if money < price or not (money < quota or price <= BUY_FRAC * (money - quota)):
                    break
                money -= price
                bought += 1
                packs = 1
                god = rng.random() < (fx['god_first'] if bought == 1 else 0) or rng.random() < GOD_RATE * fx['god']
                RUN_INFO['gods'] += god
            else:
                god = False
            packs -= 1
            before = money
            for card in open_pack(rng, god, fx):
                is_new = card not in seen
                seen.add(card)
                gap = quota * (1 + BOT_RESERVE) - money
                slots = [(cb, s) for cb, s in by_card.get(card, ()) if cb[3][s] is None] if skilled else []
                if slots and (gap <= 0 or packs * free_ev >= 1.5 * gap):
                    cb, s = max(slots, key=lambda x: x[0][1] / x[0][3].count(None))
                    cb[3][s] = card
                    if None not in cb[3]:
                        completed += 1
                        cb[4] += cb[1] * growth * fx['growth'] * fx['trophy']
                        for c in cb[3]:
                            active.setdefault(c, []).append(cb)
                        combo_tickets += 3 if cb[0] == 'grand' else 0 if cb[0].startswith('album') else 1
                    continue
                v = value(card, is_new)
                if skilled and tutorial and st == grade_unlock:  # tutorial: first card it would sell, no fee
                    tutorial = False
                    pending.append(card)
                    continue
                if (skilled and grade_unlock <= st < 25 and len(pending) < fx['grade_slots']
                        and v >= GRADE_MIN * quota and money - GRADE_FEE * v >= quota * (1 + GRADE_RESERVE)):
                    money -= GRADE_FEE * v  # spare cash: grade instead of selling
                    pending.append(card)
                    continue
                money += v
                grow(card)
            gain = money - before
            free_ev = gain if free_ev == 0 else 0.7 * free_ev + 0.3 * gain
        LOG.append((st, money / quota, bought, tickets, len(owned)))
        RUN_INFO['goods'][st] = tuple(owned)
        if money < quota:  # settlement: the quota is paid, like CloverPit's debt
            return st - 1, money
        money = (money - quota) * (1 + fx['interest'])
        tickets += fx['t_settle'] + fx['t_unbought'] * (fx['stock'] - bought) + combo_tickets
        if st % 3 == 0 and st < 25:  # merchant: 4 offers, star odds rise with visits
            offer = []
            for star in rng.choices([1, 2, 3, 4], star_weights(visits), k=4):
                pool = [g for g, x in enumerate(GOODS) if x[1] == star and g not in owned and g not in offer]
                if pool:
                    offer.append(rng.choice(pool))
            visits += 1
            for g in sorted(offer, key=lambda g: -goods_score(g, active)):
                cost = GOODS_COST[GOODS[g][1]]
                if tickets < cost:
                    continue
                if len(owned) >= GOODS_SLOTS:
                    worst = min(owned, key=lambda o: goods_score(o, active))
                    if goods_score(worst, active) >= goods_score(g, active):
                        continue
                    owned.remove(worst)
                    tickets += GOODS_COST[GOODS[worst][1]] // 2
                tickets -= cost
                owned.append(g)
            fx = effects(owned)
    return 25, money


def star_weights(visit):  # merchant visit 0..7 -> weights for 1..4 stars
    return [max(1.0, 6 - visit), 3.0, 1 + 0.5 * visit, 0.3 * visit]


if __name__ == '__main__':
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 300
    g = float(sys.argv[2]) if len(sys.argv) > 2 else GROWTH
    rng = random.Random(7)
    for label, sk, unlock in (('skilled, no grading', True, 99), ('skilled, before unlock', True, GRADE_UNLOCK),
                              ('skilled, after unlock', True, 1), ('naive(sell all)', False, 99)):
        reached = sorted(run(rng, sk, g, grade_unlock=unlock)[0] for _ in range(n))
        clear = sum(r == 25 for r in reached) / n
        hist = {s: sum(r >= s for r in reached) / n for s in (7, 10, 13, 16, 19, 22, 25)}
        print(f'{label:22s} growth={g} median_stage={reached[n // 2]} final_clear={clear:.1%} survive>={hist}')
