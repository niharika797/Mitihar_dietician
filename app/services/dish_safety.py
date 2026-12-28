"""Which dishes are unsafe for a patient. The one place that decides it.

Every route that puts a dish in front of a patient asks this module, so an allergy choice means
the same thing in plan generation, doctor edits, the pantry and the week view.

A dish is unsafe when any of these is true:
  - an ingredient name, or the dish name, matches a group the patient is allergic to;
  - the doctor who added it said it contains that group (dish_allergens);
  - nobody knows what is in it: no ingredients and no doctor's answer. Unknown is never "safe".

When a word is ambiguous it blocks: a wrongly hidden dish costs variety, a wrongly shown one can
cost a hospital visit. How the word lists were chosen: docs/reference/ALLERGEN_MAP.md.
"""
import re
from collections.abc import Iterable, Mapping
from functools import lru_cache
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.db_models import DishAllergens, FoodItem, Ingredient, RecipeIngredient
from .meal_generator.tag_utils import get_avoid_tags

UNKNOWN = "ingredients unknown"

# Grains and pulses that make a flour, roti or rava wheat-free when they come right before it.
_NOT_WHEAT = (
    r"(?:rice|ragi|nachni|bajra|jowar|jolada|makki|makka|makkai|maize|corn|besan|gram|chickpea|rajgira|amaranth|kuttu|buckwheat|"
    r"singhara|water chestnut|idli|akki|millet|urad(?: dal)?|moong(?: dal)?|soya?|arrowroot|tapioca|coconut|almond|quinoa|dal|"
    r"lentil|sattu|sama|samak|jonna|sajja|banana|potato)"
)

