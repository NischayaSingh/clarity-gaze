"""
Write training examples: dense official sentences with faithful plain-language
bullet points. Every pair comes from a template written by hand, with random
names, amounts and dates, so the plain version is correct by construction.
No page text from real users or websites is used.
"""
import json
import pathlib
import random

import grammar

OUT = pathlib.Path(__file__).parent / "data"

WHO = [
    "applicants", "students", "account holders", "customers", "consumers", "candidates", "tenants", "employees",
    "pensioners", "policyholders", "cardholders", "borrowers", "passengers", "patients", "residents", "vendors",
    "members", "taxpayers", "subscribers", "farmers", "allottees", "bidders", "visitors", "trainees", "depositors",
]
ADJ = ["income", "residence", "caste", "medical", "identity", "address", "fitness", "transfer", "migration", "bank",
       "insurance", "ownership", "employment", "disability", "character", "tax", "birth", "conduct", "bonafide", "solvency"]
DOC = ["certificate", "statement", "declaration", "form", "receipt", "report", "record", "letter", "passbook", "proof"]
THING = ["application", "claim", "request", "admission", "registration", "allotment", "bid", "nomination", "subscription", "enrolment"]
ACTION = [("open a second account", "a second account"), ("transfer the allotment", "the allotment"),
          ("use the premises for business", "business use of the premises"), ("carry mobile phones into the hall", "mobile phones in the hall"),
          ("sublet the property", "the property"), ("change the examination centre", "the examination centre"),
          ("withdraw the deposit early", "the deposit"), ("alter the meter", "the meter"), ("park inside the campus", "parking inside the campus")]
OFFICE = ["district office", "branch manager", "head office", "registrar", "local authority", "help desk", "institution", "department"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]


