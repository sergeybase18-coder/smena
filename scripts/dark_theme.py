"""Generate the dark theme from dist/style.css.

Every literal colour in colour-bearing declarations is mapped to a dark counterpart with the same hue
(light surfaces become dark, dark text becomes light) and emitted under `html.dark`. The result replaces
the block between the /* dark:begin */ and /* dark:end */ markers at the end of the stylesheet, so the
script can be re-run after any style change: python3 scripts/dark_theme.py
"""
import colorsys
import re
from pathlib import Path

CSS = Path(__file__).resolve().parents[1] / "dist" / "style.css"
BEGIN, END = "/* dark:begin */", "/* dark:end */"
PROPS = {"color", "background", "background-color", "border", "border-color", "border-top", "border-bottom",
         "border-left", "border-right", "outline", "fill", "stroke", "caret-color"}
# Surfaces that are dark by design in the light theme stay as they are.
KEEP = (".earnings", ".amount span", ".money-stats .stat.active", ".btn.primary", ".week-picks button[aria-pressed=true]", "#toast", ".reminder-panel")
HEX = re.compile(r"#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")

def to_rgb(h):
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], h[6:8] if len(h) == 8 else ""

def dark(match, prop):
    (r, g, b), alpha = to_rgb(match.group(1))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if l > 0.985:                      # white surfaces: cards, inputs, buttons
        nl, s = 0.125, min(s, 0.12)
    elif l >= 0.5:                     # light tints become slightly lifted dark tints
        nl, s = 0.115 + (1 - l) * 0.55, s * 0.55
    else:                              # dark text and accents become light
        nl = 0.93 - l * 0.55 if prop == "color" or l < 0.3 else min(0.78, 1 - l * 0.65)
        s = min(s * 1.05, 0.6)
    r, g, b = colorsys.hls_to_rgb(h, max(0, min(1, nl)), max(0, min(1, s)))
    return "#%02x%02x%02x%s" % (round(r * 255), round(g * 255), round(b * 255), alpha)

def rules(text):
    """Yield (prelude, body) pairs; nested @media/@supports blocks are yielded as (prelude, [children])."""
    i, n = 0, len(text)
    while i < n:
        j = text.find("{", i)
        if j < 0:
            return
        prelude = text[i:j].strip()
        depth, k = 1, j + 1
        while depth and k < n:
            depth += {"{": 1, "}": -1}.get(text[k], 0)
            k += 1
        body = text[j + 1:k - 1]
        yield (prelude, list(rules(body))) if prelude.startswith("@") else (prelude, body)
        i = k

def convert(prelude, body):
    sels = [x.strip() for x in prelude.split(",")]
    if any(k in sel for sel in sels for k in KEEP):
        return ""
    out = []
    for decl in body.split(";"):
        if ":" not in decl:
            continue
        prop, value = decl.split(":", 1)
        prop = prop.strip()
        if prop not in PROPS:
            continue
        if prop == "color" and value.strip() == "var(--ink)":
            out.append("color:#e3ebe5")
        elif prop.startswith("border") and "var(--ink)" in value:
            out.append(f"{prop}:{value.replace('var(--ink)', '#e3ebe5')}")
        elif HEX.search(value):
            out.append(f"{prop}:{HEX.sub(lambda m: dark(m, prop), value)}")
    if not out:
        return ""
    scoped = ",".join("html.dark" if sel in (":root", "html") else f"html.dark {sel}" for sel in sels)
    return scoped + "{" + ";".join(out) + "}"

def walk(items):
    parts = []
    for prelude, body in items:
        if isinstance(body, list):
            if prelude.startswith(("@media", "@supports")):
                inner = walk(body)
                if inner:
                    parts.append(prelude + "{" + inner + "}")
        elif not prelude.startswith("@"):
            parts.append(convert(prelude, body))
    return "".join(p for p in parts if p)

MANUAL = (
    "html.dark{color-scheme:dark;color:#e3ebe5;background:#0f1513;--muted:#9aa69f;--line:#2a3430;--card:#1b2421;--green:#86c49c}"
    "html.dark .earnings{background:#1d2a26;box-shadow:0 0 0 1px #2c3a35}"
    "html.dark .btn.primary,html.dark .week-picks button[aria-pressed=true]{background:var(--lime);border-color:var(--lime);color:#182522}"
    "html.dark .money-stats .stat.active{background:#1d2a26;color:#fff}"
    "html.dark .segmented button[aria-selected=true]{background:#2a3531;color:#e3ebe5}"
    "html.dark .mini-grid i.today,html.dark .day.today{outline-color:#e3ebe5}"
    "html.dark .day.has,html.dark .day.night,html.dark .mini-grid i.has{background:color-mix(in srgb,var(--job,#71974f) 32%,#1b2421);color:#eef3ef}"
    "html.dark img,html.dark .logo-mark{filter:none}"
    "html.dark .week span,html.dark th{color:#a3ada7}html.dark .day.faded{opacity:.45}html.dark .mini-grid i{color:#8f9a94}html.dark .mini-grid i.off{background:#3a2c22;color:#e0b48e}html.dark .bottom-nav button,html.dark .footnote{color:#a3ada7}html.dark .bottom-nav button.active{color:#e3ebe5}"
)

def main():
    css = CSS.read_text()
    if BEGIN in css:
        css = css[:css.index(BEGIN)].rstrip("\n") + "\n"
    generated = walk(list(rules(css)))
    CSS.write_text(css + BEGIN + generated + MANUAL + END + "\n")
    print(f"dark theme: {generated.count('{')} rules generated")

if __name__ == "__main__":
    main()