# group: (include, exclude). `exclude` is cut from the text first, so "coconut milk" is not milk,
# but "coconut milk with paneer" still matches paneer.
_GROUPS: dict[str, tuple[str, str]] = {
    "dairy": (
        r"milk|milkshake|curds?|dahi|yogh?urts?|buttermilk|chaa?s|chaach|mattha|mor|moru|butter|makhan|makhani|makhanwala|ghee|"
        r"paneer|chh?ena|cheese|cheesy|mozzarella|cheddar|parmesan|ricotta|feta|cream|creamy|malai|khoya|khoa|mawa|whey|casein|"
        r"lassi|raita|hung|rabri|rabdi|kheer|kulfi|basundi|shrikhand|sandesh|rasgulla|rasmalai|gulab jamun|peda|rabodi|"
        r"barfi|burfi|kadhi|kurma|korma|nutralite|lactose|doodh|thayir|thair|perugu|mosaru|doi|white sauce|bechamel|"
        r"chocolate|custard",
        r"(?:coconut|almond|soya?|oat|rice|cashew|peanut) (?:milk|cream|butter|yogh?urt|curd)|(?:nut|cocoa|apple) butter|"
        r"butter ?(?:beans?|nut|fruit)|cream of tartar|kadhi (?:leaf|leaves|patta)|dairy[- ]free.*|vegan .*",
    ),
    "gluten": (
        r"wheat|maida|atta|flour|all purpose|multi ?grain|soo?ji|suji|semolina|semoila|rava|rawa|barley|jau|triticale|spelt|"
        r"breads?|breadcrumbs?|toast|sandwich(?:es)?|buns?|pav|pau|naans?|kulchas?|bhaturas?|bhature|rotis?|rotlis?|rottis?|"
        r"chapatis?|chapathis?|parathas?|parothas?|porottas?|phulkas?|theplas?|khakhras?|khakras?|puris?|pooris?|luchis?|"
        r"kachoris?|samosas?|mathri|bhakris?|bhakhris?|baatis?|batis?|vermicelli|semiya|semia|seviyan|sevai|macaroni|pasta|"
        r"noodles?|spaghetti|penne|lasagn[ae]|couscous|bulgh?ur|dalia|daliya|lapsi|phyllo|tortillas?|wraps?|rolls?|frankies?|"
        r"pizzas?|burgers?|cakes?|biscuits?|cookies|crackers|pancakes?|waffles?|dumplings?|momos?|soya? sauce|worcestershire|"
        r"soya? chaap|seitan|malt|gluten|oats?|oatmeal|granola|muesli|upma|dhokli|handvo|panjiri|churma|corn ?flakes|papads?|"
        # Hing is sold mixed with flour, often wheat (FSSAI allows it), and these spice mixes contain hing.
        r"asafoetida|hing|heeng|sambh?ar (?:powder|masala)|rasam (?:powder|masala)|chaa?t masala|puliodarai",
        _NOT_WHEAT + r" (?:ka |ki |ke |di )?(?:atta|flour|rava|rawa|rotis?|rottis?|bhakris?|bhakhris?|parathas?|"
        r"puris?|noodles?|vermicelli|sevai|rolls?|upma|cakes?|dumplings?)|buckwheat|rice paper rolls?|"
        r"gluten[- ]free.*|(?:pizza|pasta) seasoning|pav bhaji masala",
    ),
    "tree nuts": (
        r"cashews?|kaju|almonds?|badam|walnuts?|akhrot|pistachios?|pista|pecans?|hazelnuts?|macadamias?|brazil nuts?|"
        r"pine ?nuts?|chilgoza|chironji|charoli|nuts|dry ?fruits?|praline|marzipan|nutella|mewa|shahi",
        r"(?:water|sweet) chestnuts?|fox ?nuts?|lotus nuts?|ground ?nuts?|pea ?nuts?|nut[- ]free",
    ),
    "fish": (
        r"fish|prawns?|shrimps?|crabs?|lobsters?|clams?|mussels?|squids?|calamari|octopus|oysters?|scallops?|shellfish|seafood|"
        r"anchov(?:y|ies)|tuna|salmon|sardines?|mackerel|bangda|trout|cod|tilapia|basa|catfish|pomfret|rohu|rui|hilsa|ilish|"
        r"katla|catla|bhetki|surmai|kingfish|parshe|pabda|koi|aar|maach|mach|macher|meen|machh?li|machh?i|jhinga|chingri|"
        r"chemmeen|eral|royyala|chepala|karimeen|nethili|bombil|worcestershire|thai (?:red|green) curry paste|berma|shidal|"
        r"surimi|caviar|roe",
        r"oyster mushrooms?|fish[- ]free",
    ),
    "eggs": (
        r"eggs?|anda|ande|dim|dimer|mutta|muttai|guddu|omelettes?|omelets?|mayo|mayonnaise|meringue|custard",
        r"egg ?plants?|egg ?less.*|egg[- ]free.*|vegan .*",
    ),
    "soy": (
        r"soya?|soyabeans?|soybeans?|tofu|tempeh|edamame|miso|natto|worcestershire|meal ?maker|nutrela|hoisin|teriyaki|"
        r"manchurian|schezwan|szechuan|hakka|nutralite classic",
        r"soy[- ]free",
    ),
    "peanuts": (
        r"pea ?nuts?|ground ?nuts?|moong ?phali|mung ?phali|mungfali|sing ?dana|sheng ?dana|verkadalai|palli|(?:mixed )?nuts|satay|"
        r"chikki|puliodarai",
        r"(?:cashew|pine|brazil|hazel|wal|macadamia|pecan|tree) ?nuts?|(?:water|sweet) chestnuts?|fox ?nuts?|lotus nuts?|peanut[- ]free",
    ),
    # Not offered as an allergy choice; used to check a dish's Vegetarian / Eggetarian label.
    "meat": (
        r"chicken|murgh?|mutton|lamb|goat|gosht|beef|pork|bacon|ham|sausages?|salami|keema|kheema|kozhi|kodi|turkey|duck|"
        r"liver|nihari|gelatine?",
        r"goat (?:cheese|milk)|vegan .*|turkey berr(?:y|ies)|bombay duck|"
        r"(?:soya?|veg|vegetarian|vegetable|mock|paneer|matar|broccoli|tofu|mushroom|gobi|jackfruit|kathal) (?:keema|kheema|chicken|sausages?)",
    ),
}
_Rx = tuple[re.Pattern[str], re.Pattern[str] | None]
_RX: dict[str, _Rx] = {
    g: (re.compile(rf"\b(?:{inc})\b", re.I), re.compile(rf"\b(?:{exc})\b", re.I)) for g, (inc, exc) in _GROUPS.items()
}
ALLERGEN_GROUPS = tuple(g for g in _GROUPS if g != "meat")

