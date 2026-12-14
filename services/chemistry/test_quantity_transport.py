import asyncio
import pytest
from converter import convert


@pytest.mark.parametrize('label,raw,kind', [
    ('16% Formaldehyde, methanol free', '25mL x 10', 'repeated'),
    ('PBS', '1.240 – 1.245 grams', 'range'), ('PBS', 'to 3000mL mark', 'fill_to'),
    ('Sodium Hydroxide', '2.5mL of 5M', 'stock'), ('PBS', '25mL x 10', 'repeated'),
])
def test_conversion_exports_context(label, raw, kind):
    if label.startswith('16%'):
        from converter import is_indefinite_material
        assert is_indefinite_material(label)
    payload = asyncio.run(convert(label, raw)).model_dump()
    assert payload['quantity_context']['kind'] == kind
    assert payload['quantity_context']['raw'] == raw
    assert payload['quantity_g'] is None
