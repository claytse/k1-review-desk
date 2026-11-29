"""Build artifact.html (fragment for the Artifact tool, CDN libraries) and index.html (installable PWA shell, self-hosted libraries in lib/) from app.src.html + core.js."""
import re, pathlib
here = pathlib.Path(__file__).parent
src = (here/'app.src.html').read_text(encoding='utf8')
core = (here/'core.js').read_text(encoding='utf8')
frag = src.replace('/*CORE*/', core)
(here/'artifact.html').write_text(frag, encoding='utf8')
title = re.search(r'<title>(.*?)</title>', frag).group(1)
body = frag.replace('<meta name="claude:viewport-fit-sides" content="cover">\n', '', 1)
body = re.sub(r'<title>.*?</title>\n', '', body, count=1)
page = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title}</title>
<meta name="theme-color" content="#0f5f6b">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-192.png">
<script>window.__PWA = true;</script>
<style>html{{color-scheme:light dark}}body{{margin:0}}</style>
{body}
</head>
</html>
'''
# body content after styles must sit in <body>: move the first <div class="wrap"> onward into body
head_part, sep, rest = page.partition('<div class="wrap">')
page = head_part + '</head>\n<body>\n<div class="wrap">' + rest
page = page.replace('</head>\n</html>\n', '</body>\n</html>\n')
# self-hosted build: local libs, no third-party requests
page = re.sub(r'https://cdnjs\.cloudflare\.com/ajax/libs/[^"]*/([^/"]+)"', r'lib/\1"', page)
page = re.sub(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^>]*>\n', '', page)
(here/'index.html').write_text(page, encoding='utf8')
print('built', len(frag), len(page))
