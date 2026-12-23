#!/usr/bin/env python3
"""Check the site for breakage. Run with: npm run check:site

Reports links and assets that point at missing files, pages with no CSP meta tag, and a
missing .nojekyll. External links are skipped. Exits 1 on a broken link or missing .nojekyll.
"""
import os
import re
import subprocess
import sys
import urllib.parse

SKIP_DIRS = {"node_modules", ".git"}
SKIP_SCHEMES = ("#", "http://", "https://", "//", "data:", "mailto:", "javascript:", "tel:")
ATTR = re.compile(r'(?:href|src)\s*=\s*"([^"]+)"')
CSP = 'http-equiv="Content-Security-Policy"'
PARTIALS = os.path.join("src", "partials") + os.sep  # copied into pages by the build, not pages


def tracked_html(root):
    """HTML files tracked by git and still on disk, which is what GitHub Pages serves.

    Returns None if git cannot answer, so the caller can walk the filesystem instead.
    """
    try:
        proc = subprocess.run(
            ["git", "-C", root, "ls-files", "-z", "--", "*.html"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True,
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    names = [n for n in proc.stdout.decode("utf-8").split("\0") if n]
    paths = (os.path.join(root, n) for n in names)
    return sorted(p for p in paths if os.path.exists(p)) or None


def html_files(root):
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for name in sorted(filenames):
            if name.endswith(".html"):
                out.append(os.path.join(dirpath, name))
    return sorted(out)


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    pages = [p for p in tracked_html(root) or html_files(root)
             if not os.path.relpath(p, root).startswith(PARTIALS)]

    broken = []
    no_csp = []
    refs = 0

    for page in pages:
        with open(page, encoding="utf-8") as fh:
            src = fh.read()
        rel_page = os.path.relpath(page, root)
        base = os.path.dirname(page)

        if CSP not in src:
            no_csp.append(rel_page)

        for raw in ATTR.findall(src):
            url = raw.strip()
            if not url or url.startswith(SKIP_SCHEMES):
                continue
            path = urllib.parse.urlparse(url).path
            if not path:
                continue
            # A leading slash means the site root, which is the repo root.
            start = root if path.startswith("/") else base
            target = os.path.normpath(os.path.join(start, urllib.parse.unquote(path).lstrip("/")))
            refs += 1
            if not os.path.exists(target):
                broken.append((rel_page, raw))

    nojekyll = os.path.exists(os.path.join(root, ".nojekyll"))

    for page, url in sorted(broken):
        print("BROKEN  %s -> %s" % (page, url))
    for page in sorted(no_csp):
        print("NO-CSP  %s" % page)
    if not nojekyll:
        print("MISSING .nojekyll")

    print("pages=%d refs=%d broken=%d" % (len(pages), refs, len(broken)))
    print("csp_missing=%d nojekyll=%s" % (len(no_csp), "present" if nojekyll else "ABSENT"))

    return 1 if (broken or not nojekyll) else 0


if __name__ == "__main__":
    sys.exit(main())
