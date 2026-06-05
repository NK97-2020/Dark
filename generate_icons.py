"""
Generate moon icon PNGs for the Dark Mode extension.
Pure Python — no external dependencies (struct + zlib only).
"""
import struct
import zlib
import os

def create_png(width, height, pixels):
    """Create a valid RGBA PNG from raw pixel data."""

    def chunk(chunk_type, data):
        c = chunk_type + data
        crc = struct.pack('>I', zlib.crc32(c) & 0xFFFFFFFF)
        return struct.pack('>I', len(data)) + c + crc

    # PNG signature
    signature = b'\x89PNG\r\n\x1a\n'

    # IHDR
    ihdr = struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)

    # IDAT — raw image data with filter byte 0 per row
    raw_data = b''
    for y in range(height):
        raw_data += b'\x00'  # filter: none
        for x in range(width):
            idx = (y * width + x) * 4
            raw_data += struct.pack('BBBB', *pixels[idx:idx+4])

    idat = zlib.compress(raw_data)

    return signature + chunk(b'IHDR', ihdr) + chunk(b'IDAT', idat) + chunk(b'IEND', b'')


def draw_moon(size):
    """Generate crescent moon RGBA pixels for a square image."""
    pixels = []
    cx = cy = size / 2
    r_outer = size * 0.42
    r_inner = size * 0.30
    offset_x = size * 0.12
    offset_y = -size * 0.06

    for y in range(size):
        for x in range(size):
            # Outer circle (white/blue crescent)
            dx_outer = x - cx
            dy_outer = y - cy
            dist_outer = (dx_outer**2 + dy_outer**2) ** 0.5

            # Inner circle (cutout — slightly offset)
            dx_inner = x - (cx + offset_x)
            dy_inner = y - (cy + offset_y)
            dist_inner = (dx_inner**2 + dy_inner**2) ** 0.5

            if dist_outer <= r_outer and dist_inner > r_inner:
                # Crescent body — blue accent
                r, g, b, a = 0, 150, 255, 255
            elif dist_outer <= r_outer:
                # Covered by inner circle — transparent
                r, g, b, a = 0, 0, 0, 0
            else:
                # Background — transparent
                r, g, b, a = 0, 0, 0, 0

            pixels.extend([r, g, b, a])

    return pixels


def main():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    icons_dir = os.path.join(base_dir, 'icons')

    for size in [16, 48, 128]:
        pixels = draw_moon(size)
        png_data = create_png(size, size, pixels)
        path = os.path.join(icons_dir, f'icon{size}.png')
        with open(path, 'wb') as f:
            f.write(png_data)
        print(f'Created: {path} ({len(png_data)} bytes)')

    print('All icons generated!')


if __name__ == '__main__':
    main()