# The patient app's own choices, matched whole because some contain a slash.
_LABELS = {
    "dairy / lactose": "dairy", "gluten / wheat": "gluten", "tree nuts": "tree nuts", "shellfish / fish": "fish",
    "eggs": "eggs", "soy": "soy", "peanuts": "peanuts",
}
# Typed words that name a whole group. "nuts" alone is unclear, so it means both kinds.
_GROUP_WORDS = {
    **dict.fromkeys(("dairy", "diary", "casein", "whey"), ("dairy",)),
    **dict.fromkeys(("celiac", "coeliac", "glutin"), ("gluten",)),
    **dict.fromkeys(("fishes", "sea food", "sea foods", "crustacean", "crustaceans", "mollusc", "molluscs", "mollusk", "mollusks"),
                    ("fish",)),
    **dict.fromkeys(("non veg", "non-veg", "nonveg", "non vegetarian", "non-vegetarian"), ("meat", "fish", "eggs")),
    "moongfali": ("peanuts",), "nut": ("tree nuts", "peanuts"), "nuts": ("tree nuts", "peanuts"),
    "tree nut": ("tree nuts",), "treenut": ("tree nuts",), "treenuts": ("tree nuts",), "red meat": ("meat",), "meat": ("meat",),
}
# Other foods people type, with the names the recipe data uses for them.
_SYNONYMS = {
    "brinjal": "brinjals?|egg ?plants?|baingan|aubergines?|vankaya|kathirikai|badanekaa?yi",
    "mustard": "mustard|rai|sarson|rye|kasundi|dijon|shorshe|panch ?(?:phoran|phoron|four)|panchon|achari|pickles?",      # "rye" in the recipe data is rai
    "sesame": "sesame|til|gingell?y|ellu|nuvvulu|tahini|goda masala|idli dosa podi|puliodarai",
    "coconut": "coconuts?|nariyal|kopra|copra|thengai|kobbari",
    "chickpea": "chickpeas?|besan|gram flour|chana|channa|chole|bengal gram|roasted gram|gram lentils|kabuli|khaman|bhuj?ia|boondi|sev|save",
    "corn": "corn|maize|makki|makka|makai|polenta",
    "lentil": "lentils?|dals?|daal|masoor|toor|tur|arhar|moong|mung|urad|gram|sambar|sambhar",
    "mushroom": "mushrooms?|khumb",
    "okra": "okra|bhindi|lady ?finger|ladies finger",
    "potato": "potato(?:es)?|aloo|alu",
    "garlic": "garlic|lahsun|lehsun",
    "onion": "onions?|shallots?|pyaz|pyaaz",
    "tomato": "tomato(?:es)?|ketchup|tamatar",
    "asafoetida": "asafoetida|hing|heeng",
    "banana": "bananas?|plantains?|kela|pazham",
    "chilli": "chill?i(?:e?s)?|mirch|mirchi|jalapenos?|capsicum|sriracha",
    "fenugreek": "fenugreek|methi",
    "peas": "peas?|matar|mutter",
    "jackfruit": "jackfruit|kathal",
    "citrus": "lemons?|limes?|oranges?|citrus",
    "strawberry": "strawberr(?:y|ies)|starwberry",
    "beans": "(?:kidney )?beans?|rajma|lobia|cowpeas?|black ?eyed peas?",
    # Last on purpose: a narrower entry above wins for "dal" or "peas".
    "legumes": "legumes?|pulses?|lentils?|dals?|daal|masoor|toor|tur|arhar|moong|mung|urad|gram|sambar|sambhar|chickpeas?|besan|chana|"
               "channa|chole|kabuli|beans?|rajma|lobia|cowpeas?|peas?|matar",
}
_NONE = {"", "none", "no", "nil", "na", "n", "nothing", "nope", "-"}
_FILLER = re.compile(
    r"\b(?:allerg(?:y|ies|ic)|intoleran(?:t|ce)|to|products?|items?|all|any|raw|every|kinds?|types?|of|i|am|have|an|a|known|diseases?)\b", re.I)
_TAIL = re.compile(r" (?:seeds?|oils?|fruits?|powder)$")      # "mustard oil" means mustard

# Shown name -> pattern pair. A name outside ALLERGEN_GROUPS is a food the patient typed.
Restrictions = dict[str, _Rx]


