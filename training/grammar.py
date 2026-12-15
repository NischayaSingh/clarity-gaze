"""
Compositional examples: official sentences assembled from parts, each part with
its plain form. The subjects, objects and places vary widely, so a model cannot
memorise sentences; it has to learn to turn the official connectives into plain
ones while copying the facts.
"""
import random

SUBJECTS = """applicants students tenants passengers policyholders employees cardholders visitors trainees shopkeepers bidders
pensioners borrowers members patients residents consumers depositors candidates exporters drivers owners contractors
researchers participants nurses teachers farmers hawkers guests subscribers volunteers licensees allottees suppliers""".split()
ADJ = """annual monthly valid original revised signed attested medical income trade parking library hostel travel water power
electricity property vehicle building export import safety fire health school bank loan insurance rental registration
examination admission entry service connection security caution processing renewal transfer migration digital printed""".split()
NOUNS = """licence certificate statement form receipt report pass card permit fee deposit bill return declaration application
agreement bond invoice record book ticket slip undertaking estimate plan schedule badge voucher challan policy passbook""".split()
PLACES = """office counter gate hall hostel library campus clinic depot station museum factory warehouse laboratory
branch terminal premises reception""".split()
AUTHORITY = ["the warden", "the registrar", "the branch manager", "the department head", "the principal", "the inspector",
             "the transport office", "the help desk", "the secretary", "the municipal office", "the supervisor", "the bank"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
# (official verb, plain verb)
VERBS = [("furnish", "give"), ("submit", "send"), ("remit", "pay"), ("deposit", "deposit"), ("renew", "renew"), ("surrender", "return"),
         ("produce", "show"), ("procure", "get"), ("display", "show"), ("retain", "keep"), ("lodge", "file"), ("collect", "collect"),
         ("update", "update"), ("verify", "check"), ("obtain", "get")]


def money(rng):
    n = rng.choice([20, 25, 40, 50, 75, 100, 120, 200, 250, 300, 350, 500, 600, 750, 800, 1000, 1200, 1500, 2000, 2500, 3000, 5000, 10000, 15000, 20000])
    return f"Rs. {n:,}"


def date(rng):
    return f"{rng.randint(1, 30)} {rng.choice(MONTHS)}"


def thing(rng):
    return f"{rng.choice(ADJ)} {rng.choice(NOUNS)}"


def when(rng):
    n, d = rng.choice([2, 3, 5, 7, 10, 14, 15, 21, 30, 45, 48, 60, 90]), date(rng)
    unit = rng.choice(["days", "days", "days", "hours", "working days"])
    event = rng.choice(["delivery", "admission", "cancellation", "receipt of the notice", "the last examination", "allotment", "purchase"])
    return rng.choice([
        (f"on or before {d}", f"by {d}"), (f"not later than {d}", f"by {d}"), (f"prior to {d}", f"before {d}"),
        (f"within {n} {unit}", f"within {n} {unit}"), (f"within {n} {unit} of {event}", f"within {n} {unit} of {event}"),
        (f"within a period of {n} days from the date of {event}", f"within {n} days of {event}"),
    ])


def penalty(rng):
    a, t = money(rng), thing(rng)
    return rng.choice([
        (f"a late fee of {a} shall be charged", f"a late fee of {a} is charged"),
        (f"a surcharge of {a} shall be imposed", f"an extra charge of {a} is added"),
        (f"a penalty of {a} shall be levied", f"there is a fine of {a}"),
        (f"the {t} shall stand cancelled", f"the {t} will be cancelled"),
        (f"the {t} shall be summarily rejected", f"the {t} will be rejected at once"),
        (f"the {t} shall lapse", f"the {t} will end"),
        ("entry shall be denied", "entry is refused"),
        (f"the {t} is liable to be withdrawn", f"the {t} can be withdrawn"),
        ("no claim shall be entertained", "no claim will be accepted"),
        ("they shall not be permitted to appear in the test", "they cannot take the test"),
    ])


def duty(rng):
    who, (verb, plain), t, (w, pw) = rng.choice(SUBJECTS), rng.choice(VERBS), thing(rng), when(rng)
    who_c = who.capitalize()
    official = rng.choice([
        f"{who_c} shall {verb} the {t} {w}", f"{who_c} are required to {verb} the {t} {w}",
        f"The {t} shall be {verb}{'ed' if not verb.endswith('e') else 'd'} by {who} {w}" if verb in ("furnish", "renew", "collect", "update", "display", "retain", "lodge", "produce", "obtain") else f"{who_c} must {verb} the {t} {w}",
        f"It shall be incumbent upon {who} to {verb} the {t} {w}",
    ])
    return official, f"{who_c} must {plain} the {t} {pw}."


def sentence(rng):
    who, who2 = rng.sample(SUBJECTS, 2)
    Who = who.capitalize()
    t, t2, place, boss = thing(rng), thing(rng), rng.choice(PLACES), rng.choice(AUTHORITY)
    a, n, pct = money(rng), rng.choice([2, 3, 5, 6, 7, 10, 12, 14, 15, 21, 30, 45]), rng.choice([1, 2, 5, 10, 15, 25, 40, 50, 60, 75, 80, 90])
    (verb, plain), (w, pw), (pen, ppen) = rng.choice(VERBS), when(rng), penalty(rng)
    kind = rng.randrange(17)
    if kind == 0:
        o, p = duty(rng)
        return o + ".", [p]
    if kind == 1:
        o, p = duty(rng)
        return f"{o}, failing which {pen}.", [p, f"If not, {ppen}."]
    if kind == 2:
        return (rng.choice([f"No {who[:-1]} shall be permitted to {verb} the {t} at the {place} without the {t2}.",
                            f"{Who} shall not be allowed to {verb} the {t} at the {place} unless they have the {t2}."]),
                [f"{Who} cannot {plain} the {t} at the {place} without the {t2}."])
    if kind == 3:
        return (f"{Who} shall not be permitted to use the {t} inside the {place} at any time.",
                [f"{Who} can never use the {t} inside the {place}."])
    if kind == 4:
        return (f"The use of the {place} is not permitted at any time, except for {who} and {who2}.",
                [f"The {place} cannot be used at any time.", f"Only {who} and {who2} may use it."])
    if kind == 5:
        return (f"No refund of the {t} fee of {a} shall be made, except where the {t2} is cancelled by {boss}.",
                [f"The {t} fee of {a} is not refunded.", f"The one exception is when {boss} cancels the {t2}."])
    if kind == 6:
        return (rng.choice([f"The {t} may be cancelled {w}, in which case {pct} percent of the amount shall be refunded to {who}.",
                            f"A request to cancel the {t} must be lodged {w}, in which case {pct} percent of the amount paid will be returned to {who}."]),
                [f"{Who} can cancel the {t} {pw}.", f"Then they get back {pct} percent of the money."])
    if kind == 7:
        return (f"Complaints regarding the {t} must be lodged {w}; no complaint shall be entertained thereafter.",
                [f"Complaints about the {t} must be filed {pw}.", "After that, no complaint will be accepted."])
    if kind == 8:
        cond = rng.choice([(f"they produce a valid {t2} at the {place}", f"they show a valid {t2} at the {place}"),
                           (f"the {t2} has not been altered", f"the {t2} has not been changed"),
                           (f"all dues have been cleared", "all dues are paid"),
                           (f"they submit the {t2} issued by {boss}", f"they send the {t2} given by {boss}")])
        return (rng.choice([f"The {t} is available to {who}, provided that {cond[0]}.", f"{Who} shall be eligible for the {t}, provided {cond[0]}."]),
                [f"{Who} can get the {t}.", f"This is only if {cond[1]}."])
    if kind == 9:
        return (f"In the event of any change in the {t}, the {who[:-1]} shall intimate {boss} within {n} days.",
                [f"If the {t} changes, the {who[:-1]} must tell {boss} within {n} days."])
    if kind == 10:
        start = rng.choice([("purchase", "it is bought"), ("issue", "it is issued"), ("payment", "it is paid for"), ("registration", "it is registered")])
        return (f"The {t} shall remain valid for a period of {n} months from the date of {start[0]}.",
                [f"The {t} is valid for {n} months from the day {start[1]}."])
    if kind == 11:
        return (f"{Who} who retain the {t} beyond {n} days shall be liable to pay a fine of {a} per day until it is returned.",
                [f"{Who} who keep the {t} for more than {n} days must pay {a} for each day.", "The fine continues until it is returned."])
    if kind == 12:
        return (f"{Who} are advised to {verb} the {t} immediately upon noticing any error; {boss} shall not be responsible for any loss arising before it is so informed.",
                [f"{Who} should {plain} the {t} as soon as they notice an error.", f"{boss[0].upper() + boss[1:]} is not responsible for any loss before being told."])
    if kind == 13:
        return (f"The {who[:-1]} is required to deposit {pct} percent of the amount within {n} days, and the balance shall be paid within {n * 3} days thereafter.",
                [f"The {who[:-1]} must deposit {pct} percent of the amount within {n} days.", f"The rest must be paid within {n * 3} days after that."])
    if kind == 14:
        return (f"{Who} proceeding on leave for more than {n} days are required to obtain prior sanction from {boss}.",
                [f"{Who} who take more than {n} days of leave must first get approval from {boss}."])
    if kind == 15:
        return (f"Notwithstanding anything contained in the {t} rules, {who} who have paid in advance shall not be charged any {t2} fee.",
                [f"{Who} who have paid early are not charged any {t2} fee.", f"This applies even if the {t} rules say otherwise."])
    return (f"The {place} must be vacated within {n} days of the notice, after which a daily charge of {a} will be levied on {who}.",
            [f"{Who} must leave the {place} within {n} days of the notice.", f"After that they are charged {a} each day."])


def example(rng):
    parts = [sentence(rng) for _ in range(rng.choices([1, 2], weights=[3, 1])[0])]
    return {"text": " ".join(o for o, _ in parts), "points": [p for _, ps in parts for p in ps]}


if __name__ == "__main__":
    rng = random.Random(1)
    for _ in range(6):
        print(example(rng))
