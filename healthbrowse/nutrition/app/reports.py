"""Both writers use the same rows, warning text and source attribution."""

import functools
import operator
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor
from jinja2 import Environment, FileSystemLoader, StrictUndefined
from weasyprint import HTML

from .models import DISCLAIMER, SOURCE, TITLE

TEMPLATE = Environment(
    loader=FileSystemLoader(Path(__file__).parent),
    autoescape=True,
    undefined=StrictUndefined,
).get_template("report.html")
COLUMNS = [
    "calories_kcal",
    "protein_g",
    "carbs_g",
    "fat_g",
    "fiber_g",
    "sodium_mg",
    "potassium_mg",
]


def number(x):
    if x is None:
        return "N/A"
    if 0 < x < 0.01:
        return "<0.01"
    return f"{x:.2f}".rstrip("0").rstrip(".")


def report_data(plan):
    p = plan["patient_profile"]
    day = datetime.fromtimestamp(plan["generated_at"], UTC).date().isoformat()
    summary = [
        ["Patient", p["name"], "Age / BMI", f"{p['age']} y / {plan['bmi']}"],
        [
            "Activity",
            p["activity_level"].replace("_", " "),
            "BMR estimate",
            number(plan["bmr_kcal"]) + " kcal",
        ],
        [
            "Preference",
            p["dietary_preference"],
            "Daily calorie target*",
            number(plan["tdee_kcal"]) + " kcal",
        ],
        [
            "Conditions",
            ", ".join(p["medical_conditions"]) or "None listed",
            "Allergies",
            ", ".join(p["allergies"]) or "None listed",
        ],
    ]
    daily = plan["daily_totals"]
    labels = {"calories_kcal": "Calories (kcal)", "vitamin_a_rae_ug": "Vit A (µg RAE)"}
    pairs = []
    for k, v in daily.items():
        label, unit = k.rsplit("_", 1)
        pairs.append(
            [
                labels.get(
                    k,
                    label.replace("_", " ").title()
                    + " ("
                    + unit.replace("ug", "µg")
                    + ")",
                ),
                number(v),
            ]
        )
    nutrients = [functools.reduce(operator.iadd, pairs[i::6], []) for i in range(6)]
    rows = [
        [
            "Meal / food",
            "g",
            "kcal",
            "Pro g",
            "Carb g",
            "Fat g",
            "Fiber g",
            "Na mg",
            "K mg",
        ]
    ]
    warnings = []
    for meal in plan["meals"]:
        for food in meal["foods"]:
            slot = meal["slot"].title()
            rows.append(
                [
                    slot + " · " + food["name"],
                    number(food["grams"]),
                    *[number(food["nutrients"][k]) for k in COLUMNS],
                ]
            )
            if food["possible_allergens"]:
                warnings.append(
                    slot
                    + " · "
                    + food["name"]
                    + " — possible match for "
                    + ", ".join(food["possible_allergens"])
                )
    footer = SOURCE
    if any(f["labels"] for m in plan["meals"] for f in m["foods"]):
        footer += " · Additional labels by Edamam"
    return {
        "title": TITLE,
        "stamp": "HEALTHBROWSE AI   /   NUTRITION                                      "
        + day
        + " UTC",
        "tables": [
            ("Patient summary", summary, [18, 32, 23, 27]),
            (
                "Daily nutrients from listed portions",
                nutrients,
                [22, 11, 22, 11, 23, 11],
            ),
            ("Meal schedule", rows, [32, 7, 8, 8, 9, 8, 10, 10, 8]),
        ],
        "note": "* Estimated maintenance (TDEE) using Mifflin-St Jeor and an activity factor. "
        "Listed portions may be incomplete. N/A means missing data.",
        "warnings": warnings,
        "review": plan["review_note"],
        "footer": footer,
        "disclaimer": DISCLAIMER,
    }


def word(data):
    doc = Document()
    s = doc.sections[0]
    s.page_height, s.page_width = Mm(297), Mm(210)
    s.top_margin, s.bottom_margin = Mm(15), Mm(25)
    s.left_margin = s.right_margin = Mm(15)
    s.footer_distance = Mm(9)
    style = doc.styles["Normal"]
    style.font.name = "Calibri"
    style.paragraph_format.space_after = Pt(3)
    style.paragraph_format.line_spacing = 1.05

    def write(par, text, size=9, color="19354A", bold=False):
        run = par.add_run(text)
        run.font.size, run.bold, run.font.color.rgb = (
            Pt(size),
            bold,
            RGBColor.from_string(color),
        )

    write(
        doc.paragraphs[0] if doc.paragraphs else doc.add_paragraph(),
        data["stamp"],
        10,
        "00695E",
        True,
    )
    write(doc.add_paragraph(), data["title"], 20, bold=True)
    for index, (heading, rows, widths) in enumerate(data["tables"]):
        par = doc.add_paragraph()
        par.paragraph_format.space_before = Pt(6)
        par.paragraph_format.keep_with_next = True
        write(par, heading, 12, "00695E", True)
        table = doc.add_table(rows=0, cols=len(widths))
        table.autofit = False
        for col, w in zip(table.columns, widths):
            col.width = Mm(1.8 * w)
        for i, values in enumerate(rows):
            row = table.add_row()
            header = index == 2 and i == 0
            props = row._tr.get_or_add_trPr()
            props.append(OxmlElement("w:cantSplit"))
            if header:
                props.append(OxmlElement("w:tblHeader"))
            for j, (cell, text) in enumerate(zip(row.cells, values)):
                cell.width = Mm(1.8 * widths[j])
                key = index != 2 and j % 2 == 0
                shade = OxmlElement("w:shd")
                shade.set(
                    qn("w:fill"),
                    "095D59"
                    if header
                    else ("DCF2ED" if key else ("F0F6F8" if i % 2 else "F8FAFB")),
                )
                cell._tc.get_or_add_tcPr().append(shade)
                par = cell.paragraphs[0]
                par.paragraph_format.space_before = Pt(3)
                write(
                    par,
                    text,
                    8 if index == 2 else 9,
                    "FFFFFF" if header else "19354A",
                    header or key,
                )
        if index == 0:
            write(doc.add_paragraph(), data["note"], 8)
            for warning in data["warnings"]:
                write(doc.add_paragraph(), warning, 9, "A13418", True)
            write(doc.add_paragraph(), data["review"], 9, "794019")
    write(s.footer.paragraphs[0], data["footer"], 8, "00695E", True)
    write(s.footer.add_paragraph(), data["disclaimer"], 8)
    stream = BytesIO()
    doc.save(stream)
    return stream.getvalue()


def deny_resource(*args, **kwargs):
    raise ValueError("External resources prohibited")


def render(plan, fmt):
    data = report_data(plan)
    if fmt == "docx":
        return word(data)
    return HTML(string=TEMPLATE.render(**data), url_fetcher=deny_resource).write_pdf()
