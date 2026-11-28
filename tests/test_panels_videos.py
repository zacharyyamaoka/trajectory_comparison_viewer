"""VideoTab (2026-11-28, round 5): a tab of videos, grouped by kind, each muted and looping with controls.

Zach, on the JointCommandSequence viewer: "Please add another tab for Videos — there you can put lots of different
types of videos." Stock in traj_compare, so any report gets it by passing a ``VideoTab`` in ``Comparison.panels``.
The Python test pins the payload and the copy of a local file; the browser test opens the real page and checks the
videos load and play, and that a tab with none says so. Browser part needs Chrome, Node Playwright and ffmpeg.
"""

import os
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from traj_compare import Comparison, Situation, Video, VideoTab, analyze_comparison, write_comparison_report

PLAYWRIGHT = Path(os.environ.get("TRAJ_COMPARE_PLAYWRIGHT", "/home/bam/aruco-studio/web/node_modules/playwright"))
CHROME = Path("/usr/bin/google-chrome")
T = np.arange(0.0, 2.0001, 0.1)


def _comparison(*panels):
    q = np.stack([np.zeros(len(T)), T], axis=1)
    return Comparison("Videos", ("a", "b"), [Situation("truth", "Truth", T, q)], panels=list(panels))


def _clip(path: Path) -> Path:
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=160x100:rate=10",
                    "-t", "1", "-pix_fmt", "yuv420p", "-c:v", "libx264", str(path)], check=True)
    return path


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_a_local_video_is_copied_beside_the_report_and_a_url_is_kept(tmp_path):
    clip = _clip(tmp_path / "replay.mp4")
    tab = VideoTab([Video(clip, "Sim replay", kind="Simulation replay", caption="MuJoCo, rendered offscreen"),
                    Video("../media/hero.mp4", "Hero", kind="Playback")],
                   missing={"Camera": "simulated only"})
    report = write_comparison_report(_comparison(tab), tmp_path / "out")
    html = report.read_text()
    copied = list((report.parent / "videos").glob("*-replay.mp4"))
    assert len(copied) == 1 and copied[0].read_bytes() == clip.read_bytes()
    assert f'"src": "videos/{copied[0].name}"' in html or f'"src":"videos/{copied[0].name}"' in html
    assert str(clip) not in html  # never the writer's own disk
    payload = analyze_comparison(_comparison(tab))
    entry = payload["panels"]["tabs"][0]
    assert entry["kind"] == "videos" and [v["kind"] for v in entry["videos"]] == ["Simulation replay", "Playback"]
    assert entry["missing"] == [["Camera", "simulated only"]]
    assert payload["tabs"][0]["id"] == "panel-videos"


def test_bad_videos_are_refused_with_the_reason(tmp_path):
    with pytest.raises(ValueError, match="is not a file"):
        Video(tmp_path / "nothing.mp4", "x")
    (tmp_path / "still.jpg").write_bytes(b"x")
    with pytest.raises(ValueError, match="not a video"):
        Video(tmp_path / "still.jpg", "x")
    with pytest.raises(TypeError, match="is not a Video"):
        VideoTab(["clip.mp4"])


DRIVER = r"""
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2]);
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[4], headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto('file://' + process.argv[3] + '#tab=panel-videos');
    const tab = page.locator('[data-tc-video-tab="videos"]');
    await tab.waitFor();
    assert.equal(await tab.locator('video').count(), 2);
    assert.deepEqual(await tab.locator('h4').allInnerTexts(), ['Simulation replay', 'Playback']);
    const state = await page.evaluate(async () => {
      const videos = [...document.querySelectorAll('[data-tc-video-tab] video')];
      await Promise.all(videos.map(v => v.readyState >= 1 ? 0 : new Promise(r => { v.onloadedmetadata = r; setTimeout(r, 4000); })));
      await new Promise(r => setTimeout(r, 600));
      return videos.map(v => ({ muted: v.muted, loop: v.loop, controls: v.controls, width: v.videoWidth,
                                playing: !v.paused, time: v.currentTime }));
    });
    for (const video of state) {
      assert.ok(video.muted && video.loop && video.controls, JSON.stringify(video));
      assert.equal(video.width, 160);
      assert.ok(video.playing, 'a video on screen plays');
    }
    assert.match(await page.locator('[data-tc-video-missing]').innerText(), /Camera: simulated only/);
    // another tab: the videos pause
    await page.locator('[data-tc-tab="track"]').click();
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-tc-video-tab] video')].map(v => v.paused)),
                     [true, true]);
    // a tab with none says so
    await page.goto('file://' + process.argv[5] + '#tab=panel-videos');
    await page.locator('[data-tc-video-empty]').waitFor();
    assert.equal(await page.locator('[data-tc-video-empty]').innerText(), 'Nothing recorded for this run.');
    assert.equal(await page.locator('[data-tc-video-tab] video').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
"""


@pytest.mark.skipif(not (PLAYWRIGHT.is_dir() and CHROME.is_file() and shutil.which("node") and shutil.which("ffmpeg")),
                    reason="needs Node Playwright, Chrome and ffmpeg")
def test_the_videos_tab_plays_its_videos_and_says_when_it_has_none(tmp_path):
    clip = _clip(tmp_path / "replay.mp4")
    out = tmp_path / "out"
    (out / "media").mkdir(parents=True)
    _clip(out / "media" / "hero.mp4")
    full = write_comparison_report(_comparison(VideoTab(
        [Video(clip, "Sim replay", kind="Simulation replay"), Video("media/hero.mp4", "Hero", kind="Playback")],
        missing={"Camera": "simulated only"})), out / "report.html")
    empty = write_comparison_report(_comparison(VideoTab([], empty="Nothing recorded for this run.")),
                                    tmp_path / "empty" / "report.html")
    driver = tmp_path / "driver.cjs"
    driver.write_text(DRIVER)
    result = subprocess.run(["node", driver, PLAYWRIGHT, full, CHROME, empty], capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stderr + result.stdout
