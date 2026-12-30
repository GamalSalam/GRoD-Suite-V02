#!/usr/bin/env python3
"""Build the offline, printable HTML report guide from the Markdown source.

Requires Python-Markdown: python -m pip install markdown
Run from any directory: python tools/build-report-guide.py
The generated HTML has no runtime dependencies or network requests.
"""
from pathlib import Path

try:
    import markdown
except ImportError as exc:
    raise SystemExit('Install Python-Markdown first: python -m pip install markdown') from exc

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'GRoD_REPORT_USER_GUIDE.md').read_text(encoding='utf-8')
body = markdown.markdown(source, extensions=['tables', 'fenced_code'])
# The Markdown source is written relative to the repository root; this HTML is in grod/.
body = body.replace('href="grod/handbook.html"', 'href="handbook.html"')
body = body.replace('href="GRoD%20', 'href="../GRoD%20')
body = body.replace('href="GRoD-2.0-Technical-Handbook.pdf"', 'href="../GRoD-2.0-Technical-Handbook.pdf"')

page = '''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="description" content="GRoD 2.0 engineering report user guide: read printed output parameters, ratings, rod fatigue, electrical data and the ISIS-05 example.">
  <title>Engineering Report User Guide · GRoD 2.0</title>
  <style>
    :root { color-scheme: light; --ink:#172b3a; --muted:#506473; --line:#cddde2; --navy:#102e3c; --teal:#0d706f; --wash:#f3f8f8; --amber:#925308; }
    * { box-sizing:border-box; }
    html { scroll-behavior:smooth; }
    body { margin:0; background:#edf3f4; color:var(--ink); font:16px/1.62 system-ui,-apple-system,"Segoe UI",sans-serif; }
    a { color:#086c70; text-underline-offset:3px; }
    a:hover { color:#03484c; }
    .top { background:var(--navy); color:#fff; border-bottom:4px solid #31b8ab; }
    .top-inner { max-width:1320px; margin:auto; padding:16px 30px; display:flex; gap:18px; align-items:center; justify-content:space-between; flex-wrap:wrap; }
    .brand { font-weight:800; letter-spacing:.02em; font-size:18px; }
    .brand small { font-weight:500; display:block; color:#c2dadf; letter-spacing:0; font-size:12px; }
    .actions { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
    .actions a,.actions button { font:600 13px system-ui,sans-serif; color:white; border:1px solid #91afb6; border-radius:6px; padding:8px 12px; background:transparent; text-decoration:none; cursor:pointer; }
    .actions a:hover,.actions button:hover { background:#245464; }
    .layout { max-width:1320px; padding:28px 30px 80px; margin:auto; display:grid; grid-template-columns:232px minmax(0,1fr); gap:26px; align-items:start; }
    .rail { position:sticky; top:24px; background:#fff; border:1px solid var(--line); border-radius:10px; padding:19px; box-shadow:0 5px 20px #1837440c; }
    .rail strong { display:block; font-size:11px; text-transform:uppercase; letter-spacing:.12em; color:var(--muted); margin-bottom:10px; }
    .rail a { display:block; padding:7px 5px; text-decoration:none; font-size:13px; line-height:1.35; border-bottom:1px solid #e9f0f1; }
    .rail a:last-child { border:0; }
    .content { min-width:0; background:#fff; border:1px solid var(--line); border-radius:10px; padding:clamp(24px,4vw,60px); box-shadow:0 5px 30px #1837440e; }
    .eyebrow { color:var(--teal); text-transform:uppercase; font-size:11px; letter-spacing:.2em; font-weight:800; }
    h1,h2,h3 { font-family:Georgia,"Times New Roman",serif; line-height:1.2; letter-spacing:-.02em; }
    h1 { margin:8px 0 20px; color:var(--navy); font-size:clamp(32px,4vw,47px); }
    h2 { color:var(--navy); border-top:2px solid #d8e7e8; margin:54px 0 16px; padding-top:24px; font-size:27px; }
    h3 { color:var(--teal); margin:34px 0 14px; font-size:20px; }
    p,li { max-width:90ch; }
    blockquote { margin:20px 0; border-left:4px solid #db9d46; padding:12px 18px; background:#fff7eb; color:#4c351b; }
    blockquote p { margin:0; }
    .content > p:first-of-type { color:var(--muted); font-size:18px; max-width:76ch; }
    code { font: .9em ui-monospace,monospace; background:#eaf1f2; padding:2px 4px; border-radius:3px; }
    table { width:100%; border-collapse:collapse; margin:18px 0 26px; font-size:14px; line-height:1.5; }
    th { background:var(--navy); color:#fff; text-align:left; font-size:12px; text-transform:uppercase; letter-spacing:.04em; }
    th,td { border:1px solid #cad9de; padding:10px 12px; vertical-align:top; }
    tr:nth-child(even) td { background:var(--wash); }
    td:first-child { min-width:170px; font-weight:500; }
    .content a[id] { position:relative; top:-20px; }
    .footer { border-top:1px solid var(--line); margin-top:44px; padding-top:16px; font-size:12px; color:var(--muted); }
    @media(max-width:900px) { .layout { display:block; padding:18px 14px 50px; } .rail { position:static; margin-bottom:14px; display:flex; flex-wrap:wrap; gap:2px 12px; } .rail strong { flex-basis:100%; } .rail a { border:0; } .content { padding:24px 18px; } table { display:block; overflow-x:auto; white-space:normal; } .top-inner { padding:14px; } }
    @media print { @page { size:A4; margin:15mm; } body { background:#fff; color:#111; font-size:10pt; } .top,.rail,.footer { display:none; } .layout { display:block; max-width:none; margin:0; padding:0; } .content { border:0; border-radius:0; box-shadow:none; padding:0; } h1 { font-size:24pt; } h2 { font-size:17pt; break-after:avoid; } h3 { font-size:13pt; break-after:avoid; } table { font-size:8.5pt; break-inside:auto; } th { color:#111; background:#eee; } tr { break-inside:avoid; } blockquote { border-color:#777; background:#f5f5f5; } a { color:inherit; text-decoration:none; } }
  </style>
</head>
<body>
<header class="top"><div class="top-inner"><div class="brand">GRoD 2.0 <small>Engineering report · reading companion</small></div><nav class="actions" aria-label="Guide actions"><a href="./">Back to studio</a><a href="handbook.html">Technical handbook</a><button type="button" onclick="window.print()">Print / Save PDF</button></nav></div></header>
<div class="layout">
  <nav class="rail" aria-label="Guide contents"><strong>In this guide</strong>
    <a href="#before-interpreting">01 · Before interpreting</a><a href="#read-in-order">02 · Read in order</a><a href="#output-parameters">03 · Output parameters</a><a href="#worked-example">04 · ISIS-05 example</a><a href="#troubleshooting">05 · Troubleshooting</a><a href="#calculation-notes">06 · Sources &amp; notes</a>
  </nav>
  <main class="content"><div class="eyebrow">GRoD Suite · User handbook · Offline reference</div>
  __BODY__
  <div class="footer">GRoD 2.0 · Report interpretation companion · Verify against field measurements and manufacturer ratings.</div></main>
</div>
</body>
</html>
'''
output = ROOT / 'grod' / 'report-guide.html'
output.write_text(page.replace('__BODY__', body), encoding='utf-8')
print(f'Wrote {output.relative_to(ROOT)}')
