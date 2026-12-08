"""Writes design/data/*.json from balance_sim.py (numbers) and GDD_draft.md (names, NAIA tags).
Until M1 these two are the source and the JSON is generated; from M1 on the JSON files are the source.
Run: python3 export_data.py
"""
import sys
sys.exit('retired at M1: the JSON in game/src/data is the source now; edit it there (npm test checks it).')
import json, os, random, re
import balance_sim as b

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'data')
GDD = open(os.path.join(HERE, 'GDD_draft.md'), encoding='utf-8').read()
RAR = ['C', 'U', 'R', 'RR', 'SR', 'SSR', 'UR', 'GR']
AKEY = {'RED': 'R', 'GREEN': 'G', 'BLUE': 'B'}
AKO = {'RED': '레드', 'GREEN': '그린', 'BLUE': '블루'}

# --- rarities (HP/ATK are display-only ranges, Q7) ---
rarities = [dict(id=r, order=i, basePrice=b.BASE[r], hp=hp, atk=atk, frame=fr, revealSeconds=sec)
            for i, (r, hp, atk, fr, sec) in enumerate(zip(
                RAR,
                [[60, 100], [80, 130], [110, 160], [140, 200], [180, 250], [230, 300], [280, 360], [350, 450]],
                [[20, 50], [30, 70], [50, 90], [70, 120], [100, 160], [140, 200], [180, 250], [230, 320]],
                ['무광 회색', '은박', '푸른 금속', '무지개 테두리', '홀로 포일', '금박 장식', '프리즘 크리스탈', '흑금 (풀아트)'],
                [0.3, 0.35, 0.5, 0.7, 1.0, 1.6, 2.5, 4.0]))]

# --- characters and units, parsed from GDD section 10 / 5 tables ---
chars = []
for m in re.finditer(r'^\| ([RGB])(\d) \| (.+?) \| (.+?) / (U\d) \| `(.+?)` \|$', GDD, re.M):
    k, i, name, role, unit, tags = m.groups()
    attr = next(a for a, v in AKEY.items() if v == k)
    chars.append(dict(id=k + i, attr=attr, index=int(i), name=name, role=role, unit=unit,
                      popularity=b.POP[int(i)], rarities=b.CHAR_SET[int(i)], naiaTags=tags))
chars.sort(key=lambda c: (b.ATTRS.index(c['attr']), c['index']))
by_name = {c['name']: c['id'] for c in chars}
units = []
for m in re.finditer(r'^\| (U\d) (.+?) \| (\S+) / (\S+) / (\S+) \|$', GDD, re.M):
    uid, name, *members = m.groups()
    units.append(dict(id=uid, name=name, members=[by_name[n] for n in members]))

# --- cards: same order as the sim (attribute, character, rarity), numbered ST-001..ST-120 ---
cards = []
for n, (a, cg, r, price) in enumerate(b.CARDS, 1):
    ch = chars[cg]
    rng = random.Random(n)  # display stats: fixed per card number
    lo, hi = rarities[RAR.index(r)]['hp']; hp = rng.randrange(lo, hi + 1, 10)
    lo, hi = rarities[RAR.index(r)]['atk']; atk = rng.randrange(lo, hi + 1, 10)
    dup = sum(1 for c in cards if c['char'] == ch['id'] and c['rarity'] == r)
    cards.append(dict(id=f'ST-{n:03d}', set='starter', no=n, char=ch['id'], attr=b.ATTRS[a], rarity=r,
                      artVariant=r if dup == 0 else f'{r}{dup + 1}', price=round(price, 4), hp=hp, atk=atk))
cid = [c['id'] for c in cards]

