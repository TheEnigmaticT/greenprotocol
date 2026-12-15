import pytest

from ghs import score_health_hazard


@pytest.mark.parametrize("code", ["H350i", "H360FD", "H360Df", "H360Fd", "H361fd", "H361d", "H361f"])
def test_health_score_for_specific_cmr_classification(code):
    assert score_health_hazard([code]) == score_health_hazard([code[:4]]) > 0
