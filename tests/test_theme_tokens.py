"""Dark mode of the runs workbench's host views and the hand-written page shells (Zach, 2026-11-30: "I cannot clearly
see this on dark mode"). The rendered check is data-ui's tools/theme_check.py; these hold the two causes it found."""

from __future__ import annotations

import re
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1] / "src" / "traj_compare" / "assets"
SRC = ASSETS.parent


def test_host_views_read_data_ui_live_tokens_not_the_host_inputs():
    # var(--data-fg, #1f2328) fell back to light ink on the dark card: no host sets --data-*; data-ui's --dv-* follow the theme
    css = re.sub(r"/\*.*?\*/", "", (ASSETS / "runs_views.css").read_text("utf-8"), flags=re.S)
    assert not re.findall(r"var\(--data-", css)


def test_every_dark_block_also_honours_the_data_theme_pin():
    for path in (ASSETS / "runs_views.css", ASSETS / "runs_target.css", SRC / "runs_workbench.py", SRC / "serve.py",
                 SRC / "coverage" / "workbench.py", SRC / "coverage" / "page.py"):
        text = path.read_text("utf-8")
        assert re.search(r"""\[data-theme=["']?dark""", text), f"{path.name}: no <html data-theme=\"dark\"> pin"
        for block in re.findall(r"@media \(prefers-color-scheme: dark\) \{+\s*([^\n]*)", text):
            assert "data-theme" in block, f"{path.name}: a dark rule that ignores <html data-theme=\"light\">: {block[:80]}"