def money(rng):
    value = rng.choice([50, 100, 150, 200, 250, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000, 7500, 10000, 25000, 50000, 100000, 250000, 500000])
    if rng.random() < 0.3:
        value += rng.choice([25, 50, 100, 300])
    text = str(value)
    if len(text) > 3:  # Indian digit grouping
        head, tail = text[:-3], text[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        text = ",".join([head, *groups, tail])
    return f"Rs. {text}"


def date(rng):
    return f"{rng.randint(1, 28)} {rng.choice(MONTHS)}" + (f" {rng.choice([2026, 2027, 2028])}" if rng.random() < 0.7 else "")


def slots(rng):
    who = rng.choice(WHO)
    action, thing_done = rng.choice(ACTION)
    return dict(
        who=who, Who=who.capitalize(), one=who[:-1], doc=f"{rng.choice(ADJ)} {rng.choice(DOC)}", doc2=f"{rng.choice(ADJ)} {rng.choice(DOC)}",
        thing=rng.choice(THING), action=action, noun=thing_done, office=rng.choice(OFFICE), date=date(rng), amount=money(rng),
        amount2=money(rng), days=rng.choice([2, 3, 5, 7, 10, 14, 15, 21, 30, 45, 60, 90]), days2=rng.choice([4, 6, 8, 12, 20, 25, 40, 75]),
        pct=rng.choice([1, 2, 4, 5, 8, 10, 12, 14, 18, 25, 50, 75, 90]), mins=rng.choice([10, 15, 20, 30, 45, 60]),
        months=rng.choice([3, 6, 9, 12, 18, 24, 36]), age=rng.choice([18, 21, 25, 40, 60, 65, 70]),
    )


# Each entry: (ways of saying it officially, the plain points).
CLAUSES = [
    (["{Who} shall furnish the {doc} prior to {date}.", "{Who} are required to submit the {doc} on or before {date}.",
      "The {doc} shall be furnished by {who} not later than {date}."],
     ["{Who} must give the {doc} by {date}."]),
    (["{Who} shall furnish the {doc} and the {doc2} prior to {date}, failing which the {thing} shall be rejected.",
      "{Who} are required to submit the {doc} and the {doc2} on or before {date}, failing which the {thing} will be deemed to have been rejected."],
     ["{Who} must give the {doc} and the {doc2} by {date}.", "If they do not, the {thing} will be rejected."]),
    (["In the event that the {thing} is not submitted on or before {date}, it shall be deemed to have been withdrawn.",
      "Where the {thing} is not received by {date}, the same shall be treated as withdrawn."],
     ["If the {thing} is not sent by {date}, it will be treated as withdrawn."]),
    (["A penalty not exceeding {amount} shall be levied on {who} who fail to submit the {doc} within {days} days.",
      "{Who} who fail to furnish the {doc} within {days} days shall be liable to pay a penalty of up to {amount}."],
     ["{Who} must give the {doc} within {days} days.", "If not, they can be fined up to {amount}."]),
    (["The {thing} shall be considered only where the annual family income of the {one} does not exceed {amount}.",
      "Provided that the annual family income does not exceed {amount}, the {thing} of the {one} may be considered."],
     ["The {thing} is considered only if the yearly family income is not more than {amount}."]),
    (["{Who} shall be eligible for the {thing}, provided that they have attained the age of {age} years.",
      "Only those {who} who have completed {age} years of age are eligible for the {thing}."],
     ["{Who} can get the {thing} only if they are at least {age} years old."]),
    (["{Who} shall pay a late fee of {amount}, provided that no late fee shall be levied where the delay is less than {days} days.",
      "A late fee of {amount} is leviable on {who}; however, no late fee shall be charged if the delay is below {days} days."],
     ["{Who} must pay a late fee of {amount}.", "There is no late fee if the delay is less than {days} days."]),
    (["No {one} shall be permitted to enter the premises after the gates have been closed.",
      "Under no circumstances shall any {one} be allowed entry after closure of the gates."],
     ["No {one} may enter after the gates are closed."]),
    (["{Who} shall report at the {office} at least {mins} minutes prior to commencement of the session.",
      "{Who} are required to be present at the {office} not less than {mins} minutes before the session commences."],
     ["{Who} must be at the {office} at least {mins} minutes before the session starts."]),
    (["{Who} shall not {action} without the prior written permission of the {office}.",
      "It is not permissible for {who} to {action} unless written permission has been obtained from the {office} beforehand."],
     ["{Who} must not {action} without written permission from the {office} first."]),
    (["Any loss of the {doc} shall be reported to the {office} within {days} days, in which case no charge shall be levied.",
      "Where the loss of the {doc} is intimated to the {office} within {days} days, no charge is payable."],
     ["Report a lost {doc} to the {office} within {days} days.", "Then there is no charge."]),
    (["Where the delay is between {days} and {days2} days, the liability of the {one} shall be limited to {amount}."],
     ["If the delay is between {days} and {days2} days, the {one} pays at most {amount}."]),
    (["The {office} shall not be liable for any loss arising prior to receipt of intimation from the {one}.",
      "No liability shall accrue to the {office} in respect of any loss occurring before it has been informed by the {one}."],
     ["The {office} is not responsible for any loss before the {one} informs it."]),
    (["The supply is liable to be disconnected without further notice where dues remain unpaid for {days} days, and restoration shall be effected only upon payment of {amount}.",
      "In the event of non-payment of dues for {days} days, the supply may be discontinued without further notice and shall be restored only after {amount} has been paid."],
     ["If dues are not paid for {days} days, the supply can be cut off without another notice.", "It comes back only after {amount} is paid."]),
    (["{Who} hereby undertake to utilise the sanctioned amount exclusively for the stated purpose, failing which the {office} may recall the amount with interest at {pct} percent per annum."],
     ["{Who} promise to use the approved money only for the stated purpose.", "If they do not, the {office} can take the money back with {pct} percent yearly interest."]),
    (["A sum equivalent to {pct} percent of the fee shall be refunded to {who} who apply for cancellation within {days} days.",
      "{Who} seeking cancellation within {days} days shall be entitled to a refund of {pct} percent of the fee."],
     ["{Who} who cancel within {days} days get back {pct} percent of the fee."]),
    (["No refund of the fee of {amount} shall be made under any circumstances."],
     ["The fee of {amount} will never be refunded."]),
    (["The fee of {amount} is non-refundable except where the {thing} is cancelled by the {office}."],
     ["The fee of {amount} is not refunded unless the {office} cancels the {thing}."]),
    (["Notwithstanding anything contained in the earlier rules, {who} shall submit the {doc} afresh every {months} months."],
     ["{Who} must send the {doc} again every {months} months.", "This applies even if earlier rules say otherwise."]),
    (["The {doc} shall remain valid for a period of {months} months from the date of issue, after which the same shall stand cancelled."],
     ["The {doc} is valid for {months} months from the day it is issued.", "After that it is cancelled."]),
    (["{Who} above {age} years of age are exempted from appearing in person, provided they submit a {doc}."],
     ["{Who} over {age} years old need not come in person if they send a {doc}."]),
    (["The {one} shall maintain a minimum balance of {amount}, failing which a charge of {amount2} per month shall be levied."],
     ["The {one} must keep at least {amount} in the account.", "If not, {amount2} is charged each month."]),
    (["{Who} are advised to ascertain that all entries in the {thing} are correct prior to final submission, as no correction shall be permitted thereafter."],
     ["{Who} should check that everything in the {thing} is correct before sending it.", "No changes are allowed after that."]),
    (["Interest at the rate of {pct} percent per annum shall accrue on all amounts remaining unpaid after {date}."],
     ["Amounts not paid by {date} get {pct} percent interest each year."]),
    (["The last date for receipt of the {thing} has been extended up to {date}, and no further extension shall be granted."],
     ["The last date for the {thing} is now {date}.", "It will not be extended again."]),
]


def example(rng):
    count = rng.choices([1, 2, 3], weights=[5, 4, 2])[0]
    text, points = [], []
    for dense, plain in rng.sample(CLAUSES, count):
        values = slots(rng)
        text.append(rng.choice(dense).format(**values))
        points += [p.format(**values) for p in plain]
    return {"text": " ".join(text), "points": points}


if __name__ == "__main__":
    rng = random.Random(7)
    OUT.mkdir(exist_ok=True)
    seen = set()
    rows = []
    while len(rows) < 5400:
        # Mostly compositional sentences, so that they cannot be memorised.
        row = example(rng) if rng.random() < 0.3 else grammar.example(rng)
        if row["text"] not in seen:
            seen.add(row["text"])
            rows.append(row)
    for name, part in (("train", rows[:5000]), ("valid", rows[5000:5200]), ("test", rows[5200:])):
        with open(OUT / f"{name}.jsonl", "w") as handle:
            handle.writelines(json.dumps(r) + "\n" for r in part)
        print(name, len(part))
    print(json.dumps(rows[0], indent=1))
