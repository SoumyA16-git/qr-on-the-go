"""
Independent ISO/IEC 15417 Code 128 PNG Decoder for test verification.
Reads a black-on-white barcode PNG, samples the horizontal scanline, verifies quiet zones,
checksum mod 103, and decodes Code 128 B/C symbols back to text.
"""
import sys
from PIL import Image

PATTERNS = [
    "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
    "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
    "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
    "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
    "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
    "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
    "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
    "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
    "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
    "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
    "114131", "311141", "411131", "211412", "211214", "211232", "2331112"
]
PATTERN_TO_SYM = {p: idx for idx, p in enumerate(PATTERNS)}


def decode_barcode_png(path):
    img = Image.open(path).convert("L")
    w, h = img.size
    px = img.load()
    y = h // 2

    # Find first and last dark pixel along center scanline
    first_x = next((x for x in range(w) if px[x, y] < 128), None)
    last_x = next((x for x in range(w - 1, -1, -1) if px[x, y] < 128), None)
    if first_x is None or last_x is None:
        raise ValueError("No barcode bars found on scanline")

    # Collect run lengths from first_x to last_x
    runs = []
    cur_dark = True
    cur_len = 0
    for x in range(first_x, last_x + 1):
        dark = px[x, y] < 128
        if dark == cur_dark:
            cur_len += 1
        else:
            runs.append(cur_len)
            cur_dark = dark
            cur_len = 1
    runs.append(cur_len)

    # Start symbol first bar is always 2 modules wide in Code 128 A/B/C
    mod_px = runs[0] / 2.0
    if mod_px < 1.0:
        raise ValueError("Invalid barcode module width")

    # Check quiet zones (>= 10 modules)
    if first_x / mod_px < 9.9 or (w - 1 - last_x) / mod_px < 9.9:
        raise ValueError("Barcode quiet zone smaller than 10 modules")

    widths = [round(r / mod_px) for r in runs]
    if len(widths) < 19 or (len(widths) - 7) % 6 != 0:
        raise ValueError(f"Unexpected Code 128 run count: {len(widths)}")

    symbols = []
    for i in range(0, len(widths) - 7, 6):
        pat = "".join(str(x) for x in widths[i:i + 6])
        if pat not in PATTERN_TO_SYM:
            raise ValueError(f"Unknown Code 128 pattern: {pat}")
        symbols.append(PATTERN_TO_SYM[pat])

    stop_pat = "".join(str(x) for x in widths[-7:])
    if stop_pat != PATTERNS[106]:
        raise ValueError(f"Invalid Code 128 stop pattern: {stop_pat}")

    # Verify mod-103 checksum
    check_sym = symbols[-1]
    data_syms = symbols[:-1]
    total = data_syms[0] + sum(idx * val for idx, val in enumerate(data_syms[1:], start=1))
    if (total % 103) != check_sym:
        raise ValueError(f"Checksum mismatch: {total % 103} != {check_sym}")

    start_sym = data_syms[0]
    mode = "B" if start_sym == 104 else ("C" if start_sym == 105 else None)
    if mode is None:
        raise ValueError(f"Unsupported start code: {start_sym}")

    out = []
    for sym in data_syms[1:]:
        if mode == "C":
            if sym == 100:
                mode = "B"
            else:
                out.append(f"{sym:02d}")
        else:
            if sym == 99:
                mode = "C"
            else:
                out.append(chr(sym + 32))

    return {
        "width": w,
        "height": h,
        "text": "".join(out),
        "symbols": len(symbols) + 1,
    }


if __name__ == "__main__":
    print(decode_barcode_png(sys.argv[1]))
