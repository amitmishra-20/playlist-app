#!/usr/bin/env python3
"""Seed tracks.json from a hand-curated list of synthwave/outrun tracks.

For each entry it runs a YouTube search, takes the top hit, validates that
the video is embeddable via the oEmbed endpoint (oEmbed returns 200 only for
embeddable videos), and writes the result to ../src/tracks.json.

Usage: python3 scripts/build-tracks.py
"""

import json
import os
import subprocess
import sys
import urllib.request

YTDLP = os.environ.get("YTDLP", "/tmp/opencode/yt-dlp")

TRACKS = [
    ("Kavinsky", "Nightcall", "Kavinsky Nightcall official"),
    ("Kavinsky", "Testarossa Autodrive", "Kavinsky Testarossa Autodrive"),
    ("Kavinsky", "Odd Look", "Kavinsky Odd Look"),
    ("The Midnight", "Sunset", "The Midnight Sunset"),
    ("The Midnight", "Days of Thunder", "The Midnight Days of Thunder"),
    ("The Midnight", "Los Angeles", "The Midnight Los Angeles"),
    ("The Midnight", "Vampires", "The Midnight Vampires"),
    ("The Midnight", "Shadows", "The Midnight Shadows"),
    ("FM-84", "Running in the Night", "FM-84 Running in the Night"),
    ("FM-84", "Never Stop", "FM-84 Never Stop"),
    ("FM-84", "Arcade Summer", "FM-84 Arcade Summer Ollie Wride"),
    ("Gunship", "Tech Noir", "Gunship Tech Noir"),
    ("Gunship", "Fly for Your Life", "Gunship Fly for Your Life"),
    ("Gunship", "When You Grow Up, Your Heart Dies", "Gunship When You Grow Up Your Heart Dies"),
    ("Carpenter Brut", "Turbo Killer", "Carpenter Brut Turbo Killer"),
    ("Carpenter Brut", "Roller Mobster", "Carpenter Brut Roller Mobster"),
    ("Carpenter Brut", "Le Perv", "Carpenter Brut Le Perv"),
    ("Perturbator", "Dangerous Days", "Perturbator Dangerous Days"),
    ("Perturbator", "Humans Are Such Easy Prey", "Perturbator Humans Are Such Easy Prey"),
    ("Power Glove", "Blood Dragon Theme", "Power Glove Blood Dragon Theme Far Cry 3"),
    ("Le Matos", "Join Us", "Le Matos Join Us"),
    ("Mitch Murder", "Breeze", "Mitch Murder Breeze"),
    ("Mitch Murder", "Remember When", "Mitch Murder Remember When"),
    ("Mitch Murder", "After Hours", "Mitch Murder After Hours"),
    ("Timecop1983", "Let's Talk", "Timecop1983 Let's Talk"),
    ("Timecop1983", "On the Run", "Timecop1983 On the Run"),
    ("Timecop1983", "Dreams", "Timecop1983 Dreams"),
    ("Lazerhawk", "Overdrive", "Lazerhawk Overdrive"),
    ("Lazerhawk", "So Far Away", "Lazerhawk So Far Away"),
    ("M83", "Midnight City", "M83 Midnight City"),
    ("College & Electric Youth", "A Real Hero", "College Electric Youth A Real Hero Drive"),
    ("Scandroid", "Neo-Tokyo", "Scandroid Neo-Tokyo"),
    ("Kalax", "The Ride", "Kalax The Ride"),
    ("Kalax", "Out of Time", "Kalax Out of Time"),
    ("Michael Oakley", "Turn Back Time", "Michael Oakley Turn Back Time"),
    ("Waveshaper", "Quit to Desktop", "Waveshaper Quit to Desktop"),
    ("Dance With the Dead", "The Man Who Made a Monster", "Dance With the Dead The Man Who Made a Monster"),
    ("Daniel Deluxe", "Star Eater", "Daniel Deluxe Star Eater"),
    ("Neon Nox", "Chrome", "Neon Nox Chrome"),
    ("Futurecop!", "Starworshipper", "Futurecop Starworshipper"),
    ("Miami Nights 1984", "Accelerated", "Miami Nights 1984 Accelerated"),
    ("Robert Parker", "End of the Night", "Robert Parker End of the Night"),
    ("The Bad Dreamers", "Hollywood Dreaming", "The Bad Dreamers Hollywood Dreaming"),
    ("Mariya Takeuchi", "Plastic Love", "Mariya Takeuchi Plastic Love"),
]


def search_ids(query: str, n: int = 5) -> list[str]:
    try:
        out = subprocess.run(
            [YTDLP, "--no-warnings", "--quiet", "--get-id", "--playlist-items", str(n), f"ytsearch{n}:{query}"],
            capture_output=True, text=True, timeout=90,
        )
        return out.stdout.strip().splitlines()
    except Exception as e:
        print(f"  search failed for {query}: {e}", file=sys.stderr)
        return []


def embeddable(vid: str) -> bool:
    try:
        url = f"https://www.youtube.com/oembed?url=https%3A//www.youtube.com/watch%3Fv%3D{vid}&format=json"
        with urllib.request.urlopen(url, timeout=15) as r:
            return r.status == 200
    except Exception:
        return False


def main():
    results = []
    skipped = []
    seen = set()
    for artist, title, query in TRACKS:
        print(f"· {artist} — {title}", end="", flush=True)
        vid = None
        for candidate in search_ids(query):
            if candidate in seen:
                continue
            if not embeddable(candidate):
                print(f"  not embeddable ({candidate})", end="")
                continue
            vid = candidate
            break
        if not vid:
            print("  MISS")
            skipped.append((artist, title, "no usable result"))
            continue
        seen.add(vid)
        results.append({"id": vid, "title": title, "artist": artist})
        print(f"  {vid}")

    data = {
        "station": "MIDNIGHT FM",
        "tagline": "Synthwave for the late highway.",
        "playlists": {
            "ytMusic": "",
            "spotify": "",
        },
        "tracks": results,
    }

    out = os.path.join(os.path.dirname(__file__), "..", "src", "tracks.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(f"\nWrote {len(results)} embeddable tracks to {out}")
    if skipped:
        print(f"Skipped {len(skipped)}:")
        for s in skipped:
            print("  ", s)


if __name__ == "__main__":
    main()
