"""Name and amount parsing in scripts/correct_dish_data.py. No database."""
import pytest

from scripts.correct_dish_data import clean_name, singular, spoon_grams


@pytest.mark.parametrize("raw, name", [
    ("/ 2 tablespoon ghee", "ghee"), ("1/2 cups gram flour", "gram flour"), ("To 4 green chillies", "green chillies"),
    ("Or 2 potatoes", "potatoes"), ("+ 1 tablespoon coconut oil", "coconut oil"), ("Of tur dal", "tur dal"),
    ("Small spoon cumin seeds", "cumin seeds"), ("To 1 1/4 cabbage", "cabbage"),
    ("Tomato", "tomato"), ("Orange", "orange"), ("Buttermilk", "buttermilk"), ("Cloves garlic", "cloves garlic"),
])
def test_clean_name(raw, name):
    assert clean_name(raw) == name


@pytest.mark.parametrize("raw, grams", [
    ("/ 2 teaspoon coriander powder", 2.5), ("1/2 tablespoon butter", 7.5), ("+ 1 tablespoon coconut oil", 15),
    ("/ 4 tsp cinnamon powder", 1.25), ("Small spoon turmeric powder", 5), ("4 teaspoons turmeric powder", 20),
    ("To 2 tablespoons rice flour", 30), ("1/2 cup curd", None), ("Ghee", None), ("To 4 green chillies", None),
])
def test_spoon_grams(raw, grams):
    assert spoon_grams(raw) == grams


def test_singular_keeps_different_foods_apart():
    assert singular("Tomatoes") == singular("Tomato") and singular("Green chilies") == singular("Green chilli")
    assert singular("Curry leaves") != singular("Curry") and singular("Lemons") != singular("Lemon juice")
