"""Toy visibility, not a GPU kernel. Recalculate the comparisons in the LongLoRA note.

Run with Python 3.9+. The two end groups are cut at the sequence boundaries,
so there is no circular attention from an early token to the end.
"""
from math import isclose


def sources(query, group, shift):
    """One-based indices. Local causal attention includes the query itself."""
    start = 1 + shift + ((query - 1 - shift) // group) * group
    return set(range(max(start, 1), query + 1))


def reachable(query, group, layers):
    assert group > 0 and group % 2 == 0 and query > 0 and layers >= 0
    positions = {query}
    for _ in range(layers):
        positions = {key for q in positions for shift in (0, group // 2)
                     for key in sources(q, group, shift)}
    return sorted(positions)


def main():
    print('Position 9, ordinary and shifted heads:')
    for shift in (0, 2):
        print(sorted(sources(9, 4, shift)))
    assert sources(9, 4, 0) == {9}
    assert sources(9, 4, 2) == {7, 8, 9}
    assert reachable(9, 4, 2) == [5, 6, 7, 8, 9]
    for depth in range(1, 6):
        print('Layers', depth, 'reachable positions', reachable(9, 4, depth))
    for q in range(1, 17):
        assert all(1 <= k <= q for k in reachable(q, 4, 5))
    n, g = 8192, 2048
    print('Dense scores before masking', n*n, 'grouped', (n//g)*g*g)
    print('Causal matrix ratio for unshifted heads:', (g+1)/(n+1))
    # LongLoRA, arXiv 2309.12307v3, Table 12. Time in hours, GPU memory in GB.
    rows = [(8192, 6.0, 25.7, 5.2, 25.6), (16384, 14.0, 34.7, 11.3, 34.6),
            (32768, 36.5, 46.5, 24.6, 46.4), (65536, 92.5, 71.1, 52.4, 69.8)]
    for length, t, m, new_t, new_m in rows:
        print(length, f'time saved {1-new_t/t:.2%}, ratio {t/new_t:.3f}x, '
              f'memory saved {1-new_m/m:.2%}')
    assert isclose((92.5 - 52.4) * 8, 320.8)


if __name__ == '__main__':
    main()