def restrictions(allergies: Iterable[str] | None, conditions: Iterable[str] | None = None) -> Restrictions:
    """What must be kept out of this patient's food."""
    out: Restrictions = {}
    if "Celiac Disease" in (conditions or ()):
        out["gluten"] = _RX["gluten"]
    for raw in allergies or ():
        text = " ".join(str(raw).lower().split())
        if group := _LABELS.get(text):
            out[group] = _RX[group]
            continue
        for part in re.split(r"[,;/&+\n]|\band\b|\bor\b", text):
            word = " ".join(_FILLER.sub(" ", part).split()).strip(" .()")
            if word in _NONE:
                continue
            short = _TAIL.sub("", word)
            if key := next((k for k, rx in _SYNONYMS.items() if re.fullmatch(rx, word) or re.fullmatch(rx, short)), None):
                out[key] = (re.compile(rf"\b(?:{_SYNONYMS[key]})\b", re.I), None)
                if key == "legumes":      # soy and peanuts are legumes too, but have their own lists
                    out.update({g: _RX[g] for g in ("soy", "peanuts")})
            elif groups := _GROUP_WORDS.get(word) or tuple(g for g in ALLERGEN_GROUPS if _hits(_RX[g], word)):
                out.update({g: _RX[g] for g in groups})
            else:
                stem = re.sub(r"(?:es|s)$", "", word) if len(word) > 4 else word
                out[word] = (re.compile(rf"\b{re.escape(stem)}(?:e?s)?\b", re.I), None)
    return out


@lru_cache(maxsize=65536)
def _hits(rx: _Rx, text: str) -> bool:
    match, unless = rx
    text = " ".join(text.split())
    return bool(match.search(unless.sub(" ", text) if unless else text))


def matches(res: Restrictions, text: str) -> list[str]:
    """Names of the restrictions this ingredient or dish name breaks."""
    return [name for name, rx in res.items() if _hits(rx, text)]


def suggest_allergens(*texts: str) -> list[str]:
    """Allergen groups these names point to; pre-ticks the doctor's "contains" list."""
    return [g for g in ALLERGEN_GROUPS if any(_hits(_RX[g], t) for t in texts)]


# These count for an allergy but not against a Vegetarian label: mayo and custard sold in India are
# usually eggless, and vegetarian versions of these two sauces exist.
_LABEL_IGNORES = re.compile(r"\b(?:mayo|mayonnaise|custard|worcestershire|thai (?:red|green) curry paste)\b", re.I)


def label_problem(diet_type: str, texts: Iterable[str]) -> str | None:
    """Why a Vegetarian or Eggetarian label is wrong for a dish with these names in it, or None."""
    groups = {"Vegetarian": ("meat", "fish", "eggs"), "Eggetarian": ("meat", "fish")}.get(diet_type, ())
    for text in texts:
        if any(_hits(_RX[g], _LABEL_IGNORES.sub(" ", text)) for g in groups):
            return f"contains {text.strip().lower()}"
    return None


async def dish_contents(session: AsyncSession, food_ids: Iterable[int] | None) -> dict[int, dict[str, Any]]:
    """What is known about each dish; every live dish when food_ids is None."""
    scope = FoodItem.deleted_at.is_(None) if food_ids is None else FoodItem.id.in_(set(food_ids))
    dishes: dict[int, dict[str, Any]] = {
        fid: {"name": name, "diet": diet, "avoid": set(avoid or ()), "ingredients": [], "declared": None}
        for fid, name, diet, avoid in await session.execute(
            select(FoodItem.id, FoodItem.recipe_name, FoodItem.diet_type, FoodItem.avoid_tags).where(scope))
    }
    for fid, name in await session.execute(
        select(RecipeIngredient.food_item_id, Ingredient.name)
        .join(Ingredient, Ingredient.id == RecipeIngredient.ingredient_id)
        .join(FoodItem, FoodItem.id == RecipeIngredient.food_item_id).where(scope)
    ):
        dishes[fid]["ingredients"].append(name)
    for fid, allergens in await session.execute(
        select(DishAllergens.food_item_id, DishAllergens.allergens)
        .join(FoodItem, FoodItem.id == DishAllergens.food_item_id).where(scope)
    ):
        dishes[fid]["declared"] = allergens
    return dishes


