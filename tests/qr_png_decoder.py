"""
Independent ISO/IEC 18004 QR Code PNG Decoder for test verification.
Reads a black-on-white QR PNG image, samples the module grid from finder geometry,
reads format bits, unmasks, deinterleaves data blocks, and decodes payload bytes.
"""
import sys
from PIL import Image

ECC_TABLE = [
    None,
    [[26, 7, 1, 0], [26, 10, 1, 0], [26, 13, 1, 0], [26, 17, 1, 0]],
    [[44, 10, 1, 0], [44, 16, 1, 0], [44, 22, 1, 0], [44, 28, 1, 0]],
    [[70, 15, 1, 0], [70, 26, 1, 0], [70, 18, 2, 0], [70, 22, 2, 0]],
    [[100, 20, 1, 0], [100, 18, 2, 0], [100, 26, 2, 0], [100, 16, 4, 0]],
    [[134, 26, 1, 0], [134, 24, 2, 0], [134, 18, 2, 2], [134, 22, 2, 2]],
    [[172, 18, 2, 0], [172, 16, 4, 0], [172, 24, 4, 0], [172, 28, 4, 0]],
    [[196, 20, 2, 0], [196, 18, 4, 0], [196, 18, 2, 4], [196, 26, 4, 1]],
    [[242, 24, 2, 0], [242, 22, 2, 2], [242, 22, 4, 2], [242, 26, 4, 2]],
    [[292, 30, 2, 0], [292, 22, 3, 2], [292, 20, 4, 4], [292, 24, 4, 4]],
    [[346, 18, 2, 2], [346, 26, 4, 1], [346, 24, 6, 2], [346, 28, 6, 2]],
    [[404, 20, 4, 0], [404, 30, 1, 4], [404, 28, 4, 4], [404, 24, 3, 8]],
    [[466, 24, 2, 2], [466, 22, 6, 2], [466, 26, 4, 6], [466, 28, 7, 4]],
    [[532, 26, 4, 0], [532, 22, 8, 1], [532, 24, 8, 4], [532, 22, 12, 4]],
    [[581, 30, 3, 1], [581, 24, 4, 5], [581, 20, 11, 5], [581, 24, 11, 5]],
    [[655, 22, 5, 1], [655, 24, 5, 5], [655, 30, 5, 7], [655, 24, 11, 7]],
    [[733, 24, 5, 1], [733, 28, 7, 3], [733, 24, 15, 2], [733, 30, 3, 13]],
    [[815, 28, 1, 5], [815, 28, 10, 1], [815, 28, 1, 15], [815, 28, 2, 17]],
    [[901, 30, 5, 1], [901, 26, 9, 4], [901, 28, 17, 1], [901, 28, 2, 19]],
    [[991, 28, 3, 4], [991, 26, 3, 11], [991, 26, 17, 4], [991, 26, 9, 16]],
    [[1085, 28, 3, 5], [1085, 26, 3, 13], [1085, 30, 15, 5], [1085, 28, 15, 10]],
    [[1156, 28, 4, 4], [1156, 26, 17, 0], [1156, 28, 17, 6], [1156, 30, 19, 6]],
    [[1258, 28, 2, 7], [1258, 28, 17, 0], [1258, 30, 7, 16], [1258, 24, 34, 0]],
    [[1364, 30, 4, 5], [1364, 28, 4, 14], [1364, 30, 11, 14], [1364, 30, 16, 14]],
    [[1474, 30, 6, 4], [1474, 28, 6, 14], [1474, 30, 11, 16], [1474, 30, 30, 2]],
    [[1588, 26, 8, 4], [1588, 28, 8, 13], [1588, 30, 7, 22], [1588, 30, 22, 13]],
    [[1706, 28, 10, 2], [1706, 28, 19, 4], [1706, 28, 28, 6], [1706, 30, 33, 4]],
    [[1828, 30, 8, 4], [1828, 28, 22, 3], [1828, 30, 8, 26], [1828, 30, 12, 28]],
    [[1921, 30, 3, 10], [1921, 28, 3, 23], [1921, 30, 4, 31], [1921, 30, 11, 31]],
    [[2051, 30, 7, 7], [2051, 28, 21, 7], [2051, 30, 1, 37], [2051, 30, 19, 26]],
    [[2185, 30, 5, 10], [2185, 28, 19, 10], [2185, 30, 15, 25], [2185, 30, 23, 25]],
    [[2323, 30, 13, 3], [2323, 28, 2, 29], [2323, 30, 42, 1], [2323, 30, 23, 28]],
    [[2465, 30, 17, 0], [2465, 28, 10, 23], [2465, 30, 10, 35], [2465, 30, 19, 35]],
    [[2611, 30, 17, 1], [2611, 28, 14, 21], [2611, 30, 29, 19], [2611, 30, 11, 46]],
    [[2761, 30, 13, 6], [2761, 28, 14, 23], [2761, 30, 44, 7], [2761, 30, 59, 1]],
    [[2876, 30, 12, 7], [2876, 28, 12, 26], [2876, 30, 39, 14], [2876, 30, 22, 41]],
    [[3034, 30, 6, 14], [3034, 28, 6, 34], [3034, 30, 46, 10], [3034, 30, 2, 64]],
    [[3196, 30, 17, 4], [3196, 28, 29, 14], [3196, 30, 49, 10], [3196, 30, 24, 46]],
    [[3362, 30, 4, 18], [3362, 28, 13, 32], [3362, 30, 48, 14], [3362, 30, 42, 32]],
    [[3532, 30, 20, 4], [3532, 28, 40, 7], [3532, 30, 43, 22], [3532, 30, 10, 67]],
    [[3706, 30, 19, 6], [3706, 28, 18, 31], [3706, 30, 34, 34], [3706, 30, 20, 61]],
]

