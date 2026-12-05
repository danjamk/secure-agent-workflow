#!/usr/bin/env python3
"""Generate tokens.css from tokens.json. Run from anywhere: python3 console/design/tokens.py

Dark is the default theme (`:root` and `[data-theme="dark"]`). Light applies only
where an element, normally <html>, carries `data-theme="light"`; the page decides
when to set it (screens/phase-2.md, Theme).
"""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
d = json.loads((HERE / "tokens.json").read_text())

themed = d["color"]["tokens"] + d["shadow"]["tokens"]
out = ["/* Operator Console design tokens — generated from tokens.json */"]
out.append(':root, [data-theme="dark"] {')
out += [f"  --{t['name']}: {t['value']};" for t in themed]
out.append("}")
out.append('[data-theme="light"] {')
out.append("  color-scheme: light;")
out += [f"  --{t['name']}: {t['light']};" for t in themed]
out.append("}")
out.append(":root {")
out += [f"  --{t['name']}: {t['value']};" for t in d["spacing"]["tokens"] + d["radius"]["tokens"]]
out += [f"  --font-{k}: {v};" for k, v in d["type"]["families"].items()]
out.append("}")
for group in d["type"]["groups"]:
    for s in group["styles"]:
        parts = [f"font-family: var(--font-{group['family']})", f"font-size: {s['fontSize']}", f"line-height: {s['lineHeight']}", f"font-weight: {s['fontWeight']}"]
        if "letterSpacing" in s:
            parts.append(f"letter-spacing: {s['letterSpacing']}")
        out.append(f".{s['name']} {{ " + "; ".join(parts) + "; }")

(HERE / "tokens.css").write_text("\n".join(out) + "\n")
print(f"tokens.css: {len(themed)} themed tokens, 2 themes")
