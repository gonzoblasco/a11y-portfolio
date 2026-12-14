#!/usr/bin/env python3
import re, os, json
# (fg, bg, mínimo, uso). Texto normal 4.5; texto grande y componentes 3.0.
pairs = [
    ("#f4efe6", "#17140f", 4.5, "texto"),
    ("#f4efe6", "#5d564b", 4.5, "texto secundario"),
    ("#f4efe6", "#8a2f12", 4.5, "texto sobre acento"),
    ("#6f6659", "#f4efe6", 4.5, "glifo de separación"),
    ("#8a8175", "#f4efe6", 3.0, "bordes de componente (1.4.11)"),
    # Separadores decorativos: exentos de 1.4.11. Se miden igual para detectar
    # si alguien los usa para delimitar un control.
    ("#cfc7b8", "#f4efe6", 0.0, "separadores decorativos"),
]

import sys

def luminance(hexc):
    r,g,b = [int(hexc[i:i+2],16)/255.0 for i in (1,3,5)]
    def chan(c):
        return c/12.92 if c <= 0.03928 else ((c+0.055)/1.055)**2.4
    r,g,b = map(chan,(r,g,b))
    return 0.2126*r+0.7152*g+0.0722*b

fail = 0
for fg,bg,need,use in pairs:
    L1 = luminance(fg)
    L2 = luminance(bg)
    cr = (max(L1,L2)+0.05)/(min(L1,L2)+0.05)
    ok = cr >= need
    if not ok: fail += 1
    print(f"{'ok  ' if ok else 'FALLA'} {fg} on {bg}: {cr:.2f} (mín {need}) — {use}")

print("\nCONTRASTE OK" if not fail else f"\n{fail} par(es) por debajo del mínimo")
sys.exit(1 if fail else 0)
