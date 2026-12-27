"""stamp.py keeps the ?v= on ES module imports in step with the imported files, leaves first."""
import hashlib

import stamp


def sha(text):
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]


def test_imports_get_the_version_of_what_they_import_and_settle(tmp_path):
    leaf = tmp_path / "map" / "leaf.js"
    mid = tmp_path / "map" / "mid.js"
    top = tmp_path / "map.js"
    leaf.parent.mkdir()
    texts = {
        leaf: "export const a = 1;\n",
        mid: 'import { a } from "./leaf.js?v=0";\nexport const b = a + 1;\n',
        top: 'import { b } from "./map/mid.js?v=0";\nconsole.log(b);\n',
    }
    out = stamp.stamp_modules(texts)
    assert f'"./leaf.js?v={sha(out[leaf])}"' in out[mid]
    assert f'"./map/mid.js?v={sha(out[mid])}"' in out[top]
    assert stamp.stamp_modules(out) == out            # settled: a second pass changes nothing


def test_a_changed_leaf_changes_every_version_up_the_chain(tmp_path):
    leaf, top = tmp_path / "leaf.js", tmp_path / "top.js"
    first = stamp.stamp_modules({leaf: "export const a = 1;\n", top: 'import { a } from "./leaf.js?v=0";\n'})
    second = stamp.stamp_modules({leaf: "export const a = 2;\n", top: first[top]})
    assert first[top] != second[top]


def test_the_site_is_stamped():
    assert stamp.sync(check=True) == []
