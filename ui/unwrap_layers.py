#!/usr/bin/env python3
"""Flatten Tailwind's `@layer utilities` block into plain CSS.

The launcher's own stylesheet is unlayered (`* { margin: 0; padding: 0 }`), and
unlayered rules always beat layered ones, which would silence every Tailwind
spacing utility inside the glass components. Unwrapping the utilities layer
lets them share the normal cascade. Theme variables stay layered.
"""

import sys


def flatten(css: str) -> str:
    out = []
    i = 0
    n = len(css)
    while i < n:
        ch = css[i]
        if ch == '@' and css.startswith('@layer', i):
            # Read the prelude (up to `{` or `;`) without being fooled by strings.
            j = i + len('@layer')
            depth_quote = None
            while j < n:
                c = css[j]
                if depth_quote:
                    if c == '\\':
                        j += 2
                        continue
                    if c == depth_quote:
                        depth_quote = None
                elif c in '"\'':
                    depth_quote = c
                elif c == '{' or c == ';':
                    break
                j += 1
            if j >= n:
                out.append(css[i:])
                break
            name = css[i + len('@layer'):j].strip()
            if css[j] == ';':
                # `@layer a, b, c;` order statement: drop it, layers still work.
                i = j + 1
                continue
            # Find the matching closing brace.
            depth = 0
            k = j
            quote = None
            while k < n:
                c = css[k]
                if quote:
                    if c == '\\':
                        k += 2
                        continue
                    if c == quote:
                        quote = None
                elif c in '"\'':
                    quote = c
                elif c == '{':
                    depth += 1
                elif c == '}':
                    depth -= 1
                    if depth == 0:
                        break
                k += 1
            if depth != 0:
                raise SystemExit('unbalanced @layer block')
            body = css[j + 1:k]
            if name in ('theme, base, components, utilities', 'utilities'):
                if name == 'theme, base, components, utilities':
                    # The order statement lost its braces in practice; treat as no-op.
                    i = k + 1
                    continue
                out.append(flatten(body))
            else:
                out.append(css[i:k + 1])
            i = k + 1
            continue
        out.append(ch)
        i += 1
    return ''.join(out)


if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    with open(src, encoding='utf-8') as fh:
        data = fh.read()
    with open(dst, 'w', encoding='utf-8') as fh:
        fh.write(flatten(data))
