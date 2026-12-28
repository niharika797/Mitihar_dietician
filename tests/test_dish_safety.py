"""Word matching behind the allergy filter. No database needed, so CI runs it.

Every name here is a real ingredient or dish from the recipe data that a simple search gets wrong.
"""
import pytest

from app.services.dish_safety import _RX, UNKNOWN, _allergy_conflicts, label_problem, matches, restrictions, suggest_allergens

APP_CHOICES = ["Dairy / Lactose", "Gluten / Wheat", "Tree Nuts", "Shellfish / Fish", "Eggs", "Soy", "Peanuts"]


@pytest.mark.parametrize("choice", APP_CHOICES)
def test_every_app_choice_maps_to_one_group(choice):
    assert len(restrictions([choice])) == 1


def test_no_allergy_means_no_restriction():
    assert restrictions(["None"]) == restrictions([]) == restrictions(None) == {}


@pytest.mark.parametrize("choice, blocked, allowed", [
    ("Dairy / Lactose",
     ["Paneer (Homemade Cottage Cheese)", "Hung Curd", "Ghee", "Fresh cream", "Malai Kofta", "Coconut milk and paneer"],
     ["Coconut milk", "Butter beans", "Butternut squash", "Peanut butter", "Curry leaves", "Vegan Cheese"]),
    ("Gluten / Wheat",
     ["Whole wheat flour", "Sooji (Semolina)", "Maida", "Rava Idli", "Aloo Paratha", "Oats", "Seviyan", "Asafoetida (hing)", "Sambar powder"],
     ["Rice flour", "Ragi Flour", "Besan", "Buckwheat", "Jowar Roti", "Akki Rotti", "Gluten free flour"]),
    ("Tree Nuts", ["Cashew nuts", "Badam", "Kaju Curry", "Walnuts"],
     ["Peanuts", "Ground nuts", "Water chestnut", "Fox nuts", "Coconut", "Nutmeg"]),
    ("Shellfish / Fish", ["Prawns", "Rohu", "Berma", "Fish sauce", "Ilish Bhapa"], ["Oyster mushrooms", "Machine flour"]),
    ("Eggs", ["Whole Eggs", "Anda Curry", "Mayonnaise"], ["Eggplant", "Eggless mayonnaise", "Vegan Chickpea Omelette"]),
    ("Soy", ["Soya chunks", "Tofu", "Soy sauce"], ["Soy free sauce", "Sooji"]),
    ("Peanuts", ["Raw Peanuts (Moongphali)", "Groundnuts", "Peanut butter"], ["Cashew nuts", "Pine nuts", "Peas"]),
])
def test_names(choice, blocked, allowed):
    res = restrictions([choice])
    assert [n for n in blocked if not matches(res, n)] == []
    assert [n for n in allowed if matches(res, n)] == []


@pytest.mark.parametrize("typed, name", [
    ("milk products", "Paneer"), ("prawns", "Fish curry"), ("nuts", "Cashew nuts"), ("nuts", "Peanuts"),
    ("Allergic to brinjal", "Baingan Bharta"), ("mustard, sesame", "Rai"), ("mustard, sesame", "Til"), ("kiwi", "Kiwis"),
])
def test_typed_allergies(typed, name):
    assert matches(restrictions([typed]), name)


@pytest.mark.parametrize("group, words", [
    ("dairy", "dairy;Dairy products;allergic to dairy;milk;lactose intolerant;casein;whey"),
    ("gluten", "gluten;wheat;celiac disease;coeliac disease"),
    ("tree nuts", "nuts;tree nuts;treenuts;tree-nuts;cashew nut;dry fruits"),
    ("peanuts", "nuts;peanut;groundnuts;moongfali"),
    ("fish", "fish;fishes;seafood;sea food;shell fish;crustaceans;molluscs;prawns;non-veg"),
    ("eggs", "egg;egg white;non veg"),
    ("soy", "soy;soya;soyabean;soy products"),
    ("mustard", "mustard seeds;mustard oil"),
    ("sesame", "sesame seeds;til"),
    ("legumes", "legumes;pulses"),
])
def test_everyday_words_reach_the_whole_group(group, words):
    # Compare the pattern too: an unknown word becomes its own entry, so "dairy" would pass on the name alone.
    want = _RX.get(group) or restrictions([group])[group]
    assert [w for w in words.split(";") if restrictions([w]).get(group) != want] == []


def test_celiac_condition_blocks_gluten():
    assert matches(restrictions([], ["Celiac Disease"]), "Whole wheat flour")


def test_dish_with_no_known_contents_is_never_safe():
    dairy = restrictions(["Dairy / Lactose"])
    assert _allergy_conflicts(dairy, "Chef special", [], None) == [UNKNOWN]
    assert _allergy_conflicts(dairy, "Chef special", [], []) == []               # doctor ticked "none of these"
    assert _allergy_conflicts(dairy, "Chef special", [], ["dairy"]) == ["dairy"]
    # The doctor's answer covers the seven groups only, not a food the patient typed
    assert _allergy_conflicts(restrictions(["kiwi"]), "Chef special", [], []) == [UNKNOWN]


def test_labels():
    assert label_problem("Vegetarian", ["Butter Chicken With Tandoori Mayo"])
    assert label_problem("Vegetarian", ["Whole Eggs"])
    assert label_problem("Eggetarian", ["Whole Eggs"]) is None
    assert label_problem("Vegetarian", ["Soya Keema", "Mayonnaise", "Eggplant", "Goat cheese"]) is None
    assert label_problem("Non-Vegetarian", ["Chicken"]) is None


def test_suggestions_for_the_doctor():
    assert suggest_allergens("Paneer Paratha") == ["dairy", "gluten"]


def test_recipe_form_offers_exactly_the_known_allergen_groups():
    from typing import get_args

    from app.schemas.doctor import AllergenGroup
    from app.services.dish_safety import ALLERGEN_GROUPS
    assert set(get_args(AllergenGroup)) == set(ALLERGEN_GROUPS)


def test_staples_are_matched_by_whole_words():
    from app.services.meal_generator.meal_generator import is_staple
    assert all(map(is_staple, ("Cumin seeds", "Dry red chillies", "To 4 curry leaves", "Black pepper corns")))
    assert not any(map(is_staple, ("Peanut butter", "Buttermilk", "Watermelon", "Green bell pepper", "Boiled peanuts")))


def test_shopping_categories():
    from app.routers.meal_plan import shopping_category
    got = {n: shopping_category(n) for n in ("Peanut butter", "Coconut oil", "Green peas", "Curd", "Rice flour", "Coal")}
    assert got == {"Peanut butter": "Nuts & Seeds", "Coconut oil": "Spices & Condiments", "Green peas": "Vegetables",
                   "Curd": "Dairy", "Rice flour": "Grains & Pulses", "Coal": "Other"}
