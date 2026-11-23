import ast
from pathlib import Path

CONTRACT = Path(__file__).resolve().parents[2] / "contracts" / "motion_desk.py"


def test_every_contract_method_takes_self_first():
    tree = ast.parse(CONTRACT.read_text(encoding="utf8"))
    cls = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "MotionDesk")
    bad = []
    for node in cls.body:
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        args = [a.arg for a in node.args.args]
        if not args or args[0] != "self":
            bad.append(f"{node.name}({', '.join(args)})")
    assert not bad, "contract methods without self first: " + ", ".join(bad)