ALPHANUMERIC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:"
FORMAT_BITS_TO_ECC = {1: 0, 0: 1, 3: 2, 2: 3}  # maps 2-bit format ecc code -> index into ECC_TABLE (L=0,M=1,Q=2,H=3)


def alignment_positions(version):
    if version == 1:
        return []
    num_align = version // 7 + 2
    step = 26 if version == 32 else ((version * 4 + 4 + (num_align * 2 - 2) - 1) // (num_align * 2 - 2)) * 2
    res = [6]
    pos = version * 4 + 10
    while len(res) < num_align:
        res.insert(1, pos)
        pos -= step
    return res


def function_mask(version, size):
    fn = [[False] * size for _ in range(size)]
    for i in range(size):
        fn[6][i] = True
        fn[i][6] = True
    # Finder + separators + format areas
    for y in range(9):
        for x in range(9):
            fn[y][x] = True
    for y in range(9):
        for x in range(size - 8, size):
            fn[y][x] = True
    for y in range(size - 8, size):
        for x in range(9):
            fn[y][x] = True
    # Alignment
    pos = alignment_positions(version)
    n = len(pos)
    for iy in range(n):
        for ix in range(n):
            if (ix == 0 and iy == 0) or (ix == 0 and iy == n - 1) or (ix == n - 1 and iy == 0):
                continue
            cx, cy = pos[ix], pos[iy]
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    fn[cy + dy][cx + dx] = True
    # Version info
    if version >= 7:
        for i in range(18):
            a = size - 11 + (i % 3)
            b = i // 3
            fn[b][a] = True
            fn[a][b] = True
    return fn


def decode_qr_png(path):
    img = Image.open(path).convert("L")
    w, h = img.size
    px = img.load()

    # Find bounding box of dark pixels
    min_x, min_y, max_x, max_y = w, h, -1, -1
    for y in range(h):
        for x in range(w):
            if px[x, y] < 128:
                if x < min_x: min_x = x
                if y < min_y: min_y = y
                if x > max_x: max_x = x
                if y > max_y: max_y = y
    if max_x < min_x:
        raise ValueError("No dark modules found in image")

    # Measure top-left finder outer bar width (7 modules)
    run_w = 0
    while min_x + run_w <= max_x and px[min_x + run_w, min_y] < 128:
        run_w += 1
    mod_px = run_w / 7.0
    if mod_px < 1:
        raise ValueError("Invalid module size")
    qr_span = max_x - min_x + 1
    size = round(qr_span / mod_px)
    if (size - 17) % 4 != 0:
        raise ValueError(f"Non-QR grid size detected: {size}")
    version = (size - 17) // 4
    exact_mod = qr_span / size

    # Verify quiet zone >= 4 modules on all sides
    quiet_left = min_x / exact_mod
    quiet_top = min_y / exact_mod
    quiet_right = (w - 1 - max_x) / exact_mod
    quiet_bottom = (h - 1 - max_y) / exact_mod
    if min(quiet_left, quiet_top, quiet_right, quiet_bottom) < 3.9:
        raise ValueError("Quiet zone smaller than 4 modules")

    # Sample modules at center of each module cell
    mat = []
    for r in range(size):
        cy = int(min_y + (r + 0.5) * exact_mod)
        row = []
        for c in range(size):
            cx = int(min_x + (c + 0.5) * exact_mod)
            row.append(1 if px[cx, cy] < 128 else 0)
        mat.append(row)

    # Read 15-bit format info around top-left finder
    fmt = 0
    for i in range(6):
        fmt |= (mat[i][8] << i)
    fmt |= (mat[7][8] << 6)
    fmt |= (mat[8][8] << 7)
    fmt |= (mat[8][7] << 8)
    for i in range(9, 15):
        fmt |= (mat[8][14 - i] << i)
    fmt ^= 0x5412
    data_5 = fmt >> 10
    ecc_bits = (data_5 >> 3) & 0x3
    mask = data_5 & 0x7
    ecc_idx = FORMAT_BITS_TO_ECC[ecc_bits]

    fn = function_mask(version, size)
    # Extract raw bits in zigzag order and unmask
    bits = []
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5
        for vert in range(size):
            for j in range(2):
                x = right - j
                upward = ((right + 1) & 2) == 0
                y = (size - 1 - vert) if upward else vert
                if not fn[y][x]:
                    bit = mat[y][x]
                    if mask == 0: inv = (x + y) % 2 == 0
                    elif mask == 1: inv = y % 2 == 0
                    elif mask == 2: inv = x % 3 == 0
                    elif mask == 3: inv = (x + y) % 3 == 0
                    elif mask == 4: inv = ((x // 3) + (y // 2)) % 2 == 0
                    elif mask == 5: inv = ((x * y) % 2) + ((x * y) % 3) == 0
                    elif mask == 6: inv = (((x * y) % 2) + ((x * y) % 3)) % 2 == 0
                    else: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 == 0
                    if inv:
                        bit ^= 1
                    bits.append(bit)
        right -= 2

    total_cw, ec_per_block, g1, g2 = ECC_TABLE[version][ecc_idx]
    num_blocks = g1 + g2
    short_data_len = (total_cw // num_blocks) - ec_per_block
    codewords = []
    for i in range(total_cw):
        b = 0
        for k in range(8):
            b = (b << 1) | bits[i * 8 + k]
        codewords.append(b)

    # Deinterleave data blocks
    blocks = [[] for _ in range(num_blocks)]
    idx = 0
    max_data_len = short_data_len + (1 if g2 > 0 else 0)
    for i in range(max_data_len):
        for b in range(num_blocks):
            block_len = short_data_len + (1 if b >= g1 else 0)
            if i < block_len:
                blocks[b].append(codewords[idx])
                idx += 1

    data_bytes = [byte for blk in blocks for byte in blk]
    data_bits = []
    for byte in data_bytes:
        for k in range(7, -1, -1):
            data_bits.append((byte >> k) & 1)

    pos = 0
    def read_bits(n):
        nonlocal pos
        v = 0
        for _ in range(n):
            v = (v << 1) | data_bits[pos]
            pos += 1
        return v

    mode = read_bits(4)
    idx_group = 0 if version <= 9 else (1 if version <= 26 else 2)
    if mode == 1:  # Numeric
        cc_bits = [10, 12, 14][idx_group]
        count = read_bits(cc_bits)
        out = []
        while count >= 3:
            out.append(f"{read_bits(10):03d}")
            count -= 3
        if count == 2:
            out.append(f"{read_bits(7):02d}")
        elif count == 1:
            out.append(f"{read_bits(4):01d}")
        text = "".join(out)
    elif mode == 2:  # Alphanumeric
        cc_bits = [9, 11, 13][idx_group]
        count = read_bits(cc_bits)
        out = []
        while count >= 2:
            v = read_bits(11)
            out.append(ALPHANUMERIC[v // 45] + ALPHANUMERIC[v % 45])
            count -= 2
        if count == 1:
            out.append(ALPHANUMERIC[read_bits(6)])
        text = "".join(out)
    elif mode == 4:  # UTF-8 Byte
        cc_bits = [8, 16, 16][idx_group]
        count = read_bits(cc_bits)
        raw = bytes(read_bits(8) for _ in range(count))
        text = raw.decode("utf-8")
    else:
        raise ValueError(f"Unsupported QR mode: {mode}")

    return {
        "width": w,
        "height": h,
        "version": version,
        "size": size,
        "ecc_idx": ecc_idx,
        "text": text,
    }


if __name__ == "__main__":
    res = decode_qr_png(sys.argv[1])
    print(res)
