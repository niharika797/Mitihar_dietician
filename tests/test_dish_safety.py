"""Word matching behind the allergy filter. No database needed, so CI runs it.

Every name here is a real ingredient or dish from the recipe data that a simple search gets wrong.
"""
import pytest

from app.services.dish_safety import UNKNOWN, _allergy_conflicts, label_problem, matches, restrictions, suggest_allergens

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