# --- combos: rule-based slots, checked below against the sim's card sets ---
combos = []
for cb in b.make_combos():
    key, base = cb[0], cb[1]
    typ = re.match(r'[a-z]+', key).group()
    tail = key[len(typ):]
    if typ in ('album', 'grand'):
        slots = [{'card': cid[next(iter(s))]} for s in cb[2]]
    elif typ == 'unit':
        slots = [{'char': f'{AKEY[a]}{tail}'} for a in b.ATTRS]
    elif typ == 'tri':
        slots = [{'attr': a, 'rarity': tail} for a in b.ATTRS]
    else:  # straight / high / royal of one attribute
        attr = b.ATTRS[int(tail)]
        slots = [{'attr': attr, 'rarity': b.CARDS[next(iter(s))][2]} for s in cb[2]]
    if typ == 'album':
        name = '앨범: ' + chars[int(tail)]['name']
    elif typ == 'tri':
        name = {'UR': 'UR 트리니티', 'GR': '신들의 강림'}.get(tail, f'트라이컬러 {tail}')
    elif typ == 'unit':
        name = units[int(tail)]['name']
    elif typ == 'grand':
        name = '그랜드 컬렉션'
    else:
        name = f"{AKO[b.ATTRS[int(tail)]]} {dict(straight='스트레이트', high='하이 스트레이트', royal='로열 스트레이트')[typ]}"
    cid_ = dict(album=lambda: chars[int(tail)]['id'], unit=lambda: f'U{tail}', tri=lambda: tail,
                grand=lambda: '').get(typ, lambda: b.ATTRS[int(tail)])()
    combos.append(dict(id=f'{typ}-{cid_}' if cid_ else typ, type=typ, name=name, baseMult=base,
                       tickets=3 if typ == 'grand' else 0 if typ == 'album' else 1, slots=slots))

# --- goods (sim order) ---
GOODS_IDS = ['can-badge-red', 'can-badge-green', 'can-badge-blue', 'common-sticker-pack', 'card-sleeve',
             'coupon-keyring', 'photocard', 'piggy-bank', 'ticket-holder', 'acrylic-stand-red', 'acrylic-stand-green',
             'acrylic-stand-blue', 'toploader', 'clover-keyring', 'mini-ticker', 'binder-pocket', 'collector-note',
             'shopping-bag', 'acrylic-showcase', 'vip-card', 'glitter-keyring', 'scale-figure-red', 'scale-figure-green',
             'scale-figure-blue', 'gold-sleeve', 'gold-toploader', 'starlight-holo', 'bigshot-card', 'completion-trophy',
             'life-size-panel', 'limited-tapestry', 'crystal-figure', 'goddess-trophy', 'autograph-board',
             'god-pack-press', 'champion-playmat']


def effect(kind, p):
    A = b.ATTRS
    return {
        'attr_mult': lambda: dict(type='attrSaleMult', attr=A[p[0]], mult=p[1]),
        'rar_mult': lambda: dict(type='raritySaleMult', rarities=list(p[0]), mult=p[1]),
        'all_mult': lambda: dict(type='allSaleMult', mult=p),
        'new_mult': lambda: dict(type='newSaleMult', mult=p),
        'tapestry': lambda: dict(type='perComboSaleBonus', perCombo=p),
        'mkt_lo': lambda: dict(type='marketRange', lo=p),
        'mkt_hi': lambda: dict(type='marketRange', hi=p),
        'mkt_bigshot': lambda: dict(type='marketRange', lo=p[0], hi=p[1]),
        'esc': lambda: dict(type='packEscalation', total=p),
        'interest': lambda: dict(type='interestRate', total=p),
        't_settle': lambda: dict(type='settleTickets', total=p),
        't_unbought': lambda: dict(type='unboughtTickets', total=p),
        'attr_both': lambda: dict(type='attrWeightAndSale', attr=A[p[0]], weight=p[1], mult=p[2]),
        'growth': lambda: dict(type='masteryGrowthMult', mult=p),
        'pocket': lambda: dict(type='storageSlots', add=p),
        'trophy': lambda: dict(type='masteryOnComplete', sales=p),
        'autograph': lambda: dict(type='comboBaseAdd', add=p),
        'free': lambda: dict(type='freePacks', add=p),
        'stock': lambda: dict(type='shelfStock', add=p),
        'god': lambda: dict(type='godRateMult', mult=p),
        'slotR': lambda: dict(type='lowSlotsRPlus', slots=p),
        'god_first': lambda: dict(type='firstPackGodChance', chance=p),
        'clover': lambda: dict(type='slot5HighOddsMult', mult=p),
        'holo': lambda: dict(type='slot67HighOddsMult', mult=p),
        'goddess': lambda: dict(type='grOddsAndSaleMult', mult=p),
        'playmat': lambda: dict(type='slot7NoRR'),
    }[kind]()