def _allergy_conflicts(res: Restrictions, name: str, ingredients: list[str], declared: list[str] | None) -> list[str]:
    if not res:
        return []
    found = {r for text in (name, *ingredients) for r in matches(res, text)} | (set(res) & set(declared or ()))
    # The doctor's "contains" answer covers the groups on the list, not a food the patient typed.
    if not ingredients and (declared is None or set(res) - set(ALLERGEN_GROUPS)):
        found = found or {UNKNOWN}
    return sorted(found)


def contains(dish: Mapping[str, Any]) -> list[str] | None:
    """Allergen groups of one dish_contents() entry, or None when nothing is known about it."""
    found = set(suggest_allergens(dish["name"], *dish["ingredients"])) | set(dish["declared"] or ())
    if not found and not dish["ingredients"] and dish["declared"] is None:
        return None
    return sorted(found)


async def dishes_to_avoid(session: AsyncSession, allergen: str) -> set[int]:
    """Every live dish a patient with this allergy cannot have, dishes with unknown contents included."""
    res = restrictions([allergen])
    return {fid for fid, d in (await dish_contents(session, None)).items()
            if _allergy_conflicts(res, d["name"], d["ingredients"], d["declared"])}


async def unmatched_allergies(session: AsyncSession, patient: Any) -> list[str]:
    """Typed allergies that no dish or ingredient mentions: a food we don't use, or a word we don't understand."""
    typed = {n: rx for n, rx in restrictions(patient.food_allergies).items() if n not in _GROUPS and n not in _SYNONYMS}
    if not typed:
        return []
    names = {t for d in (await dish_contents(session, None)).values() for t in (d["name"], *d["ingredients"])}
    return sorted(n for n, rx in typed.items() if not any(_hits(rx, t) for t in names))


async def unsafe_for_plan(session: AsyncSession, user_data: Mapping[str, Any]) -> set[int]:
    """Every live dish the generator must not use: allergy conflicts, and dishes whose diet label is wrong."""
    res = restrictions(user_data["food_allergies"], user_data["medical_conditions"])
    return {
        fid for fid, d in (await dish_contents(session, None)).items()
        if _allergy_conflicts(res, d["name"], d["ingredients"], d["declared"])
        or label_problem(d["diet"], (d["name"], *d["ingredients"]))
    }


_DIET_ALLOWS = {"Vegetarian": {"Vegetarian"}, "Eggetarian": {"Vegetarian", "Eggetarian"}}


async def dish_conflicts(session: AsyncSession, patient: Any, dishes: Iterable[Mapping[str, Any]]) -> list[list[str]]:
    """Reasons each plan dish is unsafe for this patient, in the same order. Empty list = safe.

    A dish without food_id was typed in by a doctor; its own "contains" answer is all there is to go on.
    """
    dishes = list(dishes)
    res = restrictions(patient.food_allergies, patient.medical_conditions)
    known = await dish_contents(session, {fid for d in dishes if (fid := d.get("food_id"))})
    avoid = set(get_avoid_tags(patient.medical_conditions or []))
    allowed = _DIET_ALLOWS.get(patient.diet_type)
    out = []
    for d in dishes:
        food = known.get(d.get("food_id") or 0) or {
            "name": d.get("recipe_name", ""), "diet": d.get("diet_type"), "avoid": set(),
            "ingredients": [], "declared": d.get("contains"),
        }
        reasons = [f"allergy: {r}" for r in _allergy_conflicts(res, food["name"], food["ingredients"], food["declared"])]
        if allowed and food["diet"] and food["diet"] not in allowed:
            reasons.append(f"diet: {food['diet']} dish")
        elif problem := label_problem(patient.diet_type, (food["name"], *food["ingredients"])):
            reasons.append(f"diet: {problem}")
        reasons += [f"condition: {t.removeprefix('avoid_')}" for t in sorted(avoid & food["avoid"])]
        out.append(reasons)
    return out


async def hidden_from_patient(session: AsyncSession, patient: Any, dishes: Iterable[Mapping[str, Any]]) -> list[bool]:
    """Which plan dishes must not be shown: an allergy or diet conflict that no doctor accepted.

    Checked when the plan is read, so a plan approved before the allergy was added cannot show it.
    A doctor's override covers only the conflicts it lists.
    """
    dishes = list(dishes)
    return [
        any(r.startswith(("allergy:", "diet:")) and r not in ((d.get("safety_override") or {}).get("conflicts") or ()) for r in reasons)
        for d, reasons in zip(dishes, await dish_conflicts(session, patient, dishes), strict=True)
    ]
