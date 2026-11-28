"""The paired sent / measured table keeps every column's width while the playhead moves (2026-11-28, round 5).

Zach, on the JointCommandSequence viewer's Sent table: "It's distracting having the table resize as the values change
... ideally the columns are more fixed width." This drives the real page: values whose digit count changes over the
run (0.00 -> -123.45 -> nothing sent), then measures every column's ``getBoundingClientRect().width`` at ten playhead
times and requires them all equal. Needs Chrome and Node Playwright (``TRAJ_COMPARE_PLAYWRIGHT``); skipped otherwise.
"""

import os
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from traj_compare import Changes, Comparison, PlayheadColumn, PlayheadTable, Situation, write_comparison_report

PLAYWRIGHT = Path(os.environ.get("TRAJ_COMPARE_PLAYWRIGHT", "/home/bam/aruco-studio/web/node_modules/playwright"))
CHROME = Path("/usr/bin/google-chrome")
T = np.arange(0.0, 4.0001, 0.05)


def _table() -> PlayheadTable:
    # WHY these numbers: the widths of their text change over the run (one digit, three, a sign, a dash), which is what
    # made the auto-laid-out table jump
    sent = np.stack([np.where(T < 1.0, 0.0, -123.456 * T), np.where(T < 3.0, 5.0 * T, np.nan)], axis=1)
    measured = sent * 0.9 + np.where(T > 2.0, 1000.0, 0.0)[:, None]
    gains = [Changes([(0.0, "board", "muted"), (2.0, "kp 1200 · kd 35.5")]), Changes([(0.0, "kp 5 · kd 1")])]
    return PlayheadTable("Sent to servos", ["shoulder_pan_joint", "elbow"], [
        PlayheadColumn("Servo", ["#1", "#2"]),
        PlayheadColumn("position", [sent[:, 0], sent[:, 1]], group="Sent", unit="°", signed=True, quantity="position",
                       role="sent"),
        PlayheadColumn("effort cap", [12.0, Changes([(0.0, 3.0), (2.0, 150.0)])], group="Sent", unit="N·m", decimals=1),
        PlayheadColumn("gains", gains, group="Sent"),
        PlayheadColumn("q", [measured[:, 0], measured[:, 1]], group="Measured", unit="°", signed=True,
                       quantity="position", role="measured"),
        PlayheadColumn("q true", [measured[:, 0], measured[:, 1]], group="Simulator", unit="°", signed=True),
    ], t=T, id="sent")  # fmt: skip


DRIVER = r"""
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2]);
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[4], headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto('file://' + process.argv[3] + '#t=0');
    await page.waitForSelector('[data-tc-playhead-table="sent"] tbody tr');
    const widths = () => page.evaluate(() => {
      const table = document.querySelector('[data-tc-playhead-table="sent"] table');
      const head = [...table.querySelectorAll('thead tr')].pop();
      return { columns: [...head.cells].map(cell => cell.getBoundingClientRect().width),
               table: table.getBoundingClientRect().width };
    });
    const go = t => page.evaluate(t => TrajCompare.state.pages[0].transport.setScrub(t), t);
    const seen = [];
    for (const t of [0, 0.4, 0.9, 1.1, 1.7, 2.05, 2.6, 2.95, 3.3, 4.0]) {
      await go(t);
      seen.push({ t, ...(await widths()), text: await page.locator('[data-tc-playhead-table="sent"] tbody').innerText() });
    }
    // the values did change between the times (else this test proves nothing)
    assert.ok(new Set(seen.map(entry => entry.text)).size >= 5, 'the table text barely changed');
    const first = seen[0];
    for (const entry of seen) {
      assert.deepEqual(entry.columns, first.columns, `column widths moved at t = ${entry.t}`);
      assert.equal(entry.table, first.table, `table width moved at t = ${entry.t}`);
    }
    // and nothing is cut: every cell and heading fits its column at every time
    for (const t of [0, 1.1, 2.6, 4.0]) {
      await go(t);
      const clipped = await page.evaluate(() => [...document.querySelectorAll('[data-tc-playhead-table="sent"] th, ' +
        '[data-tc-playhead-table="sent"] td')].filter(cell => cell.scrollWidth > cell.clientWidth + 0.5)
        .map(cell => cell.innerText));
      assert.deepEqual(clipped, [], `cut at t = ${t}`);
    }
    // numbers are right-aligned in tabular figures
    const style = await page.evaluate(() => {
      const td = document.querySelector('[data-tc-playhead-table="sent"] td[data-tc-cell="position:sent"]');
      const css = getComputedStyle(td);
      return { align: css.textAlign, numeric: css.fontVariantNumeric, layout: getComputedStyle(td.closest('table')).tableLayout };
    });
    assert.equal(style.align, 'right');
    assert.match(style.numeric, /tabular-nums/);
    assert.equal(style.layout, 'fixed');
    console.log(JSON.stringify({ widths: first.columns, times: seen.length }));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
"""


@pytest.mark.skipif(not (PLAYWRIGHT.is_dir() and CHROME.is_file() and shutil.which("node")),
                    reason="needs Node Playwright and Chrome")
def test_the_paired_table_columns_keep_their_width_while_the_playhead_moves(tmp_path):
    q = np.stack([np.zeros(len(T)), np.minimum(T, 2.0)], axis=1)
    comparison = Comparison("Steady widths", ("shoulder", "elbow"), [Situation("truth", "Truth", T, q)],
                            panels=[_table()])
    report = write_comparison_report(comparison, tmp_path)
    driver = tmp_path / "driver.cjs"
    driver.write_text(DRIVER)
    result = subprocess.run(["node", driver, PLAYWRIGHT, report, CHROME], capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stderr + result.stdout