goods = [dict(id=gid, name=name, star=star, effect=effect(kind, p))
         for gid, (name, star, kind, p) in zip(GOODS_IDS, b.GOODS)]

# --- packs, economy, grading ---
packs = dict(layout=['low'] * 4 + ['slot5', 'slot6', 'slot7'], godLayout=['godLow'] * 4 + ['godHigh'] * 3,
             tables={k2: b.SLOT[k] for k, k2 in (('low', 'low'), (5, 'slot5'), (6, 'slot6'), (7, 'slot7'),
                                                  ('god_low', 'godLow'), ('god_high', 'godHigh'))},
             godRate=b.GOD_RATE, godOnBoughtPacksOnly=True)
economy = dict(
    startMoney=b.START_MONEY, quotas=[round(t) for t in b.TARGETS], masteryGrowth=b.GROWTH, interest=b.INTEREST,
    market=dict(lo=b.MARKET[0], hi=b.MARKET[1], reroll='perStage'),
    shelf=dict(freePacks=b.FREE, stock=b.STOCK, minPrice=5, quotaFrac=b.PACK_FRAC, escalation=b.ESC),
    tickets=dict(settle=b.T_SETTLE, perUnboughtPack=b.T_UNBOUGHT),
    goods=dict(slots=b.GOODS_SLOTS, costByStar={str(k): v for k, v in b.GOODS_COST.items()}, sellBack=0.5, reroll=1),
    merchant=dict(afterStages=list(range(3, 25, 3)), offers=4,
                  starWeightsByVisit=[b.star_weights(v) for v in range(8)]),
    binder=dict(storageSlots=b.GRADE_SLOTS))
LABELS = {10: 'GEM MINT', 9: 'MINT', 8: 'NM-MT', 7: 'NM', 6: 'EX-MT', 5: 'EX', 4: 'VG-EX', 3: 'VG', 2: 'GOOD', 1: 'POOR'}
grading = dict(company='QSA', unlockStage=b.GRADE_UNLOCK, feeRate=b.GRADE_FEE, tutorialFree=True,
               lastStageAllowed=len(b.TARGETS) - 1,
               grades=[dict(grade=g, label=LABELS[g], pct=p, mult=m) for g, p, m in b.GRADES])

# --- checks ---
assert len(chars) == 30 and len(units) == 10 and all(len(u['members']) == 3 for u in units)
assert all(c['unit'] == f"U{c['index']}" for c in chars)
assert len(cards) == 120 and len(set(cid)) == 120
assert {r: sum(c['rarity'] == r for c in cards) for r in RAR} == dict(C=39, U=30, R=18, RR=12, SR=9, SSR=6, UR=3, GR=3)


def resolve(slot):
    if 'card' in slot:
        return frozenset([cid.index(slot['card'])])
    if 'char' in slot:
        return frozenset(i for i, c in enumerate(cards) if c['char'] == slot['char'])
    return frozenset(i for i, c in enumerate(cards) if c['attr'] == slot['attr'] and c['rarity'] == slot['rarity'])


sim_combos = b.make_combos()
assert len(combos) == len(sim_combos) == 58
for js, sim in zip(combos, sim_combos):
    assert [resolve(s) for s in js['slots']] == list(sim[2]), js['id']
    assert js['baseMult'] == sim[1]
assert len(goods) == 36 and len({g['id'] for g in goods}) == 36
assert all(abs(sum(t.values()) - 100) < 1e-9 for t in packs['tables'].values())
assert sum(g['pct'] for g in grading['grades']) == 100
assert len(economy['quotas']) == 25 and economy['quotas'][-1] == 10 ** 12
assert all(x < y for x, y in zip(economy['quotas'], economy['quotas'][1:]))

os.makedirs(OUT, exist_ok=True)
for name, obj in dict(rarities=dict(rarities=rarities), characters=dict(units=units, characters=chars),
                      cards=dict(cards=cards), combos=dict(combos=combos), goods=dict(goods=goods),
                      packs=packs, economy=economy, grading=grading).items():
    with open(os.path.join(OUT, f'{name}.json'), 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write('\n')
print('ok:', len(cards), 'cards,', len(combos), 'combos,', len(goods), 'goods ->', OUT)
