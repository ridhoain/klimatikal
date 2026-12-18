import volcano_status as v

VOLC = {"gunung-slamet": {"volcano": "Slamet", "region": "Jawa Tengah"}, "gunung-merapi": {"volcano": "Merapi", "region": "DIY"}}


def test_walk_sets_keeps_clears_and_stops():
    st = {"gunung-merapi": {"level": 2, "updated": "2026-12-01"}}
    answers = iter(["3", "c", "q"])
    assert v.walk(VOLC, st, "2026-12-18", ask=lambda _p: next(answers)) == 2
    assert st["gunung-slamet"] == {"level": 3, "updated": "2026-12-18"} and "gunung-merapi" not in st


def test_walk_asks_again_on_a_bad_answer_and_enter_keeps():
    st, said = {}, []
    answers = iter(["9", "", ""])
    assert v.walk(VOLC, st, "2026-12-18", ask=lambda _p: next(answers), out=said.append) == 0 and said and st == {}


def test_bulk_reports_bad_lines_and_keeps_the_good_ones():
    st = {}
    changed, errors = v.bulk(VOLC, st, ["# note", "slamet 2", "merapi 7", "nowhere 1", "merapi clear", ""], "2026-12-18")
    assert changed == 2 and st == {"gunung-slamet": {"level": 2, "updated": "2026-12-18"}} and len(errors) == 2
